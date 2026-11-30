const { test } = require("node:test");
const assert = require("node:assert/strict");
const { z } = require("zod");
const { moduleLoader } = require("./load-module.cjs");

const load = moduleLoader();
const dir = "src/lib/parametros-rutina/";
const { parseFechaCivil, fechaCivil, semanaCivil, hoySantiago, horaPrisma, horaCivil } = load(`${dir}dates.ts`);
const {
  configuracionSchema, fechaCivilSchema, jornadaMetaSchema, muestraSchema, responsableSchema, semanaCivilSchema,
  parseConfiguracion, parseConfiguracionPersistida, parseValor, validateFecha, validateJornadaMeta, validateMuestra, validateSemana,
} = load(`${dir}validation.ts`);
const { calcularDia, calcularSemana } = load(`${dir}calculations.ts`);
const { codigosPorSistema, puntosConfigurados, configuracionPredeterminada } = load(`${dir}constants.ts`);

const fecha = "2026-04-05";
const meta = { fecha, expectedUpdatedAt: null };
const muestra = { ...meta, sistema: "FRY", hora: "00:00", mediciones: [] };
const slots = ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00"];
const sistemas = ["HATCHERY", "FRY", "ONGROWING", "SMOLT_1", "SMOLT_2"];
const medicion = (codigo, valor, punto = "GENERAL") => ({ codigo, punto, valor });

function valido(result) {
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.data;
}

function invalido(result, field) {
  assert.equal(result.ok, false);
  assert.equal(result.code, "INVALID_INPUT");
  assert.equal(result.field, field);
}

test("calendario civil estricto y hoy en Santiago, sin normalizar desbordes", () => {
  for (const value of ["0001-01-01", "2000-02-29", "2024-02-29", "9999-12-31"]) {
    assert.equal(parseFechaCivil(value)?.toISOString(), `${value}T00:00:00.000Z`);
  }
  for (const value of [
    null, new Date(), ["2024-02-29"], "0000-01-01", "10000-01-01", "1900-02-29", "2026-02-29",
    "2026-04-31", "2026-00-01", "2026-13-01", "2026-01-00", "2026-1-01", " 2026-01-01",
    "2026-01-01\n", "2026-01-01T00:00:00Z",
  ]) assert.equal(parseFechaCivil(value), null, String(value));
  for (const [day, midnight] of [["2026-01-02", "03"], ["2026-07-02", "04"]]) {
    const instant = new Date(`${day}T${midnight}:00:00Z`);
    assert.equal(hoySantiago(instant), day);
    assert.equal(hoySantiago(new Date(+instant - 1)), `${day.slice(0, 8)}01`);
  }
});

test("lunes y domingo identifican la misma semana; navegación entre meses/años y extremos", () => {
  for (const [lunes, domingo, anterior, siguiente, fechas] of [
    ["2026-12-28", "2027-01-03", "2026-12-21", "2027-01-04",
      ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]],
    ["2024-02-26", "2024-03-03", "2024-02-19", "2024-03-04",
      ["2024-02-26", "2024-02-27", "2024-02-28", "2024-02-29", "2024-03-01", "2024-03-02", "2024-03-03"]],
  ]) {
    for (const anchor of [lunes, domingo]) {
      const week = semanaCivil(parseFechaCivil(anchor));
      assert.deepEqual(
        [fechaCivil(week.lunes), fechaCivil(week.domingo), week.anterior, week.siguiente, week.fechas.map(fechaCivil)],
        [lunes, domingo, anterior, siguiente, fechas],
      );
    }
  }
  assert.equal(semanaCivil(parseFechaCivil("0001-01-01")).anterior, null);
  assert.equal(semanaCivil(parseFechaCivil("9999-12-31")).siguiente, null);
});

test("seis slots civiles, incluso con cambio de hora; revisión ISO canónica y cabecera estricta", () => {
  for (const hora of slots) {
    assert.equal(horaPrisma(hora).toISOString(), `1970-01-01T${hora}:00.000Z`);
    assert.equal(horaCivil(horaPrisma(hora)), hora);
    assert.equal(valido(validateMuestra({ ...muestra, hora, fecha: "2026-09-06" })).hora, hora);
  }
  for (const hora of ["0:00", "00:00:00", "01:00", "24:00", " 04:00", null]) {
    invalido(validateMuestra({ ...muestra, hora }), "hora");
  }
  assert.equal(horaCivil(new Date("1970-01-01T04:00:01Z")), undefined);
  assert.equal(horaCivil(new Date("1970-01-01T04:00:00.001Z")), undefined);
  const expectedUpdatedAt = "2026-04-05T12:00:00.007Z";
  assert.equal(valido(validateJornadaMeta({ ...meta, expectedUpdatedAt })).expectedUpdatedAt, expectedUpdatedAt);
  for (const revision of [undefined, "2026-04-05T12:00:00Z", "2026-04-05T12:00:00.007+00:00", "2026-02-30T12:00:00.007Z"]) {
    for (const [validate, input] of [[validateJornadaMeta, meta], [validateMuestra, muestra]]) {
      invalido(validate({ ...input, expectedUpdatedAt: revision }), "expectedUpdatedAt");
    }
  }
  assert.equal(valido(validateJornadaMeta({ ...meta, responsable: " Operadora \t" })).responsable, "Operadora");
  assert.equal(valido(validateJornadaMeta({ ...meta, responsable: " " })).responsable, null);
  assert.equal(valido(validateJornadaMeta({ ...meta, responsable: "x".repeat(120) })).responsable.length, 120);
  for (const responsable of ["x".repeat(121), "A\0B", 42]) invalido(validateJornadaMeta({ ...meta, responsable }), "responsable");
  for (const [validate, input] of [[validateJornadaMeta, meta], [validateMuestra, muestra]]) {
    invalido(validate({ ...input, pisciculturaId: "otra" }), "form");
    invalido(validate({ ...input, fecha: "2026-04-31" }), "fecha");
  }
});

test("esquemas Zod reales: wrappers, configuración explícita en muestra y responsable omitido frente a borrado", () => {
  for (const schema of [configuracionSchema, fechaCivilSchema, jornadaMetaSchema, muestraSchema, responsableSchema, semanaCivilSchema]) {
    assert.ok(schema instanceof z.ZodType);
  }
  const fiscal = "2027-01-03";
  assert.equal(valido(validateFecha(fiscal)).toISOString(), `${fiscal}T00:00:00.000Z`);
  assert.equal(fechaCivil(valido(validateSemana(fiscal)).lunes), "2026-12-28");
  for (const fn of [validateFecha, validateSemana]) invalido(fn("2026-02-29"), "fecha");

  const config = { ...configuracionPredeterminada(), frySensores: [" f5 ", "f2", "f4", "F1", "F3"] };
  const input = { ...muestra, configuracion: config, mediciones: [medicion("O2", "0,000", "F5")] };
  const parsed = valido(validateMuestra(input));
  assert.deepEqual(parsed, muestraSchema.parse(input));
  assert.deepEqual(parsed.configuracion.frySensores, ["F1", "F2", "F3", "F4", "F5"]);
  assert.equal(parsed.mediciones[0].valor, "0");
  invalido(validateMuestra({ ...input, configuracion: {} }), "configuracion");
  invalido(validateMuestra({ ...input, mediciones: [{ ...input.mediciones[0], extra: true }] }), "mediciones");
  invalido(validateMuestra({ ...input, mediciones: [{ codigo: "O2", punto: "F5" }] }), "mediciones");
  assert.equal(valido(validateJornadaMeta(meta)).responsable, undefined);
  for (const responsable of [null, "", " \t "]) {
    assert.equal(valido(validateJornadaMeta({ ...meta, responsable })).responsable, null);
  }
});

test("snapshot explícito: cinco claves exactas, selecciones vacías y extremos canónicos de cada catálogo", () => {
  const base = configuracionPredeterminada();
  assert.deepEqual(base, {
    frySensores: ["F1", "F2", "F3", "F4", "F5"],
    fryEstanques: { F1: "", F2: "", F3: "", F4: "", F5: "" },
    ongrowingEstanques: [], smolt1Estanques: [], smolt2Estanques: [],
  });
  assert.deepEqual(valido(parseConfiguracion(base)), base);
  for (const invalid of [null, [], {}, { ...base, mediciones: [] }, { ...base, smolt1Estanques: undefined }]) {
    invalido(parseConfiguracion(invalid), "configuracion");
  }
  for (const [grupo, desde, hasta, ajeno] of [
    ["ongrowingEstanques", 35, 49, 1], ["smolt1Estanques", 1, 8, 35], ["smolt2Estanques", 9, 20, 49],
  ]) {
    const catalogo = Array.from({ length: hasta - desde + 1 }, (_, i) => String(desde + i));
    const entrada = [...catalogo].reverse().map((n) => ` ${n.padStart(6, "0")} `);
    assert.deepEqual(valido(parseConfiguracion({ ...base, [grupo]: entrada }))[grupo], catalogo, grupo);
    assert.deepEqual(valido(parseConfiguracion({ ...base, [grupo]: [hasta, desde] }))[grupo], [String(desde), String(hasta)]);
    for (const puntos of [[desde - 1], [hasta + 1], [ajeno], [desde, ` 0000${desde} `],
      [`000000${desde}`], [1000000], ["-1"], ["1.1"], ["1e2"]]) {
      invalido(parseConfiguracion({ ...base, [grupo]: puntos }), "configuracion");
    }
  }
});

test("Fry exige los cinco identificadores sin duplicados; sus etiquetas se recortan sin renombrarlos", () => {
  const base = configuracionPredeterminada();
  const largo = "x".repeat(20);
  const fryEstanques = { F1: "  Norte  1 ", F2: "\t  ", F3: ` ${largo} `, F4: "", F5: "Sur" };
  assert.deepEqual(valido(parseConfiguracion({ ...base, frySensores: [" f5 ", "F3", "f1", "F4", " f2"], fryEstanques })), {
    ...base, fryEstanques: { ...fryEstanques, F1: "Norte  1", F2: "", F3: largo },
  });
  for (const frySensores of [[], ["F1", "F2", "F3", "F4"], [...base.frySensores, "F6"],
    ["F1", "F2", "F3", "F4", "F9"], ["F1", "F2", "F3", "F4", " f1 "]]) {
    invalido(parseConfiguracion({ ...base, frySensores }), "configuracion");
  }
  for (const labels of [null, [], { F1: "" }, { ...fryEstanques, F6: "" },
    { ...fryEstanques, F1: "x".repeat(21) }, { ...fryEstanques, F4: "a\0b" }, { ...fryEstanques, F5: 9 }]) {
    invalido(parseConfiguracion({ ...base, fryEstanques: labels }), "configuracion");
  }
});

test("snapshot 4.4.1 solo se adapta en lectura y conserva los límites del validador legado", () => {
  const vacia = { frySensores: [], ongrowingEstanques: [], smolt1Estanques: [], smolt2Estanques: [] };
  const base = configuracionPredeterminada();
  const legacy = { ...vacia, frySensores: [" f9 ", "a1", "f10", "a".repeat(20)],
    ongrowingEstanques: [49, "1", "000035"], smolt1Estanques: ["999999", "08"], smolt2Estanques: ["20", "009", "2"] };
  const raw = structuredClone(legacy);
  const adaptada = { ...base, ongrowingEstanques: ["35", "49"], smolt1Estanques: ["8"], smolt2Estanques: ["9", "20"] };
  assert.deepEqual(valido(parseConfiguracionPersistida(vacia)), base);
  assert.deepEqual(valido(parseConfiguracionPersistida(legacy)), adaptada);
  assert.deepEqual(legacy, raw);
  assert.deepEqual(valido(parseConfiguracionPersistida(adaptada)), adaptada);
  for (const invalid of [legacy, vacia]) invalido(parseConfiguracion(invalid), "configuracion");
  for (const invalid of [{ ...legacy, fryEstanques: base.fryEstanques }, { ...legacy, mediciones: [] }, { frySensores: [] }]) {
    invalido(parseConfiguracionPersistida(invalid), "configuracion");
  }
  for (const [grupo, max] of Object.entries({ frySensores: 30, ongrowingEstanques: 50, smolt1Estanques: 50, smolt2Estanques: 50 })) {
    const fry = grupo === "frySensores";
    const entries = Array.from({ length: max + 1 }, (_, i) => `${fry ? "F" : ""}${i + 1}`);
    valido(parseConfiguracionPersistida({ ...vacia, [grupo]: entries.slice(0, max) }));
    for (const points of [
      entries, fry ? [" F1 ", "f1"] : [1, " 000001 "],
      ...(fry ? ["A".repeat(21), "A-1", "A 1", "Á", 1] : ["0000001", "1000000", "0", "-1", "1.1", "1e2"]).map((point) => [point]),
    ]) invalido(parseConfiguracionPersistida({ ...vacia, [grupo]: points }), "configuracion");
  }
});

test("matriz de cinco sistemas: SALINIDAD excluye HATCHERY, CO2 nunca, flujo activo solo ONGROWING", () => {
  for (const sistema of sistemas) {
    const sal = validateMuestra({ ...muestra, sistema, mediciones: [medicion("SALINIDAD", "2")] });
    if (sistema === "HATCHERY") invalido(sal, "mediciones");
    else assert.equal(valido(sal).mediciones[0].valor, "2");
    assert.deepEqual(codigosPorSistema(sistema), ["TEMP", "PH", "O2", ...(sistema === "HATCHERY" ? [] : ["SALINIDAD"])]);
    assert.deepEqual(puntosConfigurados(configuracionPredeterminada(), sistema, "O2"),
      sistema === "HATCHERY" ? ["GENERAL"] : sistema === "FRY" ? ["F1", "F2", "F3", "F4", "F5"]
         : []);
    invalido(validateMuestra({ ...muestra, sistema, mediciones: [medicion("CO2", "1")] }), "mediciones");
    const flujo = validateMuestra({ ...muestra, sistema, flujoAbierto: true });
    if (sistema === "ONGROWING") assert.equal(valido(flujo).flujoAbierto, true);
    else invalido(flujo, "flujoAbierto");
    for (const flujoAbierto of [false, null, undefined]) {
      assert.equal(valido(validateMuestra({ ...muestra, sistema, flujoAbierto })).flujoAbierto, flujoAbierto);
    }
  }
  const open = { ...muestra, sistema: "ONGROWING", flujoAbierto: true };
  for (const codigo of ["TEMP", "PH", "SALINIDAD"]) {
    invalido(validateMuestra({ ...open, mediciones: [medicion(codigo, 0)] }), "mediciones");
    assert.equal(valido(validateMuestra({ ...open, mediciones: [medicion(codigo, " ")] })).mediciones[0].valor, null);
  }
  valido(validateMuestra({ ...open, mediciones: [medicion("O2", 0, "ESTANQUE_35")] }));
  const updates = Array.from({ length: 257 }, (_, i) => medicion("O2", null, `RETIRADO${i}`));
  assert.equal(valido(validateMuestra({ ...muestra, mediciones: updates.slice(0, 256) })).mediciones.length, 256);
  for (const mediciones of [updates, [updates[0], { ...updates[0], valor: "1" }], [medicion("O2", "1", " ")], [medicion("O2", "1", "F\0")]]) {
    invalido(validateMuestra({ ...muestra, mediciones }), "mediciones");
  }
});

test("Decimal(12,4) distingue cero, blanco e invalidez sin coerción ni redondeo", () => {
  for (const [raw, expected] of [
    [0, "0"], ["-0,0000", "0"], [" +0003,4500 ", "3.45"], ["3.4500", "3.45"], ["-.1250", "-0.125"],
    ["99999999.9999", "99999999.9999"], ["-99999999,9999", "-99999999.9999"],
    [0.0001, "0.0001"], [null, null], ["", null], [" \t ", null],
  ]) assert.equal(parseValor(raw), expected, String(raw));
  for (const raw of [
    undefined, false, {}, NaN, Infinity, -Infinity, "NaN", "Infinity", "1e3", "1,000.00", "1.000,00",
    "1 000", "1,", "1.00001", 0.00001, 100000000, "-100000000.0000", "1\0",
  ]) assert.equal(parseValor(raw), undefined, String(raw));
});

const sample = (sistema, hora, mediciones, flujoAbierto = null) => ({ sistema, hora, mediciones, flujoAbierto });
const parametro = (result, sistema, codigo) => result.find((row) => row.sistema === sistema).parametros.find((p) => p.codigo === codigo);

test("O2 incluye puntos retirados y pondera por horario: [6,8] y [10] producen 8.5, no 8", () => {
  const result = calcularDia([
    sample("FRY", "00:00", [medicion("O2", "6", "F1"), medicion("O2", "8", "RETIRADO")]),
    sample("FRY", "04:00", [medicion("O2", "10", "F2"), medicion("TEMP", "0")]),
  ]);
  const o2 = parametro(result, "FRY", "O2");
  assert.deepEqual([o2.valor, o2.formato, o2.cobertura], [8.5, "8.5", { presentes: 2, total: 6 }]);
  assert.deepEqual(o2.horas.map(({ hora, valor, lecturas }) => [hora, valor, lecturas]),
    slots.map((slot, i) => [slot, [7, 10][i] ?? null, [2, 1][i] ?? 0]));
  const zero = parametro(result, "FRY", "TEMP");
  assert.deepEqual([zero.valor, zero.formato, zero.cobertura.presentes, zero.horas[1].lecturas], [0, "0.0", 1, 1]);
  const absent = parametro(result, "FRY", "PH");
  assert.deepEqual([absent.valor, absent.formato, absent.cobertura.presentes], [null, null, 0]);
});

test("O2 conserva puntos canónicos retirados y excluye familias incompatibles del horario y semana", () => {
  const rows = [
    ["HATCHERY", ["GENERAL"], ["F2", "general", "ESTANQUE_1"]],
    ["FRY", ["F999"], ["f2", " F2", "ESTANQUE_1", "A".repeat(21)]],
    ...["ONGROWING", "SMOLT_1", "SMOLT_2"].map((sistema) => [
      sistema, ["ESTANQUE_1", "ESTANQUE_999999"], ["F2", "ESTANQUE_01", "ESTANQUE_0", "ESTANQUE_1000000"],
    ]),
  ];
  const muestras = rows.map(([sistema, presentes, incompatibles]) => sample(sistema, "04:00", [
    ...presentes.map((punto) => medicion("O2", "8", punto)),
    ...incompatibles.map((punto) => medicion("O2", "99", punto)),
  ]));
  const days = semanaCivil(parseFechaCivil(fecha)).fechas.map((date, i) => ({
    fecha: fechaCivil(date), muestras: i === 0 ? muestras : [],
  }));
  const daily = calcularDia(muestras);
  const weekly = calcularSemana(days);
  for (const [sistema, presentes] of rows) {
    const own = parametro(daily, sistema, "O2");
    assert.deepEqual([own.valor, own.horas[1].lecturas], [8, presentes.length], sistema);
    const week = parametro(weekly, sistema, "O2");
    assert.deepEqual([week.valor, week.dias[0].horas[1].lecturas], [8, presentes.length], sistema);
  }
});

test("flujo abierto: Fry dinámico solo en el slot, ignora manuales y conserva O2 propio", () => {
  const ong = sample("ONGROWING", "00:00", [
    medicion("TEMP", "99"), medicion("PH", "99"), medicion("SALINIDAD", "99"), medicion("O2", "7", "ESTANQUE_1"),
  ], true);
  for (const fryTemp of ["10", "14"]) {
    const result = calcularDia([
      ong, sample("FRY", "00:00", [medicion("TEMP", fryTemp), medicion("SALINIDAD", "0"), medicion("O2", "19", "F1")]),
      sample("FRY", "04:00", [medicion("PH", "8")]),
      sample("ONGROWING", "04:00", [medicion("TEMP", "20")]),
    ]);
    for (const [codigo, expected, origen] of [["TEMP", +fryTemp, "FRY"], ["PH", null, "FRY"], ["SALINIDAD", 0, "FRY"], ["O2", 7, "PROPIO"]]) {
      const hour = parametro(result, "ONGROWING", codigo).horas[0];
      assert.deepEqual([hour.valor, hour.origen, hour.lecturas], [expected, origen, expected === null ? 0 : 1]);
    }
    assert.equal(parametro(result, "ONGROWING", "TEMP").valor, (+fryTemp + 20) / 2);
    assert.equal(parametro(result, "ONGROWING", "PH").valor, null);
  }
});

test("half-up de ambos signos al presentar, sin redondeo intermedio; semana parcial y vacía", () => {
  const dates = semanaCivil(parseFechaCivil(fecha)).fechas.map(fechaCivil);
  const first = [
    sample("FRY", "00:00", [medicion("O2", "1.24", "F1"), medicion("O2", "1.25", "F2"), medicion("TEMP", "-1.25")]),
    sample("FRY", "04:00", [medicion("O2", "1.25", "F1")]),
  ];
  const last = [sample("FRY", "20:00", [medicion("O2", "1.2525", "F1")])];
  const daily = parametro(calcularDia(first), "FRY", "O2");
  assert.deepEqual([daily.horas[0].valor, daily.horas[0].formato, daily.horas[1].formato, daily.valor, daily.formato],
    [1.245, "1.2", "1.3", 1.2475, "1.2"]);
  assert.equal(parametro(calcularDia(first), "FRY", "TEMP").formato, "-1.3");
  const days = dates.map((fecha, i) => ({ fecha, muestras: i === 0 ? first : i === 6 ? last : [] }));
  const week = parametro(calcularSemana(days), "FRY", "O2");
  assert.deepEqual([week.valor, week.formato, week.cobertura], [1.25, "1.3", { presentes: 2, total: 7 }]);
  assert.deepEqual(week.dias.map(({ fecha, valor }) => [fecha, valor]),
    dates.map((d, i) => [d, i === 0 ? 1.2475 : i === 6 ? 1.2525 : null]));
  for (const { parametros } of calcularSemana(dates.map((fecha) => ({ fecha, muestras: [] })))) {
    for (const row of parametros) {
      assert.deepEqual([row.valor, row.formato, row.cobertura], [null, null, { presentes: 0, total: 7 }]);
      assert.equal(row.dias.length, 7);
      assert.ok(row.dias.every((d) => d.valor === null && d.horas.length === 6 && d.horas.every((h) => h.lecturas === 0)));
    }
  }
});

for (const [service, validator, input] of [
  ["upsertJornadaMetaAndConfig", "validateJornadaMeta", meta],
  ["saveMuestraParametros", "validateMuestra", muestra],
]) {
  test(`${service}Action: rechazo antes de validar, cargar Prisma, escribir o revalidar`, async () => {
    const denied = new Error("AUTH_REQUIRED");
    const calls = [];
    const forbidden = (step) => () => { calls.push(step); throw new Error(step); };
    const api = moduleLoader({
      "@/lib/auth": { requireAuthorizedUser: async () => { calls.push("auth"); throw denied; } },
      "@/lib/parametros-rutina/validation": { [validator]: forbidden("validación") },
      "@/lib/parametros-rutina/writes": { [service]: forbidden("escritura") },
      get "@/lib/prisma"() { return forbidden("Prisma")(); },
      "next/cache": { revalidatePath: forbidden("revalidación") },
    })("src/app/(app)/parametros/actions.ts");
    const unreadable = new Proxy({}, { get: forbidden("entrada"), getPrototypeOf: forbidden("entrada") });
    await assert.rejects(api[`${service}Action`](unreadable), (error) => error === denied);
    assert.deepEqual(calls, ["auth"]);
  });

  test(`${service}Action: autorización → validación → Prisma → servicio → ambas rutas solo en éxito`, async () => {
    const calls = [];
    const db = {};
    let result = { ok: true, changed: true, updatedAt: "2026-04-05T12:00:00.007Z", dia: { fecha } };
    const validation = load(`${dir}validation.ts`);
    const api = moduleLoader({
      "@/lib/auth": { requireAuthorizedUser: async () => { calls.push("auth"); } },
      "@/lib/parametros-rutina/validation": {
        ...validation, [validator]: (data) => { calls.push("validación"); return validation[validator](data); },
      },
      "@/lib/parametros-rutina/writes": {
        [service]: async (client, parsed) => {
          calls.push("escritura");
          assert.equal(client, db);
          assert.deepEqual(parsed, valido(validation[validator](input)));
          return result;
        },
      },
      get "@/lib/prisma"() { calls.push("Prisma"); return { prisma: db }; },
      "next/cache": { revalidatePath: (path) => calls.push(path) },
    })("src/app/(app)/parametros/actions.ts");
    const action = api[`${service}Action`];
    invalido(await action({ ...input, fecha: "2026-02-29" }), "fecha");
    assert.deepEqual(calls.splice(0), ["auth", "validación"]);
    for (const changed of [true, false]) {
      result = { ...result, changed };
      assert.equal(await action(input), result);
      assert.deepEqual(calls.splice(0), ["auth", "validación", "Prisma", "escritura", "/parametros", "/parametros/ficha-crianza"]);
    }
    result = { ok: false, code: "CONFLICT", field: "expectedUpdatedAt", message: "Recarga" };
    assert.equal(await action(input), result);
    assert.deepEqual(calls, ["auth", "validación", "Prisma", "escritura"]);
  });

  test(`${service}Action: un fallo postconfirmación no aborta la segunda ruta ni invita a guardar de nuevo`, async () => {
    const calls = [];
    const response = { ok: true, changed: true, updatedAt: "2026-04-05T12:00:00.007Z", dia: { fecha } };
    const paths = ["/parametros", "/parametros/ficha-crianza"];
    let failPaths;
    const api = moduleLoader({
      "@/lib/auth": { requireAuthorizedUser: async () => calls.push("auth") },
      "@/lib/prisma": { prisma: {} },
      "@/lib/parametros-rutina/writes": {
        [service]: async () => { calls.push("confirmada"); return response; },
      },
      "next/cache": {
        revalidatePath: (path) => {
          calls.push(path);
          if (failPaths.includes(path)) {
            if (path === paths[0]) throw new Error("detalle interno primera ruta");
            return Promise.reject(new Error("detalle interno segunda ruta"));
          }
        },
      },
    })("src/app/(app)/parametros/actions.ts");
    for (failPaths of [[paths[0]], [paths[1]], paths]) {
      const { advertencia, ...success } = await api[`${service}Action`](input);
      assert.deepEqual(success, response);
      assert.deepEqual(calls.splice(0), ["auth", "confirmada", ...paths]);
      assert.deepEqual(advertencia, {
        code: "REVALIDATION_FAILED", rutas: failPaths,
        message: "La jornada se guardó, pero no se pudieron refrescar todas las vistas.",
      });
      assert.equal(Object.hasOwn(response, "advertencia"), false);
    }
  });
}
