const assert = require("node:assert/strict");
const { test } = require("node:test");
const { moduleLoader } = require("./load-module.cjs");

const actionPath = "src/app/(app)/bitacora/actions.ts";
const load = moduleLoader();
const {
  esFechaCivil, getHoySantiago, fechaCivilToPrisma, fechaCivilFromPrisma, shiftFechaCivil, formatFechaCivil,
} = load("src/lib/bitacora/dates.ts");
const { validarSaveBitacoraInput } = load("src/lib/bitacora/validation.ts");

const pisciculturaId = "bd943d9e-2546-4887-9df7-78bd8bf91399";
const fecha = "2026-07-15";
const revision = "2026-07-15T13:15:00.123Z";
const input = { pisciculturaId, fecha, expectedUpdatedAt: null, patch: { tarde: " Turno " } };

function valido(result) {
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.data;
}

function invalido(result, field) {
  assert.equal(result.ok, false);
  assert.equal(result.code, "INVALID_INPUT");
  if (field) assert.equal(result.field, field);
}

test("Bitácora: el día cambia a medianoche de Santiago en invierno, verano y transiciones de hora", () => {
  for (const [instant, expected] of [
    ["2026-07-15T03:59:59.999Z", "2026-07-14"], ["2026-07-15T04:00:00.000Z", fecha],
    ["2026-01-15T02:59:59.999Z", "2026-01-14"], ["2026-01-15T03:00:00.000Z", "2026-01-15"],
    // En abril se repite la última hora del sábado; en septiembre se salta la primera del domingo.
    ["2026-04-05T02:59:59.999Z", "2026-04-04"], ["2026-04-05T03:00:00.000Z", "2026-04-04"],
    ["2026-04-05T04:00:00.000Z", "2026-04-05"],
    ["2026-09-06T03:59:59.999Z", "2026-09-05"], ["2026-09-06T04:00:00.000Z", "2026-09-06"],
  ]) {
    assert.equal(getHoySantiago(new Date(instant)), expected, instant);
  }
});

test("Bitácora: DATE usa medianoche UTC sin corrimiento; calendario gregoriano, desplazamiento y formato", () => {
  for (const dia of ["0001-01-01", "2000-02-29", fecha, "2026-09-06", "9999-12-31"]) {
    assert.equal(esFechaCivil(dia), true);
    assert.equal(fechaCivilToPrisma(dia).toISOString(), `${dia}T00:00:00.000Z`);
    assert.equal(fechaCivilFromPrisma(fechaCivilToPrisma(dia)), dia);
  }
  for (const dia of [null, "0000-01-01", "1900-02-29", "2026-02-29", "2026-04-31", "2026-7-15", `${fecha}\n`]) {
    assert.equal(esFechaCivil(dia), false, String(dia));
    assert.throws(() => fechaCivilToPrisma(dia), RangeError);
    assert.throws(() => formatFechaCivil(dia), RangeError);
    assert.equal(shiftFechaCivil(dia, 1), null);
  }
  for (const delta of [0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(shiftFechaCivil(fecha, delta), null);
  }
  assert.throws(() => fechaCivilFromPrisma(new Date(NaN)), RangeError);
  assert.equal(shiftFechaCivil("0001-01-01", -1), null);
  assert.equal(shiftFechaCivil("9999-12-31", 1), null);
  assert.equal(shiftFechaCivil("2026-09-05", 1), "2026-09-06");
  assert.equal(shiftFechaCivil("2000-03-01", -1), "2000-02-29");
  assert.equal(shiftFechaCivil("2026-12-31", 1), "2027-01-01");
  assert.equal(formatFechaCivil(fecha), "15/07/2026");
});

test("Bitácora: parche estricto, omisión distinta de limpieza y CRLF normalizado", () => {
  for (const patch of [{}, { tarde: undefined }, { contenido: "QA", extra: "no" }]) {
    invalido(validarSaveBitacoraInput({ ...input, patch }), "patch");
  }
  const salida = valido(validarSaveBitacoraInput({
    ...input, pisciculturaId: pisciculturaId.toUpperCase(),
    patch: { tarde: "  Turno\r\nRelevo\r\n ", noche: " \r\n ", cabana: null },
  }));
  assert.deepEqual(salida, { ...input, patch: { tarde: "Turno\nRelevo", noche: null, cabana: null } });
  assert.equal(Object.hasOwn(salida.patch, "contenido"), false);
  for (const contenido of [" \tBorde ", "A\rB", "A\0B", "\ud800"]) {
    invalido(validarSaveBitacoraInput({ ...input, patch: { contenido } }), "contenido");
  }
});

test("Bitácora: límites 500/10000 tras normalizar y revisión ISO canónica o null", () => {
  for (const [field, limit] of [["cabana", 500], ["tarde", 500], ["noche", 500], ["contenido", 10_000]]) {
    const texto = `A\n${"x".repeat(limit - 2)}`;
    assert.equal(valido(validarSaveBitacoraInput({
      ...input, patch: { [field]: ` ${texto.replace("\n", "\r\n")} ` },
    })).patch[field], texto);
    invalido(validarSaveBitacoraInput({ ...input, patch: { [field]: `${texto}x` } }), field);
  }
  for (const expectedUpdatedAt of [null, revision]) {
    assert.equal(valido(validarSaveBitacoraInput({ ...input, expectedUpdatedAt })).expectedUpdatedAt, expectedUpdatedAt);
  }
  for (const expectedUpdatedAt of [
    undefined, "", 0, "2026-07-15T13:15:00Z", "2026-07-15T13:15:00.123+00:00",
    "2026-07-15T24:00:00.000Z", "2026-02-30T13:15:00.123Z", `${revision}\n`,
  ]) invalido(validarSaveBitacoraInput({ ...input, expectedUpdatedAt }), "expectedUpdatedAt");
  invalido(validarSaveBitacoraInput({ ...input, fecha: "2026-02-30" }), "fecha");
  invalido(validarSaveBitacoraInput({ ...input, pisciculturaId: "no-uuid" }), "pisciculturaId");
});

test("Bitácora: deniega antes de leer el input, validar, cargar Prisma o tocar caché", async () => {
  const denied = new Error("AUTH_REQUIRED");
  const forbidden = () => assert.fail("La acción accedió a una dependencia protegida sin autorización");
  const inputTrap = new Proxy({}, {
    get: forbidden, ownKeys: forbidden, getPrototypeOf: forbidden, has: forbidden, getOwnPropertyDescriptor: forbidden,
  });
  const { guardarBitacoraCentroAction } = moduleLoader({
    "@/lib/auth": { requireAuthorizedUser: async () => { throw denied; } },
    "@/lib/bitacora/validation": { validarSaveBitacoraInput: forbidden },
    get ["@/lib/prisma"]() { return forbidden(); },
    get ["@/lib/bitacora/writes"]() { return forbidden(); },
    "next/cache": { revalidatePath: forbidden },
  })(actionPath);
  await assert.rejects(guardarBitacoraCentroAction(inputTrap), (error) => error === denied);
});

test("Bitácora: con sesión, entrada inválida no carga Prisma ni escribe", async () => {
  const calls = [];
  const inesperado = (name) => {
    calls.push(name);
    assert.fail(`Llamada inesperada: ${name}`);
  };
  const { guardarBitacoraCentroAction } = moduleLoader({
    "@/lib/auth": { requireAuthorizedUser: async () => { calls.push("auth"); return { email: "actor@example.test" }; } },
    get ["@/lib/prisma"]() { return inesperado("Prisma"); },
    get ["@/lib/bitacora/writes"]() { return inesperado("escritura"); },
    "next/cache": { revalidatePath: () => inesperado("caché") },
  })(actionPath);
  invalido(await guardarBitacoraCentroAction({ ...input, patch: {} }), "patch");
  invalido(await guardarBitacoraCentroAction({ ...input, actorEmail: "forjado@example.test" }));
  assert.deepEqual(calls, ["auth", "auth"]);
});

test("Bitácora: actor de sesión, CONFLICT/no-op sin caché, y REVALIDATION_FAILED sin repetir escritura", async () => {
  const actorEmail = "actor@example.test";
  const calls = [];
  const prisma = {};
  const registro = {
    pisciculturaId, codigo: "PCC", nombre: "PCC", activa: true, id: "registro",
    cabana: null, tarde: "Turno", noche: null, contenido: null, updatedAt: revision, existeEnBd: true,
  };
  const success = { ok: true, changed: true, updatedAt: revision, registro };
  let response = success;
  let failCache = false;
  const { guardarBitacoraCentroAction } = moduleLoader({
    "@/lib/auth": { requireAuthorizedUser: async () => { calls.push(["auth"]); return { email: actorEmail }; } },
    "@/lib/prisma": { prisma },
    "@/lib/bitacora/writes": {
      upsertBitacoraCentro: async (...args) => { calls.push(["write", ...args]); return response; },
    },
    "next/cache": {
      revalidatePath: (path) => {
        calls.push(["cache", path]);
        if (failCache) throw new Error("detalle interno que no se debe exponer");
      },
    },
  })(actionPath);
  const write = [["auth"], ["write", prisma, { ...input, patch: { tarde: "Turno" } }, actorEmail]];
  const revalidated = [...write, ["cache", "/bitacora"]];
  assert.deepEqual(await guardarBitacoraCentroAction(input), success);
  assert.deepEqual(calls.splice(0), revalidated);
  for (const result of [
    { ...success, changed: false }, { ok: false, code: "CONFLICT", field: "expectedUpdatedAt", message: "Recarga." },
  ]) {
    response = result;
    assert.deepEqual(await guardarBitacoraCentroAction(input), result);
    assert.deepEqual(calls.splice(0), write);
  }
  response = success;
  failCache = true;
  assert.deepEqual(await guardarBitacoraCentroAction(input), {
    ...success, advertencia: {
      code: "REVALIDATION_FAILED", rutas: ["/bitacora"],
      message: "La bitácora se guardó, pero no se pudo refrescar la vista.",
    },
  });
  assert.deepEqual(calls, revalidated);
});
