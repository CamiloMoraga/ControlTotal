const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { createElement } = React;
const { renderToStaticMarkup } = require("react-dom/server");
const { moduleLoader } = require("./load-module.cjs");

const ruta = "src/app/(app)/historico";
const load = moduleLoader();
const { parseHistoricoSearch } = load("src/lib/historico/search.ts");
const { getHistorico } = load("src/lib/historico/queries.ts");
const uuid = (n) => `98f11e95-d479-4891-9bb7-${String(n).padStart(12, "0")}`;
const reloj = new Date("2026-07-16T12:00:00Z");
const fechas = { periodo: "personalizado", desde: "2026-07-15", hasta: "2026-07-16" };
const activo = { id: uuid(1), nombre: "Centro Norte QA", activa: true, orden: 1 };
const inactivo = { id: uuid(2), nombre: "Centro Sur QA", activa: false, orden: 2 };
const inicio = new Date("2026-07-16T02:30:00.000Z");
const fin = new Date("2026-07-16T04:15:00.000Z");
const evento = {
  id: uuid(3), inicio, fin: null, estado: "abierto", duracionMs: 5_400_000,
  pisciculturaId: inactivo.id, piscicultura: inactivo, tipo: "Alarma", ocurrencias: 2,
  motivo: { id: uuid(4), nombre: "Motivo retirado QA", activo: false },
  parametro: { id: uuid(5), nombre: "Oxígeno histórico QA", activo: false, unidad: "mg/L" },
  categoria: null, condicion: null, submotivo: null, area: null, valor: "3.4", estanques: ["Estanque QA 7"],
  personal: "Operador QA", observacion: "Observación evento QA",
  href: `/eventos?vista=tarjetas&pisciculturaId=${inactivo.id}&dia=2026-07-15&detalle=${uuid(3)}#evento-detalle`,
};
const camaras = [
  {
    id: uuid(6), camaraId: uuid(8), camara: { id: uuid(8), nombre: "Muelle QA", activa: false },
    camaraActiva: false, pisciculturaActiva: true, piscicultura: activo,
    inicio, fin: null, estado: "abierto", duracionMs: 5_400_000, tipo: "FALLA",
    observacion: "Sin señal QA", href: `/camaras#centro-${activo.id}`,
  },
  {
    id: uuid(7), camaraId: uuid(9), camara: { id: uuid(9), nombre: "Entrada QA", activa: true },
    camaraActiva: true, pisciculturaActiva: false, piscicultura: inactivo,
    inicio, fin, estado: "finalizado", duracionMs: 6_300_000, tipo: "INTERMITENTE",
    observacion: "Señal recuperada QA", href: "/camaras",
  },
];
const bitacora = {
  id: uuid(10), fecha: "2026-07-16", pisciculturaId: inactivo.id, piscicultura: inactivo,
  cabana: "Permanencia QA", tarde: "Turno tarde QA", noche: "Turno noche QA",
  contenido: "- **[rojo]Revisión <b> & turno[/rojo]**\n- Segunda actividad\nMarca **sin pareja [rojo]",
  href: "/bitacora?fecha=2026-07-16",
};
const reporte = {
  id: uuid(11), fechaEmision: "2026-07-16", horaInicio: "07:30", horaFin: "08:15",
  responsables: ["Responsable QA", "Suplente QA"], href: "/reportes?fecha=2026-07-16",
  centros: [
    { ...activo, detalleId: uuid(12), cabana: "Permanencia informe", tarde: "Tarde informe", noche: null, novedades: "Novedad Norte QA" },
    { ...inactivo, detalleId: uuid(13), cabana: null, tarde: null, noche: "Noche informe", novedades: "Novedad Sur QA" },
  ],
};

const fuentes = { eventos: [evento], camaras, bitacora: [bitacora], reportes: [reporte] };
const titulos = { eventos: "Eventos", camaras: "Cámaras", bitacora: "Bitácora", reportes: "Reportes" };
const noDb = () => assert.fail("Operación inesperada contra Prisma");
const doblesSSR = {
  "next/link": ({ prefetch, onNavigate, href, ...props }) => {
    assert.equal(typeof href, "string", "El doble solo acepta enlaces explícitos");
    assert.ok(href.startsWith("/") && !href.startsWith("//"), href);
    return createElement("a", { href, ...props });
  },
};

function lectura(raw, items, pagination = {}) {
  const parsed = parseHistoricoSearch(raw, reloj);
  assert.equal(parsed.ok, true, JSON.stringify(parsed));
  const { tab, filtros, ventana } = parsed.data;
  items ??= fuentes[tab];
  const total = pagination.total ?? items.length;
  return {
    ok: true, tab, filtros, ventana, items,
    pisciculturas: filtros.pisciculturaId === inactivo.id ? [activo, inactivo] : [activo],
    paginacion: {
      page: filtros.page, pageSize: filtros.pageSize, total,
      totalPages: Math.min(10_000, Math.max(1, Math.ceil(total / filtros.pageSize))),
      truncated: Math.ceil(total / filtros.pageSize) > 10_000,
    },
  };
}

function fixture({ autorizar = async () => {}, abrir, consultar = (_db, raw) => lectura(raw) } = {}) {
  const pasos = [];
  const prisma = new Proxy({}, { get: (_obj, name) => assert.fail(`Acceso inesperado a Prisma: ${String(name)}`) });
  const ui = moduleLoader({
    ...doblesSSR,
    "@/lib/auth": { requireAuthorizedUser: async () => {
      pasos.push("auth:inicio");
      await autorizar();
      pasos.push("auth:fin");
    } },
    get ["@/lib/prisma"]() {
      pasos.push("prisma");
      return { prisma: abrir ? abrir() : prisma };
    },
    "@/lib/historico/queries": { getHistorico: async (...args) => {
      pasos.push(["consulta", ...args]);
      return consultar(...args);
    } },
  });
  const Page = ui(`${ruta}/page.tsx`).default;
  const props = (raw) => ({
    get searchParams() {
      pasos.push("searchParams:get");
      return { get then() {
        pasos.push("searchParams:then");
        return (resolve) => resolve(raw);
      } };
    },
  });
  return { Page, pasos, prisma, props, render: async (raw) => renderToStaticMarkup(await Page(props(raw))) };
}

function links(markup, label) {
  return [...markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)]
    .filter(([, , contenido]) => contenido.split("<", 1)[0] === label)
    .map(([, attrs]) => ({ attrs, href: attrs.match(/\bhref="([^"]+)"/)?.[1].replaceAll("&amp;", "&") }));
}

function link(markup, label) {
  const candidatos = links(markup, label);
  assert.equal(candidatos.length, 1, `Enlace: ${label}`);
  assert.ok(candidatos[0].href, `Href: ${label}`);
  return candidatos[0];
}

function expectHref(href, pathname, params = {}, hash = "") {
  const url = new URL(href, "http://localhost");
  assert.equal(url.pathname, pathname);
  assert.equal(url.hash, hash);
  assert.equal(url.searchParams.size, Object.keys(params).length, href);
  assert.deepEqual(Object.fromEntries(url.searchParams), params);
}

test("Histórico UI: termina Auth antes de observar props, importar Prisma o consultar", { timeout: 5000 }, async () => {
  const barrera = Promise.withResolvers();
  const { Page, pasos, prisma, props } = fixture({ autorizar: () => barrera.promise });
  const raw = { ...fechas, tab: "eventos" };
  assert.deepEqual(pasos, [], "Cargar el módulo de página no carga Prisma");
  const pendiente = Page(props(raw));
  try {
    await Promise.resolve();
    assert.deepEqual(pasos, ["auth:inicio"]);
  } finally {
    barrera.resolve();
    await pendiente;
  }
  const orden = [...pasos];
  const consulta = orden.pop();
  assert.deepEqual(orden, ["auth:inicio", "auth:fin", "searchParams:get", "searchParams:then", "prisma"]);
  assert.equal(consulta[0], "consulta");
  assert.equal(consulta[1], prisma);
  assert.equal(consulta[2], raw);
  assert.ok(consulta[3] instanceof Date && Number.isFinite(consulta[3].getTime()));
});

test("Histórico UI: rechazo de Auth se propaga intacto y no llega a props ni a Prisma", async () => {
  for (const error of [
    new Error("denegado"),
    Object.assign(new Error("NEXT_REDIRECT"), { destination: "/login?reason=denied" }),
  ]) {
    const { Page, pasos, props } = fixture({ autorizar: async () => { throw error; }, abrir: noDb, consultar: noDb });
    await assert.rejects(Page(props({ tab: ["eventos", "camaras"] })), (recibido) => recibido === error);
    assert.deepEqual(pasos, ["auth:inicio"]);
  }
});

test("Histórico UI: filtros inválidos producen SSR controlado sin consulta ni importación de Prisma", async () => {
  for (const [raw, aviso] of [
    [{ ...fechas, desde: "2026-02-29" }, /Desde: Indica una fecha válida/],
    [{ ...fechas, desde: "2026-07-17" }, /Hasta: La fecha de fin no puede preceder/],
    [{ q: ["qa", "qa"] }, /Buscar: Indica un solo valor de texto/],
    [{ tab: "reportes", tipoCamara: "ALARMA" }, /Tipo de incidencia: Selecciona una opción válida/],
  ]) {
    const { pasos, render } = fixture({ abrir: noDb, consultar: noDb });
    const html = await render(raw);
    assert.match(html, /role="alert"[\s\S]*Revisa los filtros de Histórico/);
    assert.match(html, aviso);
    expectHref(link(html, "Últimos 30 días").href, "/historico");
    assert.doesNotMatch(html, /No se pudo consultar el histórico|Fuentes de Histórico|<table\b/);
    assert.deepEqual(pasos, ["auth:inicio", "auth:fin", "searchParams:get", "searchParams:then"]);
  }
});

test("Histórico UI: fallo de importación, excepción de consulta y UNAVAILABLE no exponen detalles", async () => {
  const error = Object.assign(new Error("DATABASE_URL=postgresql://qa:secreto-canario@db.invalid/qa"), { code: "P1001" });
  const falla = () => { throw error; };
  const raw = { ...fechas, tab: "camaras", pisciculturaId: activo.id, q: "muelle & norte", tipoCamara: "FALLA" };
  for (const [opciones, consultada] of [
    [{ abrir: falla, consultar: noDb }, false],
    [{ consultar: falla }, true],
    [{ abrir: () => ({ $transaction: falla }), consultar: (db, params) => getHistorico(db, params, reloj) }, true],
  ]) {
    const { pasos, render } = fixture(opciones);
    const html = await render(raw);
    assert.match(html, /role="alert"[\s\S]*No se pudo consultar el histórico/);
    expectHref(link(html, "Reintentar").href, "/historico", raw);
    assert.doesNotMatch(html, /secreto-canario|DATABASE_URL|postgresql:|db\.invalid|P1001|Revisa los filtros/);
    assert.equal(pasos.some((paso) => Array.isArray(paso) && paso[0] === "consulta"), consultada);
  }
});

test("Histórico UI: Eventos conserva datos históricos y etiqueta el instante sin zona visible", async () => {
  const html = await fixture().render({ ...fechas, tab: "eventos" });
  for (const texto of [inactivo.nombre, "Inactiva", "Motivo retirado QA", "Oxígeno histórico QA (mg/L)",
    "Estanque QA 7", "Operador QA", "Observación evento QA", "En curso"]) assert.ok(html.includes(texto), texto);
  assert.match(html, /aria-label="Tabla de eventos"/);
  assert.match(html, /<time dateTime="2026-07-16T02:30:00\.000Z">15\/07\/2026 22:30<\/time>/);
  assert.doesNotMatch(html, /America\/Santiago|\bSantiago\b|\bUTC[+-]|(?:GMT|UTC)\s*[−-]\s*\d|Sin señal QA|Permanencia QA|Responsable QA/);
  expectHref(link(html, "Ver en Eventos").href, "/eventos", {
    vista: "tarjetas", pisciculturaId: inactivo.id, dia: "2026-07-15", detalle: evento.id,
  }, "#evento-detalle");
});

test("Histórico UI: Cámaras diferencia el estado de la cámara y del centro, con ambos destinos", async () => {
  const html = await fixture().render({ ...fechas, tab: "camaras" });
  const [abierta, cerrada] = [...html.matchAll(/<tr>(<th\b[^>]*scope="row"[\s\S]*?)<\/tr>/g)].map(([, fila]) => fila);
  assert.ok(abierta && cerrada);
  assert.match(abierta, /Muelle QA[\s\S]*Inactiva[\s\S]*Centro Norte QA[\s\S]*Abierta[\s\S]*Sin señal QA/);
  assert.match(cerrada, /Entrada QA[\s\S]*Centro Sur QA[\s\S]*Inactiva[\s\S]*Cerrada[\s\S]*Señal recuperada QA/);
  assert.equal((abierta.match(/>Inactiva</g) ?? []).length, 1);
  assert.equal((cerrada.match(/>Inactiva</g) ?? []).length, 1);
  assert.match(cerrada, /<time dateTime="2026-07-16T04:15:00\.000Z">16\/07\/2026 00:15<\/time>/);
  assert.doesNotMatch(html, /America\/Santiago|\bSantiago\b|\bUTC[+-]|Observación evento QA|Permanencia QA|Responsable QA/);
  expectHref(link(abierta, "Ir al monitor").href, "/camaras", {}, `#centro-${activo.id}`);
  expectHref(link(cerrada, "Ir al monitor").href, "/camaras");
});

test("Histórico UI: Bitácora conserva el día civil, los turnos y el texto sin marcas ni HTML activo", async () => {
  const html = await fixture().render({ ...fechas, tab: "bitacora" });
  for (const texto of [inactivo.nombre, "Inactiva", bitacora.cabana, bitacora.tarde, bitacora.noche,
    "Revisión &lt;b&gt; &amp; turno", "Segunda actividad", "Marca sin pareja"]) assert.ok(html.includes(texto), texto);
  assert.match(html, /<time dateTime="2026-07-16"[^>]*>16\/07\/2026<\/time>/);
  assert.doesNotMatch(html, /\*\*|\[\/?rojo\]|<b>|Observación evento QA|Sin señal QA|Responsable QA/);
  expectHref(link(html, "Abrir Bitácora").href, "/bitacora", { fecha: bitacora.fecha });
  const extracto = [...html.matchAll(/<td\b[^>]*>([^<]*)<\/td>/g)].find(([, texto]) => texto.includes("Segunda actividad"))?.[1];
  assert.equal(extracto, "Revisión &lt;b&gt; &amp; turno\nSegunda actividad\nMarca sin pareja",
    "El extracto no debe mostrar marcas de viñeta");
});

test("Histórico UI: Reportes muestra emisión, ventana civil, responsables y detalles de sus centros", async () => {
  const html = await fixture().render({ ...fechas, tab: "reportes" });
  for (const texto of [...reporte.responsables, activo.nombre, inactivo.nombre, "Inactiva", "Novedad Norte QA",
    "Novedad Sur QA", "Noche informe", "Tarde informe"]) assert.ok(html.includes(texto), texto);
  assert.match(html, /Emisión: <time dateTime="2026-07-16"[^>]*>16\/07\/2026<\/time>/);
  assert.match(html, /<time dateTime="2026-07-15"[^>]*>15\/07\/2026<\/time> 07:30 a <time dateTime="2026-07-16"[^>]*>16\/07\/2026<\/time> 08:15/);
  assert.doesNotMatch(html, /America\/Santiago|\bSantiago\b|\bUTC[+-]|Observación evento QA|Sin señal QA|Permanencia QA/);
  expectHref(link(html, "Abrir Reporte").href, "/reportes", { fecha: reporte.fechaEmision });
});

test("Histórico UI: cada fuente sin coincidencias muestra su vacío y no inventa enlaces", async () => {
  const { render } = fixture({ consultar: (_db, raw) => lectura(raw, []) });
  for (const [tab, texto] of [
    ["eventos", "eventos"], ["camaras", "incidencias de cámaras"],
    ["bitacora", "registros de bitácora"], ["reportes", "reportes emitidos"],
  ]) {
    const html = await render({ ...fechas, tab });
    assert.ok(html.includes(`No se encontraron ${texto} para los filtros aplicados.`));
    assert.match(html, /role="status"[^>]*>0 resultados<\/p>/);
    assert.doesNotMatch(html, /href="\/(?:eventos|camaras|bitacora|reportes)(?:[?#"]|\s)|Paginación de Histórico/);
  }
});

test("Histórico UI: al cambiar pestaña conserva filtros comunes, reinicia página y limpia específicos", async () => {
  const comunes = { ...fechas, pisciculturaId: inactivo.id, q: "Área & + %_\\", pageSize: "10" };
  const especificos = { estado: "abierto", tipo: "ALARMA", tipoCamara: "INTERMITENTE" };
  for (const [tab, propios] of [
    ["eventos", { estado: "abierto", tipo: "ALARMA" }],
    ["camaras", { estado: "abierto", tipoCamara: "INTERMITENTE" }],
  ]) {
    const html = await fixture({ consultar: (_db, raw) => lectura(raw, undefined, { total: 50 }) })
      .render({ ...comunes, ...especificos, tab, page: "3" });
    const navegacion = html.match(/<nav\b[^>]*aria-label="Fuentes de Histórico"[^>]*>[\s\S]*?<\/nav>/)?.[0];
    assert.ok(navegacion);
    for (const [destino, label] of Object.entries(titulos)) {
      const { href, attrs } = link(navegacion, label);
      assert.equal(attrs.includes('aria-current="page"'), destino === tab);
      const params = destino === tab ? { tab, ...comunes, ...propios } : { tab: destino, ...comunes };
      expectHref(href, "/historico", params);
    }
    assert.match(html, /<option\b[^>]*selected=""[^>]*>Centro Sur QA \(inactiva\)<\/option>/);
  }
});

test("Histórico UI: paginación normal, solicitud fuera de rango y límite truncado", async () => {
  const base = { tab: "eventos", ...fechas, pisciculturaId: inactivo.id, q: "búsqueda & QA", estado: "abierto", tipo: "ALARMA", pageSize: "2" };
  const ver = (page, total, items) => fixture({ consultar: (_db, raw) => lectura(raw, items, { total }) })
    .render({ ...base, page: String(page) });
  const primera = await ver(1, 5, [evento, { ...evento, id: uuid(14) }]);
  assert.match(primera, /role="status"[^>]*>Mostrando 1–2 de 5 resultados<\/p>/);
  assert.match(primera, /aria-disabled="true">Anterior<\/span>/);
  expectHref(link(primera, "Siguiente").href, "/historico", { ...base, page: "2" });
  const intermedia = await ver(2, 5, [evento, { ...evento, id: uuid(14) }]);
  assert.match(intermedia, /Mostrando 3–4 de 5 resultados/);
  expectHref(link(intermedia, "Anterior").href, "/historico", base);
  expectHref(link(intermedia, "Siguiente").href, "/historico", { ...base, page: "3" });
  const fuera = await ver(4, 5, []);
  assert.match(fuera, /role="alert"[^>]*>La página solicitada está fuera del rango disponible/);
  assert.doesNotMatch(fuera, /No se encontraron|Mostrando|<table\b/);
  expectHref(link(fuera, "Volver a la primera página").href, "/historico", base);
  assert.equal(links(fuera, "Anterior").length + links(fuera, "Siguiente").length, 0);
  for (const total of [20_000, 20_001]) {
    const grande = await ver(10_000, total, [evento, { ...evento, id: uuid(14) }]);
    assert.ok(grande.includes(`${new Intl.NumberFormat("es-CL").format(total)} resultados`));
    assert.match(grande, /Página 10\.000 de 10\.000/);
    assert.equal(grande.includes("Afina los filtros"), total === 20_001);
    assert.doesNotMatch(grande, /page=10001/);
    assert.match(grande, /aria-disabled="true">Siguiente<\/span>/);
    expectHref(link(grande, "Anterior").href, "/historico", { ...base, page: "9999" });
    if (total === 20_001) expectHref(link(grande, "Volver a la primera página").href, "/historico", base);
  }
});

test("Histórico UI: formulario GET SSR ofrece controles de cada fuente y loading accesible", async () => {
  for (const [tab, especifico] of Object.entries({ eventos: "tipo", camaras: "tipoCamara", bitacora: null, reportes: null })) {
    const manual = tab === "eventos";
    const html = await fixture().render({ ...(manual ? fechas : { periodo: "90d" }), tab, page: "2", q: "Norte & Sur" });
    const form = html.match(/<form\b[\s\S]*?<\/form>/)?.[0];
    assert.ok(form);
    assert.match(form, /<form\b(?=[^>]*method="get")(?=[^>]*action="\/historico")/);
    assert.match(form, new RegExp(`<input\\b(?=[^>]*type="hidden")(?=[^>]*name="tab")(?=[^>]*value="${tab}")`));
    assert.match(form, /<input\b(?=[^>]*type="search")(?=[^>]*name="q")(?=[^>]*maxLength="120")(?=[^>]*value="Norte &amp; Sur")/);
    assert.doesNotMatch(form, /\bname="page"/);
    const fechasInputs = [...form.matchAll(/<input\b[^>]*type="date"[^>]*>/g)].map(([input]) => input);
    assert.equal(fechasInputs.length, 2);
    for (const input of fechasInputs) {
      assert.match(input, /lang="es-CL"/);
      assert.equal(input.includes('required=""'), manual);
      assert.equal(input.includes('disabled=""'), !manual);
    }
    for (const campo of ["tipo", "tipoCamara"]) assert.equal(form.includes(`name="${campo}"`), campo === especifico);
    assert.equal(form.includes('name="estado"'), especifico !== null);
    expectHref(link(form, "Limpiar").href, "/historico", { tab });
  }
  const loading = renderToStaticMarkup(createElement(moduleLoader(doblesSSR)(`${ruta}/loading.tsx`).default));
  assert.match(loading, /role="status"[^>]*>Cargando histórico operacional…/);
  assert.match(loading, /<div\b(?=[^>]*role="region")(?=[^>]*aria-busy="true")(?=[^>]*aria-label="Histórico operacional")/);
});

test("Histórico UI: el listener formdata normaliza q y omite opcionales vacíos", () => {
  // Invoca el ref y el listener reales con un formulario doble; no simula el envío del navegador.
  const ui = moduleLoader({
    ...doblesSSR,
    react: {
      ...React, useState: (inicial) => [inicial, noDb], useRef: (actual) => ({ current: actual }),
      useCallback: (fn) => fn,
    },
  });
  const { HistoricoFilters } = ui("src/components/historico/historico-filters.tsx");
  const raw = { ...fechas, tab: "eventos" };
  const { filtros } = lectura(raw);
  const element = HistoricoFilters({ tab: raw.tab, rango: fechas, filtros, centros: [activo] });
  const listeners = new Map();
  const form = {
    addEventListener(event, listener) {
      assert.equal(event, "formdata");
      assert.equal(listeners.has(event), false);
      listeners.set(event, listener);
    },
    removeEventListener(event, listener) {
      assert.equal(listener, listeners.get(event));
      listeners.delete(event);
    },
  };
  const cleanup = element.props.ref(form);
  const listener = listeners.get("formdata");
  assert.equal(typeof listener, "function");
  for (const [q, tipo, estado, esperado] of [
    ["  \t", "", "todos", {}],
    ["  Área \n & + %_\\   ", "ALARMA", "abierto", { q: "Área & + %_\\", tipo: "ALARMA", estado: "abierto" }],
  ]) {
    const formData = new FormData();
    for (const [k, v] of Object.entries({ ...raw, q, tipo, estado, pisciculturaId: "" })) formData.set(k, v);
    listener({ formData });
    assert.deepEqual(Object.fromEntries(formData), { ...raw, ...esperado });
  }
  cleanup();
  assert.equal(listeners.size, 0);
});
