const { test } = require("node:test");
const assert = require("node:assert/strict");
const { moduleLoader } = require("./load-module.cjs");
const {
  EVENTO_LIMITS, EVENTO_REFERENCIAS, parseEventoDateTime, parseEventoId,
  validateEvento, validateCierreEvento, validateEventoFilters,
} = moduleLoader()("src/lib/eventos/validation.ts");

const id = "96b516de-4cf6-454b-b558-241844258d84";

function form(fields = {}, estanques = []) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    pisciculturaId: id, tipo: "Falla", inicio: "2026-01-15T09:30", ...fields,
  })) data.set(key, value);
  for (const value of estanques) data.append("estanques", value);
  return data;
}

function instant(input) {
  const result = parseEventoDateTime(input);
  assert.equal(result.ok, true, String(input));
  return result.value.toISOString();
}

test("fechas de Santiago en verano/invierno y entradas con offset producen instantes exactos", () => {
  assert.equal(instant("2026-01-15T09:30"), "2026-01-15T12:30:00.000Z");
  assert.equal(instant("2026-07-15T09:30"), "2026-07-15T13:30:00.000Z");
  assert.equal(instant("2026-07-15T09:30:05.07+01:30"), "2026-07-15T08:00:05.070Z");
  assert.equal(instant("2024-02-29T09:30Z"), "2024-02-29T09:30:00.000Z");
  for (const value of [
    undefined, "", "2026-02-29T09:30", "2026-04-31T09:30", "2026-01-01T24:00",
    "2026-01-01T12:00:60Z", "2026-01-01T12:00:00.1234Z", "2026-01-01T12:00+24:00",
    "2026-01-01T12:00-03:60", "2026-01-01 12:00", "0000-01-01T12:00Z",
  ]) assert.equal(parseEventoDateTime(value).ok, false, String(value));
});

test("Santiago: hueco y repetición exigen offset; offsets distinguen ambas horas repetidas", () => {
  assert.match(parseEventoDateTime("2026-09-06T00:30").message, /no existe.*offset/i);
  assert.match(parseEventoDateTime("2026-04-04T23:30").message, /ambigua.*offset/i);
  assert.equal(instant("2026-09-06T00:30-04:00"), "2026-09-06T04:30:00.000Z");
  assert.equal(instant("2026-04-04T23:30-03:00"), "2026-04-05T02:30:00.000Z");
  assert.equal(instant("2026-04-04T23:30-04:00"), "2026-04-05T03:30:00.000Z");
  const repeated = validateEvento(form({ inicio: "2026-04-04T23:30-03:00", fin: "2026-04-04T23:30-04:00" }));
  assert.equal(repeated.data.fin - repeated.data.inicio, 3_600_000);
});

test("alta válida normaliza opcionales, UUID, observación y estanques sin perder valor textual", () => {
  const minimal = validateEvento(form({ fin: " ", personal: " \t ", observacion: " ", valor: " " }));
  assert.deepEqual(minimal.errors, {});
  assert.deepEqual(minimal.data, {
    pisciculturaId: id, inicio: new Date("2026-01-15T12:30:00Z"), fin: null, tipo: "Falla",
    ocurrencias: 1, personal: null, observacion: null, valor: null, parametroId: null,
    categoriaId: null, condicionId: null, areaId: null, motivoId: null, submotivoId: null, estanques: [],
  });
  const full = validateEvento(form({
    ...Object.fromEntries(EVENTO_REFERENCIAS.map((field) => [field, ` ${id.toUpperCase()} `])),
    tipo: "Incidencia", ocurrencias: String(EVENTO_LIMITS.ocurrencias), fin: "2026-01-15T09:31",
    personal: "  Operadora  ", observacion: "  Línea 1\nLínea 2  ", valor: "  No medible  ",
  }, [" B\t2 ", "a\u0301  1", "Á 1", "", " b 2 "]));
  assert.deepEqual(full.errors, {});
  for (const field of EVENTO_REFERENCIAS) assert.equal(full.data[field], id);
  assert.equal(full.data.fin.toISOString(), "2026-01-15T12:31:00.000Z");
  assert.equal(full.data.ocurrencias, 2147483647);
  assert.equal(full.data.personal, "Operadora");
  assert.equal(full.data.observacion, "Línea 1\nLínea 2");
  assert.equal(full.data.valor, "No medible");
  assert.deepEqual(full.data.estanques, ["B 2", "á 1"]);
  assert.equal(validateEvento(form({ tipo: "Alarma" })).data.tipo, "Alarma");
});

test("alta rechaza entradas inválidas, intervalos y dependencias, con errores por campo", () => {
  const cases = [
    ["pisciculturaId", ""], ["inicio", ""], ["tipo", ""], ["tipo", "falla"],
    ["fin", "2026-01-15T09:30"], ["fin", "2026-01-15T12:29:59Z"],
    ["fin", "2026-09-06T00:30"], ["valor", "10"], ["submotivoId", id],
    ...EVENTO_REFERENCIAS.map((field) => [field, "not-an-id"]),
    ...["0", "-1", "1.5", "1e2", "2147483648", ""].map((value) => ["ocurrencias", value]),
  ];
  for (const [field, value] of cases) {
    const result = validateEvento(form({ [field]: value }));
    assert.equal(result.data, undefined, `${field}: ${value}`);
    assert.ok(result.errors[field], `${field}: ${value}`);
  }
  assert.equal(parseEventoId(null), null);
  assert.equal(parseEventoId({ toString: () => id }), null);
  assert.ok(validateEvento(null).errors.form);
  const duplicate = form();
  duplicate.append("inicio", "2026-01-15T09:31");
  assert.ok(validateEvento(duplicate).errors.inicio);
  assert.ok(validateEvento(form({ personal: new Blob(["dato"]) })).errors.personal);
});

test("límites de texto y estanques se aplican en el borde y rechazan archivos o NUL", () => {
  for (const field of ["personal", "observacion", "valor"]) {
    const options = { parametroId: id };
    const exact = "a".repeat(EVENTO_LIMITS[field]);
    assert.equal(validateEvento(form({ ...options, [field]: exact })).data[field], exact);
    for (const value of [`${exact}a`, "a\0b"]) {
      assert.ok(validateEvento(form({ ...options, [field]: value })).errors[field], field);
    }
  }
  const exact = "a".repeat(EVENTO_LIMITS.estanque);
  assert.deepEqual(validateEvento(form({}, [exact])).data.estanques, [exact]);
  const labels = Array.from({ length: EVENTO_LIMITS.estanques }, (_, i) => String(i));
  assert.equal(validateEvento(form({}, labels)).data.estanques.length, EVENTO_LIMITS.estanques);
  for (const invalid of [[...labels, labels[0]], [`${exact}a`], ["a\0b"], [new Blob(["dato"])]]) {
    assert.ok(validateEvento(form({}, invalid)).errors.estanques);
  }
});

test("cierre exige fin; filtros aplican límites, extremos independientes y orden de ventana", () => {
  assert.ok(validateCierreEvento(form()).errors.fin);
  assert.ok(validateCierreEvento(form({ fin: "2026-04-04T23:30" })).errors.fin);
  assert.equal(validateCierreEvento(form({ fin: "2026-04-04T23:30-04:00" })).data.fin.toISOString(),
    "2026-04-05T03:30:00.000Z");
  const defaults = validateEventoFilters({}).data;
  assert.equal(defaults.desde, undefined);
  assert.equal(defaults.hasta, undefined);
  assert.equal(defaults.pisciculturaId, undefined);
  assert.equal(defaults.page, 1);
  assert.equal(defaults.pageSize, 25);
  const desde = "2026-01-15T12:30Z";
  const hasta = "2026-01-16T12:30Z";
  assert.equal(validateEventoFilters({ desde }).data.desde.toISOString(), "2026-01-15T12:30:00.000Z");
  assert.equal(validateEventoFilters({ hasta }).data.hasta.toISOString(), "2026-01-16T12:30:00.000Z");
  const { data } = validateEventoFilters({
    desde, hasta, pisciculturaId: id.toUpperCase(), page: "10000", pageSize: "100",
  });
  assert.equal(data.pisciculturaId, id);
  assert.equal(data.page, 10000);
  assert.equal(data.pageSize, 100);
  for (const [filters, field] of [
    [[], "form"], [{ desde, hasta: desde }, "hasta"], [{ desde: hasta, hasta: desde }, "hasta"],
    [{ desde: "2026-02-30T09:30" }, "desde"], [{ hasta: [hasta] }, "hasta"],
    [{ pisciculturaId: "x" }, "pisciculturaId"], [{ page: "0" }, "page"], [{ page: "10001" }, "page"],
    [{ pageSize: "101" }, "pageSize"], [{ pageSize: "1e2" }, "pageSize"],
  ]) assert.ok(validateEventoFilters(filters).errors[field], JSON.stringify(filters));
});

test("filtro de estado: valor por defecto todos y solo tres estados admitidos", () => {
  assert.equal(validateEventoFilters({}).data.estado, "todos");
  for (const estado of ["todos", "abierto", "finalizado"]) {
    const result = validateEventoFilters({ estado });
    assert.deepEqual(result.errors, {});
    assert.equal(result.data.estado, estado);
  }
  for (const estado of ["cerrado", "pendiente", "Abierto", "", ["abierto"], null, true]) {
    const result = validateEventoFilters({ estado });
    assert.equal(result.data, undefined, JSON.stringify(estado));
    assert.ok(result.errors.estado, JSON.stringify(estado));
  }
});
