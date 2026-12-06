const assert = require("node:assert/strict");
const { test } = require("node:test");
const { moduleLoader } = require("./load-module.cjs");

const load = moduleLoader();
const { parseEstadisticasSearch, estadisticasHref, estadisticasEventosHref } = load("src/lib/estadisticas/search.ts");
const { parseEventoSearch } = load("src/lib/eventos/search.ts");
const { aggregateEstadisticasOperacionales, formatEstadisticasNumero } = load("src/lib/estadisticas/aggregations.ts");
const { getEstadisticasOperacionales } = load("src/lib/estadisticas/queries.ts");

const now = new Date("2026-07-16T06:00:00Z");
const personalizado = (desde, hasta = desde) => ({ periodo: "personalizado", desde, hasta });
const uuid = (n) => `34de17af-14ad-4f88-b4c8-${String(n).padStart(12, "0")}`;
const camposIds = ["pisciculturaId", "areaId", "parametroId", "motivoId", "submotivoId"];
const filtros = Object.fromEntries(camposIds.map((campo, i) => [campo, uuid(i + 1)]));
const ceroTipos = { FALLA: 0, ALARMA: 0, INCIDENCIA: 0, SIN_TIPO: 0 };

function parse(raw, clock = now) {
  const result = parseEstadisticasSearch(raw, clock);
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  return result.data;
}

function invalid(raw, ...fields) {
  const result = parseEstadisticasSearch(raw, now);
  assert.equal(result.ok, false);
  assert.deepEqual(Object.keys(result.errors).sort(), fields.sort());
}

test("Estadísticas: presets inclusivos según hoy en Santiago, incluso al cruzar mes/año", () => {
  const clock = new Date("2027-01-02T02:59:59.999Z"); // Todavía 1 de enero en Santiago.
  for (const [raw, periodo, primero, ultimo, cantidad] of [
    [{}, "7d", "2026-12-26", "2027-01-01", 7],
    [{ periodo: "7d" }, "7d", "2026-12-26", "2027-01-01", 7],
    [{ periodo: "15d" }, "15d", "2026-12-18", "2027-01-01", 15],
    [{ periodo: "mes", desde: "inválido", hasta: "inválido" }, "mes", "2027-01-01", "2027-01-01", 1],
  ]) {
    const search = parse(raw, clock);
    assert.equal(search.periodo, periodo);
    assert.equal(search.ventana.dias.length, cantidad);
    assert.equal(search.ventana.dias[0], primero);
    assert.equal(search.ventana.dias.at(-1), ultimo);
    assert.equal(search.ventana.desde.toISOString(), `${primero}T03:00:00.000Z`);
    assert.equal(search.ventana.hasta.toISOString(), "2027-01-02T03:00:00.000Z");
  }
  assert.deepEqual(parse({ periodo: "mes" }, new Date("2027-01-02T03:00:00Z")).ventana.dias,
    ["2027-01-01", "2027-01-02"]);
});

test("Estadísticas: errores de rango, valores repetidos, UUID y tipos exactos", () => {
  for (const raw of [null, [], "7d"]) invalid(raw, "form");
  invalid({ periodo: "90d" }, "periodo");
  invalid({ periodo: "personalizado" }, "desde", "hasta");
  for (const dia of ["2026-02-29", "2026-04-31", "2026-7-15", "2026-07-15T00:00:00Z"]) {
    invalid(personalizado(dia, "2026-07-16"), "desde");
    invalid(personalizado("2026-07-15", dia), "hasta");
  }
  invalid(personalizado("2026-07-16", "2026-07-15"), "hasta");
  invalid(personalizado("2024-01-01", "2025-01-01"), "hasta");
  const max = parse(personalizado("2024-01-01", "2024-12-31")).ventana;
  assert.equal(max.dias.length, 366);
  assert.ok(max.dias.includes("2024-02-29"));
  assert.equal(max.hasta.toISOString(), "2025-01-01T03:00:00.000Z");
  for (const campo of ["periodo", "desde", "hasta", "tipo", ...camposIds]) {
    invalid({ ...personalizado("2026-07-15"), [campo]: ["repetido", "repetido"] }, campo);
  }
  for (const campo of camposIds) invalid({ [campo]: "no-es-uuid" }, campo);
  for (const tipo of ["Falla", "falla", "SIN_TIPO", " FALLA ", 3]) invalid({ tipo }, "tipo");
  for (const tipo of ["FALLA", "ALARMA", "INCIDENCIA"]) {
    assert.deepEqual(parse({ ...filtros, tipo, areaId: filtros.areaId.toUpperCase() }).filtros, { ...filtros, tipo });
  }
});

test("Estadísticas: URL canónica de filtros y enlaces de Eventos con instantes y detalle", () => {
  const raw = { ...personalizado("2026-07-15", "2026-07-16"), ...filtros, tipo: "ALARMA" };
  const search = parse({ ...raw, extra: "ignorar" });
  const url = new URL(estadisticasHref(search), "http://localhost");
  assert.equal(url.pathname, "/estadisticas");
  assert.deepEqual(Object.fromEntries(url.searchParams), raw);
  assert.deepEqual(parse(Object.fromEntries(url.searchParams)), search);
  assert.equal(estadisticasHref(parse({ periodo: "15d", desde: "2020-01-01" })), "/estadisticas?periodo=15d");

  for (const id of [undefined, "inválido", uuid(20)]) {
    const detalle = id === uuid(20);
    const eventos = new URL(estadisticasEventosHref(search, id), "http://localhost");
    assert.equal(eventos.pathname, "/eventos");
    assert.deepEqual(Object.fromEntries(eventos.searchParams), {
      vista: "tarjetas", pisciculturaId: filtros.pisciculturaId,
      desde: "2026-07-15T04:00:00.000Z", hasta: "2026-07-17T04:00:00.000Z",
      ...(detalle ? { detalle: id } : {}),
    });
    assert.equal(eventos.hash, detalle ? "#evento-detalle" : "");
  }
});

test("Estadísticas: ambos límites llegan intactos al parser de Eventos en los extremos del calendario", () => {
  for (const fecha of ["0001-01-01", "9999-12-31"]) {
    const search = parse({ ...personalizado(fecha), pisciculturaId: filtros.pisciculturaId });
    const url = new URL(estadisticasEventosHref(search, uuid(20)), "http://localhost");
    assert.equal(url.pathname, "/eventos");
    assert.equal(url.searchParams.get("desde"), search.ventana.desde.toISOString());
    if (fecha === "9999-12-31") {
      assert.equal(url.searchParams.get("hasta"), "9999-12-31T15:00:00.000-12:00");
      assert.equal(search.ventana.hasta.toISOString(), "+010000-01-01T03:00:00.000Z");
    } else {
      assert.equal(url.searchParams.get("hasta"), search.ventana.hasta.toISOString());
    }
    const result = parseEventoSearch(Object.fromEntries(url.searchParams));
    assert.deepEqual(result.errors, {});
    assert.equal(result.panelError, undefined);
    assert.deepEqual(result.panel, { mode: "detalle", id: uuid(20) });
    assert.equal(result.data.pisciculturaId, filtros.pisciculturaId);
    assert.deepEqual([result.data.desde, result.data.hasta], [search.ventana.desde, search.ventana.hasta]);
  }
});

const santa = { id: uuid(1), nombre: "Santa Juana", activa: true, orden: 2 };
const otro = { id: uuid(2), nombre: "Otro centro", activa: false, orden: 1 };
const area = { id: uuid(3), nombre: "Entrada", activa: false };
const parametro = { id: uuid(4), nombre: "Oxígeno", unidad: "mg/L", activo: false };
const parametro2 = { id: uuid(5), nombre: "Nivel", unidad: null, activo: true };
const motivo = { id: uuid(6), nombre: "Sensor", activo: false };
const submotivo = { id: uuid(7), motivoId: motivo.id, nombre: "Lectura", activo: false };

function evento(n, inicio, fin, overrides = {}) {
  return {
    id: uuid(n), inicio: new Date(inicio), fin: fin === null ? null : new Date(fin),
    tipo: "Falla", ocurrencias: 1, piscicultura: santa, area: null, motivo: null,
    submotivo: null, parametro: null, valor: null, personal: null, observacion: null,
    estanques: [], ...overrides,
  };
}

test("Estadísticas: días de 23/25 horas en Santiago y prorrateo por día civil real", () => {
  for (const [fecha, limites, alrededor, duracion] of [
    ["2026-09-06", ["2026-09-06T04:00:00.000Z", "2026-09-07T03:00:00.000Z"],
      ["2026-09-05", "2026-09-07"], 23],
    ["2026-04-04", ["2026-04-04T03:00:00.000Z", "2026-04-05T04:00:00.000Z"],
      ["2026-04-03", "2026-04-05"], 25],
  ]) {
    const { ventana } = parse(personalizado(fecha));
    assert.deepEqual([ventana.desde.toISOString(), ventana.hasta.toISOString()], limites);
    const amplia = parse(personalizado(...alrededor)).ventana;
    const result = aggregateEstadisticasOperacionales([
      evento(31, amplia.desde, amplia.hasta, { ocurrencias: 12 }),
    ], amplia, amplia.hasta);
    assert.deepEqual(result.evolucion.map(({ horas }) => horas), [24, duracion, 24]);
    assert.deepEqual(result.evolucion.map(({ iniciados }) => iniciados), [1, 0, 0]);
    assert.equal(result.kpis.horasImpacto, 48 + duracion);
    assert.equal(result.kpis.totalOcurrencias, 12);
  }
});

test("Estadísticas: recorte, evolución diaria, barras, ranking y detalle completo de abiertos", () => {
  const { ventana } = parse(personalizado("2026-07-15", "2026-07-16"));
  const inicio = "2026-07-15T02:00:00Z";
  const abierto = evento(30, inicio, null, {
    tipo: "Alarma", ocurrencias: 7, area, parametro, motivo, submotivo,
    valor: "3.4", personal: "Turno QA", observacion: "Revisión", estanques: ["2", "10", "B"],
  });
  const alAhora = evento(35, now, null, { ocurrencias: 4 });
  const result = aggregateEstadisticasOperacionales([
    abierto,
    evento(31, "2026-07-16T03:00:00Z", "2026-07-16T05:00:00Z", { ocurrencias: 3, parametro }),
    evento(32, "2026-07-15T05:00:00Z", "2026-07-15T06:00:00Z",
      { tipo: "falla", ocurrencias: 2, piscicultura: otro, parametro: parametro2 }),
    evento(33, "2026-07-15T06:00:00Z", "2026-07-15T07:00:00Z", { tipo: null, piscicultura: otro }),
    evento(34, "2026-07-16T08:00:00Z", null, { tipo: "Incidencia", ocurrencias: 5, piscicultura: otro }),
    alAhora,
  ], ventana, now);

  assert.deepEqual(result.kpis, { totalEventos: 6, totalOcurrencias: 22, horasImpacto: 30, enCurso: 2, centrosAfectados: 2 });
  assert.deepEqual(result.porTipo, { FALLA: 2, ALARMA: 1, INCIDENCIA: 1, SIN_TIPO: 2 });
  assert.deepEqual(result.enCursoPorTipo, { ...ceroTipos, FALLA: 1, ALARMA: 1 });
  assert.equal(result.centrosEnCurso, 1);
  assert.deepEqual(result.evolucion, [
    { fecha: "2026-07-15", etiqueta: "15/07", eventos: 4, iniciados: 3, horas: 27 },
    { fecha: "2026-07-16", etiqueta: "16/07", eventos: 4, iniciados: 2, horas: 3 },
  ]);
  assert.deepEqual(result.porPiscicultura, [
    { pisciculturaId: otro.id, nombre: otro.nombre, activa: false, total: 3, fallas: 0, alarmas: 0,
      incidencias: 1, sinTipo: 2, ocurrencias: 8, horas: 2 },
    { pisciculturaId: santa.id, nombre: santa.nombre, activa: true, total: 3, fallas: 2, alarmas: 1,
      incidencias: 0, sinTipo: 0, ocurrencias: 14, horas: 28 },
  ]);
  assert.deepEqual(result.rankingParametros, [
    { parametroId: parametro.id, nombre: parametro.nombre, unidad: "mg/L", activo: false, eventos: 2, ocurrencias: 10, horas: 28 },
    { parametroId: parametro2.id, nombre: parametro2.nombre, unidad: null, activo: true, eventos: 1, ocurrencias: 2, horas: 1 },
  ]);
  const { fin: _fin, tipo, ...detalle } = abierto;
  assert.deepEqual(result.enCurso.map(({ id, horasEnPeriodo }) => [id, horasEnPeriodo]), [[alAhora.id, 0], [abierto.id, 26]]);
  assert.deepEqual(result.enCurso[1], {
    ...detalle, tipo: "ALARMA", tipoOriginal: tipo, horasTranscurridas: 28, horasEnPeriodo: 26,
  });
});

test("Estadísticas: ventana pasada, días vacíos y presentación es-CL después de sumar", () => {
  const { ventana } = parse(personalizado("2026-07-14", "2026-07-15"));
  const corto = (n, inicio, fin) => evento(n, `2026-07-15T${inicio}Z`, `2026-07-15T${fin}Z`);
  const result = aggregateEstadisticasOperacionales([
    corto(41, "04:00:00.000", "04:00:14.400"),
    corto(42, "04:01:00.000", "04:01:14.400"),
  ], ventana, now);
  assert.equal(result.kpis.horasImpacto, 0.008);
  assert.deepEqual(result.evolucion.map(({ eventos, iniciados, horas }) => [eventos, iniciados, horas]),
    [[0, 0, 0], [2, 2, 0.008]]);
  assert.equal(formatEstadisticasNumero(0.004), "0");
  assert.equal(formatEstadisticasNumero(result.kpis.horasImpacto), "0,01");
  assert.equal(formatEstadisticasNumero(12345.675), "12.345,68");
  assert.equal(formatEstadisticasNumero(1.5), "1,5");

  const historico = aggregateEstadisticasOperacionales([
    evento(43, "2026-07-15T05:00:00Z", null, { tipo: null }),
  ], ventana, now);
  assert.equal(historico.kpis.horasImpacto, 23);
  assert.equal(historico.enCurso[0].horasTranscurridas, 25);
  assert.equal(historico.enCurso[0].tipoOriginal, null);
  assert.deepEqual(historico.enCursoPorTipo, { ...ceroTipos, SIN_TIPO: 1 });
});

test("Estadísticas: torta de ocurrencias top seis, Otros sintético y desglose íntegro", () => {
  const { ventana } = parse(personalizado("2026-07-15"));
  const eventos = [10, 9, 8, 7, 6, 5, 4, 3].map((ocurrencias, i) =>
    evento(70 + i, "2026-07-15T05:00:00Z", "2026-07-15T06:00:00Z", {
      ocurrencias, motivo: i === 7 ? null : { id: uuid(50 + i), nombre: i === 0 ? "Otros" : `Motivo ${i}`, activo: true },
    }));
  const { motivosCompletos, tortaMotivos } = aggregateEstadisticasOperacionales(eventos.reverse(), ventana, now);
  assert.deepEqual(motivosCompletos.map(({ ocurrencias, porcentaje }) => [ocurrencias, porcentaje]),
    [10, 9, 8, 7, 6, 5, 4, 3].map((n) => [n, 100 * n / 52]));
  assert.deepEqual(motivosCompletos.at(-1), { motivoId: null, nombre: "Sin motivo", eventos: 1, ocurrencias: 3, porcentaje: 300 / 52 });
  assert.deepEqual(tortaMotivos.slice(0, 6), motivosCompletos.slice(0, 6).map((fila) => ({ ...fila, esOtros: false })));
  assert.deepEqual(tortaMotivos.at(-1),
    { motivoId: null, nombre: "Otros", eventos: 2, ocurrencias: 7, porcentaje: 700 / 52, esOtros: true });
  assert.equal(tortaMotivos[0].nombre, "Otros");
  const seis = aggregateEstadisticasOperacionales(eventos.slice(0, 6), ventana, now).tortaMotivos;
  assert.equal(seis.length, 6);
  assert.ok(seis.every(({ esOtros }) => esOtros === false));
});

test("Estadísticas: filtros sintácticamente inválidos se rechazan antes de acceder a Prisma", async () => {
  const db = { get $transaction() { assert.fail("No debe acceder a Prisma para filtros inválidos"); } };
  assert.deepEqual(await getEstadisticasOperacionales(db, { tipo: ["ALARMA", "FALLA"] }, now),
    { ok: false, errors: { tipo: "Indica un solo valor de texto." } });
});
