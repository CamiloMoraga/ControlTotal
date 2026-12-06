const assert = require("node:assert/strict");
const { test } = require("node:test");
const { moduleLoader } = require("./load-module.cjs");

const load = moduleLoader();
const { parseHistoricoSearch, historicoHref } = load("src/lib/historico/search.ts");
const { getHistorico } = load("src/lib/historico/queries.ts");
const now = new Date("2027-01-02T02:59:59.999Z");
const centro = "34de17af-14ad-4f88-b4c8-000000000001";
const fechas = (desde, hasta = desde) => ({ periodo: "personalizado", desde, hasta });

function parse(raw, clock = now) {
  const result = parseHistoricoSearch(raw, clock);
  assert.equal(result.ok, true, JSON.stringify({ raw, result }));
  return result.data;
}

function invalid(raw, ...campos) {
  const result = parseHistoricoSearch(raw, now);
  assert.equal(result.ok, false, JSON.stringify({ raw, result }));
  assert.deepEqual(Object.keys(result.errors).sort(), campos.sort());
}

test("Histórico: defaults y presets cuentan días civiles desde hoy en Santiago", () => {
  const { tab, filtros } = parse({});
  assert.equal(tab, "eventos");
  assert.deepEqual(filtros, {
    periodo: "30d", pisciculturaId: undefined, estado: "todos", tipo: undefined,
    tipoCamara: undefined, page: 1, pageSize: 25, q: null,
  });
  for (const [raw, desde, dias] of [
    [{}, "2026-12-03", 30],
    [{ periodo: "7d" }, "2026-12-26", 7],
    [{ periodo: "30d" }, "2026-12-03", 30],
    [{ periodo: "90d" }, "2026-10-04", 90],
  ]) {
    const { ventana } = parse(raw);
    assert.deepEqual(ventana, {
      desdeCivil: desde, hastaCivil: "2027-01-01",
      desdeInstante: new Date(`${desde}T03:00:00Z`), hastaInstante: new Date("2027-01-02T03:00:00Z"),
      desdeDate: new Date(`${desde}T00:00:00Z`), hastaDate: new Date("2027-01-01T00:00:00Z"),
    });
    assert.equal((ventana.hastaDate - ventana.desdeDate) / 86_400_000 + 1, dias);
  }
  const despues = parse({ periodo: "7d" }, new Date("2027-01-02T03:00:00Z")).ventana;
  assert.deepEqual([despues.desdeCivil, despues.hastaCivil], ["2026-12-27", "2027-01-02"]);
  assert.equal(despues.hastaInstante.toISOString(), "2027-01-03T03:00:00.000Z");
});

test("Histórico: en DST los instantes abarcan 23/25 h y DATE no cambia de día", () => {
  for (const [dia, desde, hasta, horas] of [
    ["2026-09-06", "2026-09-06T04:00:00.000Z", "2026-09-07T03:00:00.000Z", 23],
    ["2026-04-04", "2026-04-04T03:00:00.000Z", "2026-04-05T04:00:00.000Z", 25],
  ]) {
    const { ventana } = parse(fechas(dia));
    assert.deepEqual([ventana.desdeInstante.toISOString(), ventana.hastaInstante.toISOString()], [desde, hasta]);
    assert.equal((ventana.hastaInstante - ventana.desdeInstante) / 3_600_000, horas);
    assert.deepEqual([ventana.desdeDate.toISOString(), ventana.hastaDate.toISOString()],
      Array(2).fill(`${dia}T00:00:00.000Z`));
  }
});

test("Histórico: calendario personalizado estricto y de hasta 366 días inclusivos", () => {
  for (const raw of [null, [], new URLSearchParams(), "eventos"]) invalid(raw, "form");
  assert.deepEqual(Object.keys(parseHistoricoSearch({}, new Date(NaN)).errors), ["form"]);
  invalid({ periodo: "15d" }, "periodo");
  invalid({ periodo: "personalizado" }, "desde", "hasta");
  for (const dia of ["0000-01-01", "2026-02-29", "2026-04-31", "2026-7-15", "2026-07-15T00:00:00Z"]) {
    invalid(fechas(dia, "2026-07-16"), "desde");
    invalid(fechas("2026-07-15", dia), "hasta");
  }
  invalid(fechas("2026-07-16", "2026-07-15"), "hasta");
  invalid(fechas("2024-01-01", "2025-01-01"), "hasta");
  const max = parse(fechas("2024-01-01", "2024-12-31")).ventana;
  assert.equal((max.hastaDate - max.desdeDate) / 86_400_000 + 1, 366);
  for (const dia of ["0001-01-01", "2000-02-29", "9999-12-31"]) {
    const { ventana } = parse(fechas(dia));
    assert.equal(ventana.desdeDate.toISOString(), `${dia}T00:00:00.000Z`);
    assert.equal(ventana.hastaCivil, dia);
    assert.ok(ventana.hastaInstante > ventana.desdeInstante);
  }
  invalid({ periodo: "7d", desde: "no-fecha" }, "desde");
});

test("Histórico: rechaza repetidos, UUID, páginas y tipos inválidos incluso fuera de la pestaña", () => {
  for (const campo of [
    "tab", "periodo", "desde", "hasta", "pisciculturaId", "estado", "tipo", "tipoCamara", "page", "pageSize", "q",
  ]) invalid({ ...fechas("2026-07-15"), [campo]: ["repetido", "repetido"] }, campo);
  invalid({ tab: "cámara" }, "tab");
  invalid({ estado: "cerrado" }, "estado");
  invalid({ pisciculturaId: "no-es-uuid" }, "pisciculturaId");
  invalid({ tab: "reportes", tipo: "Falla", tipoCamara: "ALARMA" }, "tipo", "tipoCamara");
  for (const [campo, max] of [["page", 10_000], ["pageSize", 100]]) {
    for (const valor of ["0", "-1", "1.5", "1e1", " 1 ", String(max + 1), "9007199254740993", 1]) {
      invalid({ [campo]: valor }, campo);
    }
    assert.equal(parse({ [campo]: "1" }).filtros[campo], 1);
    assert.equal(parse({ [campo]: String(max) }).filtros[campo], max);
  }
  assert.equal(parse({ pisciculturaId: centro.toUpperCase() }).filtros.pisciculturaId, centro);
});

test("Histórico: normaliza q y aplica el máximo después de normalizar", () => {
  assert.equal(parse({ q: "\r\n\u00a0\t" }).filtros.q, null);
  assert.equal(parse({ q: " \tÁrbol\u00a0 \n norte  " }).filtros.q, "Árbol norte");
  const a119 = "x".repeat(119);
  assert.equal(parse({ q: `  ${a119}a  ` }).filtros.q.length, 120);
  assert.equal(parse({ q: `  ${"x".repeat(118)} \t a  ` }).filtros.q.length, 120);
  invalid({ q: `${a119}ab` }, "q");
  invalid({ q: "\0" }, "q");
  invalid({ q: "\uD800" }, "q");
});

test("Histórico: enlace canónico, filtros de otras pestañas y q sin doble codificación", () => {
  assert.equal(historicoHref(parse({})), "/historico?tab=eventos&periodo=30d");
  assert.equal(historicoHref(parse({ desde: "2020-01-01", periodo: "7d" })),
    "/historico?tab=eventos&periodo=7d");
  const q = "Árbol & + %_\\";
  const raw = {
    ...fechas("2026-04-04", "2026-04-05"), tab: "reportes", pisciculturaId: centro,
    estado: "abierto", tipo: "ALARMA", tipoCamara: "INTERMITENTE", q, page: "2", pageSize: "10",
  };
  const search = parse({ ...raw, noReconocido: "omitir" });
  const href = new URL(historicoHref(search), "http://localhost");
  assert.equal(href.pathname, "/historico");
  assert.equal(href.hash, "");
  assert.equal(href.searchParams.getAll("q").length, 1);
  assert.deepEqual(Object.fromEntries(href.searchParams), raw);
  assert.deepEqual(parse(Object.fromEntries(href.searchParams)), search);
});

test("Histórico: entrada inválida no consulta y fallo de infraestructura no se filtra", async () => {
  const opciones = [];
  const db = {
    async $transaction(_work, option) {
      opciones.push(option);
      throw new Error("detalle privado del driver");
    },
  };
  const invalido = { tab: "reportes", tipoCamara: "alarma" };
  assert.deepEqual(await getHistorico(db, invalido, now), parseHistoricoSearch(invalido, now));
  assert.deepEqual(opciones, []);
  assert.deepEqual(await getHistorico(db, {}, now), {
    ok: false, code: "UNAVAILABLE", errors: { form: "No se pudo consultar el histórico." },
  });
  assert.deepEqual(opciones, [{ isolationLevel: "RepeatableRead" }]);
});
