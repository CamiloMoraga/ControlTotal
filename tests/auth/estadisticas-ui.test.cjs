const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { moduleLoader } = require("./load-module.cjs");

const ruta = "src/app/(app)/estadisticas";
const carpeta = "src/components/estadisticas";
const load = moduleLoader();
const searchApi = load("src/lib/estadisticas/search.ts");
const { parseEventoSearch } = load("src/lib/eventos/search.ts");
const { getEstadisticasOperacionales } = load("src/lib/estadisticas/queries.ts");
const { aggregateEstadisticasOperacionales } = load("src/lib/estadisticas/aggregations.ts");
const { chartScale, lineLabelIndices, lineGeometry, groupedBarGeometry, donutGeometry, reasonSliceKey } =
  load(`${carpeta}/chart-geometry.ts`);

const uiDobles = {
  "next/link": ({ prefetch, onNavigate, ...props }) => createElement("a", props),
  "next/form": (props) => createElement("form", props),
};
const ui = moduleLoader(uiDobles);
const { EstadisticasFilters } = ui(`${carpeta}/filters.tsx`);
const { EvolucionChart, PisciculturasChart, MotivosChart } = ui(`${carpeta}/charts.tsx`);
const html = (component, props) => renderToStaticMarkup(createElement(component, props));
const uuid = (n) => `39a08e35-6f52-45d0-ab8e-${String(n).padStart(12, "0")}`;
const asOf = new Date("2026-07-15T17:00:00.000Z");
const raw = { periodo: "personalizado", desde: "2026-07-15", hasta: "2026-07-16" };
const centro = { id: uuid(1), nombre: "Santiago QA", activa: true, orden: 1 };
const motivo = { id: uuid(2), nombre: "Sensor", activo: true };
const otroMotivo = { id: uuid(3), nombre: "Mantención", activo: true };
const submotivo = { id: uuid(4), motivoId: motivo.id, nombre: "Lectura", activo: false };
const otroSubmotivo = { id: uuid(5), motivoId: otroMotivo.id, nombre: "Otro submotivo", activo: true };

function rutaFixture({ autorizar = async () => {}, consultar = () => lectura(), abrir } = {}) {
  const pasos = [];
  const prisma = {};
  const pageLoad = moduleLoader({
    ...uiDobles,
    "@/lib/auth": { requireAuthorizedUser: async () => {
      pasos.push("auth:inicio");
      await autorizar();
      pasos.push("auth:fin");
    } },
    get ["@/lib/prisma"]() {
      pasos.push("prisma");
      return { prisma: abrir ? abrir() : prisma };
    },
    "@/lib/estadisticas/queries": { getEstadisticasOperacionales: async (db, params) => {
      pasos.push("consulta");
      return consultar(db, params);
    } },
  });
  const Page = pageLoad(`${ruta}/page.tsx`).default;
  function props(params) {
    return {
      get searchParams() {
        pasos.push("searchParams:get");
        return { get then() {
          pasos.push("searchParams:then");
          return (resolve) => resolve(params);
        } };
      },
    };
  }
  return { Page, pasos, prisma, props };
}

test("Estadísticas UI: espera autorización antes de resolver parámetros, importar Prisma o consultar", { timeout: 5000 }, async () => {
  const bloqueo = Promise.withResolvers();
  let consulta;
  const { Page, pasos, prisma, props } = rutaFixture({
    autorizar: () => bloqueo.promise,
    consultar: (...args) => { consulta = args; return lectura(); },
  });
  assert.deepEqual(pasos, [], "Importar el módulo no importa Prisma");
  const pendiente = Page(props(raw));
  try {
    await Promise.resolve();
    assert.deepEqual(pasos.filter((paso) => paso !== "searchParams:get"), ["auth:inicio"]);
  } finally {
    bloqueo.resolve();
    await pendiente;
  }
  assert.deepEqual(pasos.filter((paso) => paso !== "searchParams:get"),
    ["auth:inicio", "auth:fin", "searchParams:then", "prisma", "consulta"]);
  assert.deepEqual(consulta, [prisma, raw]);
});

test("Estadísticas UI: el rechazo o la redirección de Auth no se convierten en una alerta de infraestructura", async () => {
  const rechazo = new Error("Autorización denegada");
  const redireccion = Object.assign(new Error("NEXT_REDIRECT"), { destination: "/login?reason=session" });
  for (const error of [rechazo, redireccion]) {
    const { Page, pasos, props } = rutaFixture({ autorizar: async () => { throw error; } });
    await assert.rejects(Page(props(raw)), (recibido) => recibido === error);
    assert.deepEqual(pasos.filter((paso) => paso !== "searchParams:get"), ["auth:inicio"]);
  }
});

test("Estadísticas UI: ni siquiera lee la propiedad searchParams antes de autorizar", async () => {
  const bloqueo = Promise.withResolvers();
  const permitido = rutaFixture({ autorizar: () => bloqueo.promise });
  const pendiente = permitido.Page(permitido.props(raw));
  const duranteAuth = [...permitido.pasos];
  bloqueo.resolve();
  await pendiente;
  const denegacion = Object.assign(new Error("NEXT_REDIRECT"), { destination: "/login?reason=denied" });
  const denegado = rutaFixture({ autorizar: async () => { throw denegacion; } });
  await assert.rejects(denegado.Page(denegado.props(raw)), (error) => error === denegacion);
  assert.deepEqual({ duranteAuth, autorizado: permitido.pasos, denegado: denegado.pasos }, {
    duranteAuth: ["auth:inicio"],
    autorizado: ["auth:inicio", "auth:fin", "searchParams:get", "searchParams:then", "prisma", "consulta"],
    denegado: ["auth:inicio"],
  }, "Leer el getter de props también cuenta como observar searchParams");
});

test("Estadísticas UI: errores reales de fechas, UUID y motivo incompatible producen alertas con reset", async () => {
  let transacciones = 0;
  const fakeDb = {
    async $transaction(work) {
      transacciones++;
      return work({
        piscicultura: { findMany: async () => [centro] },
        areaOperacional: { findMany: async () => [] },
        parametro: { findMany: async () => [] },
        motivoEvento: { findMany: async () => [motivo, otroMotivo] },
        submotivoEvento: { findMany: async () => [otroSubmotivo] },
        get eventoOperacional() { assert.fail("Filtros inválidos no deben consultar eventos"); },
      });
    },
  };
  const { Page, props } = rutaFixture({
    abrir: () => fakeDb, consultar: (db, params) => getEstadisticasOperacionales(db, params, asOf),
  });
  for (const [params, mensaje, totalTx] of [
    [{ ...raw, desde: "2026-02-29", hasta: "2026-04-31" }, /Desde: Ingresa una fecha de inicio válida[\s\S]*Hasta: Ingresa una fecha de fin válida/, 0],
    [{ ...raw, pisciculturaId: "id-inválido" }, /Piscicultura: Selecciona una referencia válida/, 0],
    [{ ...raw, motivoId: motivo.id, submotivoId: otroSubmotivo.id }, /Submotivo: El submotivo no pertenece al motivo seleccionado/, 1],
  ]) {
    const markup = renderToStaticMarkup(await Page(props(params)));
    assert.match(markup, /role="alert"[\s\S]*Revisa los filtros de estadísticas/);
    assert.match(markup, mensaje);
    assert.match(markup, /<a href="\/estadisticas"[^>]*>Últimos 7 días<\/a>/);
    assert.doesNotMatch(markup, /No se pudieron cargar|Indicadores operacionales|500 Internal|id-inválido/);
    assert.equal(transacciones, totalTx);
  }
});

test("Estadísticas UI: fallos de importación y consulta muestran reintento sin detalles sensibles", async () => {
  const sensible = Object.assign(new Error("DATABASE_URL=postgresql://qa:canario-secreto@db.invalid/example"), {
    code: "P1001", meta: { token: "canario-token" },
  });
  for (const fuente of ["importación", "consulta"]) {
    const falla = () => { throw sensible; };
    const { Page, pasos, props } = rutaFixture(fuente === "importación" ? { abrir: falla } : { consultar: falla });
    const markup = renderToStaticMarkup(await Page(props(raw)));
    assert.match(markup, /role="alert"[^>]*>No se pudieron cargar las estadísticas\. <a href=""[^>]*>Reintentar<\/a>/);
    assert.doesNotMatch(markup, /DATABASE_URL|postgresql|canario|db\.invalid|P1001|at getEstadisticas|Revisa los filtros/);
    assert.equal(pasos.includes("consulta"), fuente === "consulta");
  }
});

function lectura() {
  const parsed = searchApi.parseEstadisticasSearch({ ...raw, pisciculturaId: centro.id }, asOf);
  assert.equal(parsed.ok, true);
  const parametro = { id: uuid(8), nombre: "Oxígeno", unidad: "mg/L", activo: false };
  const evento = {
    id: uuid(9), inicio: new Date("2026-07-15T13:30:00.000Z"), fin: null,
    tipo: "Alarma", ocurrencias: 12345, piscicultura: centro,
    area: { id: uuid(10), nombre: "Captación", activa: true }, parametro,
    motivo, submotivo, valor: "3,4", personal: "Turno QA", observacion: "Medición & revisión",
    estanques: ["A", "B"],
  };
  return {
    ok: true, search: parsed.data, asOf,
    catalogos: { pisciculturas: [centro], areas: [evento.area], parametros: [parametro], motivos: [motivo], submotivos: [submotivo] },
    resumen: aggregateEstadisticasOperacionales([evento, {
      ...evento, id: uuid(11), inicio: new Date("2026-07-16T10:00:00.000Z"), ocurrencias: 1,
    }], parsed.data.ventana, asOf),
  };
}

test("Estadísticas UI: HTML con fechas civiles, hora local y cifras es-CL; enlace en curso conserva el rango", () => {
  const enlaces = [];
  const withSpy = moduleLoader({
    ...uiDobles,
    "@/lib/estadisticas/search": {
      ...searchApi,
      estadisticasEventosHref: (...args) => {
        enlaces.push(args);
        return searchApi.estadisticasEventosHref(...args);
      },
    },
  });
  const { EstadisticasDashboard } = withSpy(`${carpeta}/dashboard.tsx`);
  const data = lectura();
  const markup = html(EstadisticasDashboard, { data, appliedUrlKey: "consulta-qa" });
  assert.match(markup, /15\/07\/2026 al 16\/07\/2026/);
  assert.match(markup, /<time dateTime="2026-07-15T13:30:00\.000Z">15\/07\/2026 09:30<\/time>/);
  assert.match(markup, />12\.346<\/dd>/);
  assert.match(markup, />3,5 h<\/dd>/);
  assert.match(markup, /Santiago QA/);
  assert.doesNotMatch(markup.replaceAll("Santiago QA", ""), /America\/Santiago|\bSantiago\b|\bUTC[+-]\d|postgresql:|DATABASE_URL/);
  assert.match(markup, /Sensor \/ Lectura/);
  assert.match(markup, /1 centro con eventos en curso/);
  assert.match(markup, /Estanques asociados/);
  assert.match(markup, /Turno QA/);
  assert.match(markup, /Medición &amp; revisión/);
  assert.deepEqual(enlaces, [[data.search, uuid(9)]], "No genera enlace para el abierto futuro");
  const hrefs = [...markup.matchAll(/href="(\/eventos\?[^"]+)"/g)];
  assert.equal(hrefs.length, 1);
  const enlace = new URL(hrefs[0][1].replaceAll("&amp;", "&"), "http://localhost");
  assert.equal(enlace.pathname, "/eventos");
  assert.equal(enlace.hash, "#evento-detalle");
  const parsed = parseEventoSearch(Object.fromEntries(enlace.searchParams));
  assert.deepEqual(parsed.errors, {});
  assert.deepEqual(parsed.panel, { mode: "detalle", id: uuid(9) });
  assert.equal(parsed.data.pisciculturaId, centro.id);
  assert.deepEqual([parsed.data.desde, parsed.data.hasta], [data.search.ventana.desde, data.search.ventana.hasta]);
});

test("Estadísticas UI: muestra ambas duraciones en En curso aunque sean iguales y no haya detalles opcionales", () => {
  const { EstadisticasDashboard } = ui(`${carpeta}/dashboard.tsx`);
  const data = lectura();
  const fila = data.resumen.enCurso[0];
  assert.deepEqual([fila.horasTranscurridas, fila.horasEnPeriodo], [3.5, 3.5]);
  data.resumen.enCurso = [{ ...fila, personal: null, observacion: null }];
  const markup = html(EstadisticasDashboard, { data });
  const enCurso = markup.match(/<section\b[^>]*aria-labelledby="estadisticas-encurso"[^>]*>[\s\S]*?<\/section>/)?.[0];
  assert.match(enCurso, /<dt>Horas transcurridas:<\/dt><dd>3,5 h<\/dd>/);
  assert.match(enCurso, /<dt>Horas de impacto en el período:<\/dt><dd>3,5 h<\/dd>/);
  assert.doesNotMatch(enCurso, /<details\b|Más detalles/);
});

test("Estadísticas UI: formulario SSR de presets/personalizado y loading accesible", () => {
  const catalogos = {
    pisciculturaId: [], areaId: [], parametroId: [], motivoId: [motivo, otroMotivo],
    submotivoId: [submotivo, otroSubmotivo],
  };
  const rango = { desde: raw.desde, hasta: raw.hasta };
  const base = { rangoAplicado: rango, presets: { "7d": rango, "15d": rango, mes: rango }, catalogos };
  const manual = html(EstadisticasFilters, {
    ...base, periodoAplicado: "personalizado", filtrosAplicados: { motivoId: motivo.id, submotivoId: submotivo.id },
  });
  assert.match(manual, /<form\b[^>]*\baction="\/estadisticas"/);
  for (const label of ["Últimos 7 días", "Últimos 15 días", "Este mes", "Personalizado"]) assert.ok(manual.includes(label));
  const inputsManual = [...manual.matchAll(/<input[^>]*type="date"[^>]*>/g)];
  assert.equal(inputsManual.length, 2);
  for (const input of inputsManual) {
    assert.match(input[0], /lang="es-CL"/);
    assert.doesNotMatch(input[0], /disabled=""/);
  }
  const subselect = manual.match(/<select[^>]*name="submotivoId"[^>]*>.*?<\/select>/)?.[0];
  assert.match(subselect, />Lectura \(inactivo\)<\/option>/);
  assert.doesNotMatch(subselect, /Otro submotivo/);
  assert.match(manual, /<a href="\/estadisticas"[^>]*>Limpiar<\/a>/);
  const preset = html(EstadisticasFilters, { ...base, periodoAplicado: "7d", filtrosAplicados: {} });
  const inputsPreset = [...preset.matchAll(/<input[^>]*type="date"[^>]*>/g)];
  assert.equal(inputsPreset.length, 2);
  assert.ok(inputsPreset.every(([input]) => input.includes('disabled=""')));
  assert.match(preset, /<select\b(?=[^>]*\bname="submotivoId")(?=[^>]*\bdisabled="")[^>]*>/);

  const loading = html(ui(`${ruta}/loading.tsx`).default);
  assert.match(loading, /role="status"[^>]*>Cargando estadísticas operacionales…/);
  assert.match(loading, /aria-busy="true"[^>]*aria-label="Estadísticas operacionales"/);
});

const plot = { x: 20, y: 10, width: 374, height: 100 };
const finito = (output) => assert.doesNotMatch(output, /\b(?:NaN|Infinity|undefined)\b/);
const svg = (markup) => markup.match(/<svg\b[\s\S]*?<\/svg>/)?.[0];
const vacio = (markup) => {
  assert.match(markup, /Sin eventos en el período seleccionado/);
  assert.equal(svg(markup), undefined);
};
const punto = (fecha, eventos) => ({
  fecha, etiqueta: `${fecha.slice(8)}/${fecha.slice(5, 7)}`, eventos, iniciados: eventos, horas: 0,
});

test("Estadísticas UI: línea sin datos, cero en el eje, un punto centrado y 366 días equiespaciados", () => {
  for (const values of [[], [0, 0, 0]]) {
    const scale = chartScale(values, true);
    assert.deepEqual(scale, { max: 4, ticks: [0, 1, 2, 3, 4] });
    assert.ok(lineGeometry(values, plot, scale.max).points.every(({ y }) => y === 110));
  }
  assert.deepEqual(lineGeometry([2], plot, 4), { points: [{ x: 207, y: 60 }], path: "M 207 60" });
  assert.deepEqual(lineGeometry([0, 4, 2], plot, 4).points, [{ x: 20, y: 110 }, { x: 207, y: 10 }, { x: 394, y: 60 }]);
  assert.deepEqual(lineLabelIndices(0, plot.width), []);
  assert.deepEqual(lineLabelIndices(1, plot.width), [0]);
  const dias = Array.from({ length: 366 }, (_, i) => punto(new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), i % 4));
  const { points } = lineGeometry(dias.map(({ eventos }) => eventos), plot, 4);
  const labels = lineLabelIndices(points.length, plot.width);
  assert.equal(labels[0], 0);
  assert.equal(labels.at(-1), 365);
  assert.equal(points[0].x, plot.x);
  assert.equal(points.at(-1).x, plot.x + plot.width);
  assert.ok(points.slice(1).every((p, i) => Math.abs(p.x - points[i].x - plot.width / 365) < 1e-10));
  assert.ok(labels.slice(1).every((indice, i) => points[indice].x - points[labels[i]].x >= 46));

  vacio(html(EvolucionChart, { dias: [punto("2026-07-15", 0)], totalEventos: 0 }));
  const uno = svg(html(EvolucionChart, { dias: [punto("2026-07-15", 2)], totalEventos: 2 }));
  assert.equal((uno.match(/<circle\b/g) ?? []).length, 1);
  assert.match(uno, /aria-label="15\/07\/2026\. Eventos: 2/);
  const anual = svg(html(EvolucionChart, { dias, totalEventos: 549 }));
  finito(anual);
  assert.equal((anual.match(/<circle\b/g) ?? []).length, 366);
  assert.equal((anual.match(/<rect\b[^>]*tabindex="0"/g) ?? []).length, 1);
  assert.match(anual, />01\/01<\/text>/);
  assert.match(anual, />31\/12<\/text>/);
});

test("Estadísticas UI: barras agrupadas proporcionales, colores por tipo y caso solo Sin tipo", () => {
  assert.deepEqual(groupedBarGeometry([], plot, 0), []);
  const groups = groupedBarGeometry([[4, 2, 1, 0], [0, 0, 0, 3]], plot, 4);
  assert.deepEqual(groups.map(({ center }) => center), [113.5, 300.5]);
  assert.deepEqual(groups.map(({ bars }) => bars.map(({ height, y }) => [height, y])),
    [[[100, 10], [50, 60], [25, 85], [0, 110]], [[0, 110], [0, 110], [0, 110], [75, 35]]]);
  for (const { bars } of groups) assert.ok(bars.slice(1).every((barra, i) => barra.x > bars[i].x + bars[i].width));

  const primero = { pisciculturaId: centro.id, nombre: centro.nombre, activa: true, fallas: 4, alarmas: 2,
    incidencias: 1, sinTipo: 0, total: 7, ocurrencias: 7, horas: 3.5 };
  const sinTipo = { ...primero, pisciculturaId: uuid(19), nombre: "Santa Juana", activa: false,
    fallas: 0, alarmas: 0, incidencias: 0, sinTipo: 3, total: 3, ocurrencias: 3 };
  vacio(html(PisciculturasChart, { centros: [] }));
  const barras = html(PisciculturasChart, { centros: [primero, sinTipo] });
  const colores = (markup) => [...svg(markup).matchAll(/<rect\b[^>]*fill="(#[0-9A-F]+)"/g)].map(([, color]) => color);
  assert.deepEqual(colores(barras), ["#DC2626", "#D97706", "#0D9488", "#64748B"]);
  const solo = html(PisciculturasChart, { centros: [sinTipo] });
  assert.deepEqual(colores(solo), ["#64748B"]);
  assert.match(solo, /Sin tipo: 3/);
  assert.match(solo, /Santa Juana \(inactiva\)/);
  assert.match(solo, />Sin tipo<\/th>/);
  assert.doesNotMatch(html(PisciculturasChart, { centros: [primero] }), /Sin tipo/);
});

test("Estadísticas UI: dona suma ocurrencias, une sectores, distingue Otros y dibuja círculo único", () => {
  assert.deepEqual(donutGeometry([], 100, 90, 50), []);
  assert.deepEqual(donutGeometry([0, 0], 100, 90, 50), []);
  assert.deepEqual(donutGeometry([0, 7, 0], 100, 90, 50), [{ index: 1, path: null }]);
  const shapes = donutGeometry([2, 1, 0, 1], 100, 90, 50);
  assert.deepEqual(shapes.map(({ index }) => index), [0, 1, 3]);
  const extremos = shapes.map(({ path }) => {
    finito(path);
    const arco = /^M (\S+) (\S+) A 90 90 0 0 1 (\S+) (\S+) /.exec(path);
    assert.ok(arco, path);
    assert.match(path, / A 50 50 0 0 0 .* Z$/);
    return arco.slice(1).map((v) => Math.round(Number(v)));
  });
  assert.deepEqual(extremos, [[100, 10, 100, 190], [100, 190, 10, 100], [10, 100, 100, 10]]);
  assert.match(donutGeometry([3, 1], 100, 90, 50)[0].path, /A 90 90 0 1 1/);

  const real = { motivoId: motivo.id, nombre: "Otros", eventos: 1, ocurrencias: 3, porcentaje: 75, esOtros: false };
  const sintetico = { motivoId: null, nombre: "Otros", eventos: 1, ocurrencias: 1, porcentaje: 25, esOtros: true };
  assert.equal(new Set([real, sintetico, { motivoId: null, esOtros: false }].map(reasonSliceKey)).size, 3);
  const dona = html(MotivosChart, { motivos: [real, sintetico] });
  assert.equal((svg(dona).match(/<path\b/g) ?? []).length, 2);
  assert.match(dona, /Otros \(agrupados\)/);
  assert.match(dona, /3 ocurrencias · 1 eventos · 75[\s\u00a0]*%/);
  assert.match(dona, /1 ocurrencias · 1 eventos · 25[\s\u00a0]*%/);
  const unico = svg(html(MotivosChart, { motivos: [{ ...real, porcentaje: 100 }] }));
  assert.match(unico, /<circle\b[^>]*r="72\.5"[^>]*stroke-width="37"/);
  assert.doesNotMatch(unico, /<path\b/);
  vacio(html(MotivosChart, { motivos: [] }));
  vacio(html(MotivosChart, { motivos: [{ ...real, ocurrencias: 0, porcentaje: 0 }] }));
});

test("Estadísticas UI: el dashboard dibuja seis motivos y Otros, pero conserva los ocho en la tabla", () => {
  const { EstadisticasDashboard } = ui(`${carpeta}/dashboard.tsx`);
  const data = lectura();
  const { horasTranscurridas, horasEnPeriodo, tipoOriginal, ...base } = data.resumen.enCurso[0];
  const nombres = ["Otros", "Sensor", "Mantención", "Nivel", "Flujo", "Válvula", "Filtro", "Tubería"];
  data.resumen = aggregateEstadisticasOperacionales(nombres.map((nombre, i) => ({
    ...base, id: uuid(40 + i), tipo: tipoOriginal, fin: asOf, ocurrencias: 8 - i,
    motivo: { id: uuid(60 + i), nombre, activo: true }, submotivo: null,
  })), data.search.ventana, asOf);
  const markup = html(EstadisticasDashboard, { data });
  const panel = markup.match(/<section\b[^>]*aria-labelledby="estadisticas-motivos"[^>]*>[\s\S]*?<\/section>/)?.[0];
  assert.match(panel, /La tabla incluye cada motivo por separado/);
  const dona = svg(panel);
  assert.equal((dona.match(/<path\b/g) ?? []).length, 7);
  assert.match(dona, /aria-label="Otros \(agrupados\)\. 3 ocurrencias · 2 eventos/);
  assert.doesNotMatch(dona, /Filtro|Tubería/);
  const tabla = panel.match(/<table\b[\s\S]*?<\/table>/)?.[0];
  assert.match(tabla, /Datos de todos los motivos/);
  const filas = [...tabla.matchAll(/<th scope="row"[^>]*>([^<]+)<\/th><td>(\d+)<\/td><td>(\d+)<\/td>/g)]
    .map(([, nombre, ocurrencias, eventos]) => [nombre, Number(ocurrencias), Number(eventos)]);
  assert.deepEqual(filas, nombres.map((nombre, i) => [nombre, 8 - i, 1]));
  assert.doesNotMatch(tabla, /Otros \(agrupados\)/);
});
