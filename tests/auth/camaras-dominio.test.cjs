const assert = require("node:assert/strict");
const { test } = require("node:test");
const { moduleLoader } = require("./load-module.cjs");

const load = moduleLoader();
const validationPath = "@/lib/camaras/validation";
const v = load("src/lib/camaras/validation.ts");
const stats = load("src/lib/camaras/stats.ts");
const centro = "96b516de-4cf6-454b-b558-241844258d84";
const camara = "676d07fe-1377-4248-917b-a8875e0cc0b5";
const catalogo = "src/app/(app)/configuracion/camaras-actions.ts";
const monitor = "src/app/(app)/camaras/actions.ts";
const rutasCatalogo = ["/configuracion", "/camaras"];
const rutasNotas = ["/camaras", "/configuracion"];
const casos = [
  [catalogo, "crearCamaraAction", "createCamara", "pisciculturaId", centro, { nombre: " Cámara  Norte " },
    { nombre: "Cámara Norte", orden: 0 }, rutasCatalogo],
  [catalogo, "editarCamaraAction", "updateCamara", "camaraId", camara, { nombre: " Sur ", orden: 2, nota: " " },
    { nombre: "Sur", orden: 2, nota: null }, rutasCatalogo],
  [catalogo, "cambiarEstadoActivoCamaraAction", "toggleCamaraActiva", "camaraId", camara, { activa: false },
    { activa: false }, rutasCatalogo],
  [monitor, "cambiarEstadoCamaraAction", "cambiarEstadoCamara", "camaraId", camara,
    { estado: "FALLA", observacion: " Revisar " }, { estado: "FALLA", observacion: "Revisar" }, ["/camaras", "/configuracion"]],
  [monitor, "actualizarNotaCamaraAction", "actualizarNotaCamara", "camaraId", camara,
    { nota: " Revisar " }, { nota: "Revisar" }, rutasNotas],
  [monitor, "actualizarNotaCentroCamarasAction", "actualizarNotaCentroCamaras", "pisciculturaId", centro,
    { notaCamaras: "" }, { notaCamaras: null }, rutasNotas],
];

function invalido(result, field) {
  assert.deepEqual(result, {
    ok: false, code: "INVALID_INPUT", message: "Revisa los datos ingresados.", ...(field ? { field } : {}),
  });
}

test("catálogo: UUID, normalización de nombre y bordes de longitud y orden", () => {
  const input = { pisciculturaId: centro.toUpperCase(), nombre: "  CáMaRa \t  Ñorte\n", nota: " " };
  assert.deepEqual(v.crearCamaraSchema.parse(input), { pisciculturaId: centro, nombre: "CáMaRa Ñorte", orden: 0, nota: null });
  assert.equal(v.claveNombreCamara(input.nombre), "camara norte");
  assert.equal(v.claveNombreCamara("Ca\u0301mara  norte"), "camara norte");
  assert.equal(v.crearCamaraSchema.parse({ ...input, nombre: " A " }).nombre, "A");
  const maxNombre = "x".repeat(120);
  assert.equal(v.crearCamaraSchema.parse({ ...input, nombre: ` ${maxNombre} ` }).nombre, maxNombre);
  for (const nombre of [" \n ", `${maxNombre}x`, 12]) {
    invalido(v.validarEntradaCamara(v.crearCamaraSchema, { ...input, nombre }), "nombre");
  }
  for (const orden of [0, 2_147_483_647]) {
    assert.equal(v.crearCamaraSchema.parse({ ...input, orden }).orden, orden);
  }
  for (const orden of [-1, 0.5, "1", null, Infinity, NaN, 2_147_483_648, Number.MAX_SAFE_INTEGER + 1]) {
    invalido(v.validarEntradaCamara(v.crearCamaraSchema, { ...input, orden }), "orden");
  }
  invalido(v.validarEntradaCamara(v.crearCamaraSchema, { ...input, pisciculturaId: "no-uuid" }), "pisciculturaId");
  invalido(v.validarEntradaCamara(v.editarCamaraSchema, { camaraId: camara, ...input }));
  invalido(v.validarEntradaCamara(v.cambiarEstadoActivoCamaraSchema, { camaraId: camara, activa: "false" }), "activa");
});

test("notas y observación: límite tras trim, omitir distinto de limpiar; estados y filtros cerrados", () => {
  for (const [schema, base, field] of [
    [v.crearCamaraSchema, { pisciculturaId: centro, nombre: "Norte" }, "nota"],
    [v.editarCamaraSchema, { camaraId: camara, nombre: "Norte" }, "nota"],
    [v.actualizarNotaCamaraSchema, { camaraId: camara }, "nota"],
    [v.actualizarNotaCentroCamarasSchema, { pisciculturaId: centro }, "notaCamaras"],
    [v.cambiarEstadoCamaraSchema, { camaraId: camara, estado: "FALLA" }, "observacion"],
  ]) {
    assert.equal(schema.parse(base)[field], undefined);
    for (const clear of [null, "", " \t "]) assert.equal(schema.parse({ ...base, [field]: clear })[field], null);
    const max = "x".repeat(500);
    assert.equal(schema.parse({ ...base, [field]: ` ${max}\n` })[field], max);
    for (const bad of [`${max}x`, 1]) invalido(v.validarEntradaCamara(schema, { ...base, [field]: bad }), field);
  }
  for (const estado of ["OK", "INTERMITENTE", "FALLA"]) {
    assert.equal(v.cambiarEstadoCamaraSchema.parse({ camaraId: camara, estado }).estado, estado);
  }
  for (const estado of [" falla ", "INACTIVA", null, undefined]) {
    invalido(v.validarEntradaCamara(v.cambiarEstadoCamaraSchema, { camaraId: camara, estado }), "estado");
  }
  assert.deepEqual(v.filtrosCamarasSchema.parse({}), { estado: "todas" });
  for (const estado of ["activas", "inactivas", "todas"]) {
    assert.deepEqual(v.filtrosCamarasSchema.parse({ estado, pisciculturaId: centro.toUpperCase() }), { estado, pisciculturaId: centro });
  }
  invalido(v.validarEntradaCamara(v.filtrosCamarasSchema, { estado: "OK" }), "estado");
});

test("estadísticas vacías, todas OK, mezcla redondeada y global ponderado", () => {
  const resumen = (...estados) => stats.resumirCamaras(estados.map((estado) => ({ estado })));
  const vacio = { totalActivas: 0, ok: 0, intermitentes: 0, fallas: 0, afectadas: 0, porcentajeAfectacion: 0 };
  const ok = { ...vacio, totalActivas: 2, ok: 2 };
  const mezcla = { totalActivas: 3, ok: 1, intermitentes: 1, fallas: 1, afectadas: 2, porcentajeAfectacion: 67 };
  assert.deepEqual(resumen(), vacio);
  assert.deepEqual(resumen("OK", "OK"), ok);
  assert.deepEqual(resumen("OK", "INTERMITENTE", "FALLA"), mezcla);
  assert.deepEqual(stats.resumirCamarasGlobal([]), vacio);
  assert.deepEqual(stats.resumirCamarasGlobal([ok, mezcla, vacio]), {
    totalActivas: 5, ok: 3, intermitentes: 1, fallas: 1, afectadas: 2, porcentajeAfectacion: 40,
  });
});

test("duración trunca minutos, no es negativa y presenta el borde de un día", () => {
  const ahora = new Date("2026-10-26T16:30:00Z");
  assert.equal(stats.duracionCamaraMinutos("2026-10-26T16:30:01Z", ahora), 0);
  assert.equal(stats.duracionCamaraMinutos("2026-10-26T16:29:00.001Z", ahora), 0);
  assert.equal(stats.duracionCamaraMinutos(new Date("2026-10-26T15:24:01Z"), ahora), 65);
  for (const [minutos, texto] of [[0, "0h 0m"], [65, "1h 5m"], [1439, "23h 59m"], [1440, "1d 0h 0m"], [2945, "2d 1h 5m"]]) {
    assert.equal(stats.formatearDuracionCamara(minutos), texto);
  }
});

for (const [path, action, writer, idField, id, fields, normalized, rutas] of casos) {
  test(`${action}: sin sesión, autoriza antes de validar, cargar Prisma o revalidar`, async () => {
    const denegada = new Error("redirect:/login?reason=session");
    const calls = [];
    const detectar = (key) => () => { calls.push(key); throw new Error(`Acceso inesperado: ${key}`); };
    const input = new Proxy({}, { get: detectar("entrada"), ownKeys: detectar("claves"), getPrototypeOf: detectar("tipo") });
    const api = moduleLoader({
      "@/lib/auth": { requireAuthorizedUser: async () => { calls.push("auth"); throw denegada; } },
      [validationPath]: { ...v, validarEntradaCamara: detectar("validación") },
      "@/lib/prisma": { get prisma() { return detectar("prisma")(); } },
      "@/lib/camaras/writes": { [writer]: detectar("escritura") },
      "next/cache": { revalidatePath: detectar("caché") },
    })(path);
    await assert.rejects(() => api[action](input), (error) => error === denegada);
    assert.deepEqual(calls, ["auth"]);
  });

  test(`${action}: errores controlados, cambio con revalidación y advertencia sin repetir la escritura`, async () => {
    const actor = { id: "sesion", email: "qa@example.test" };
    const db = {};
    const calls = [];
    const exito = { ok: true, changed: true, id: writer === "createCamara" ? camara : id };
    let result = exito;
    let writeError = false;
    let failRoute;
    const api = moduleLoader({
      "@/lib/auth": { requireAuthorizedUser: async () => { calls.push(["auth"]); return actor; } },
      "@/lib/prisma": { get prisma() { calls.push(["prisma"]); return db; } },
      "@/lib/camaras/writes": { [writer]: async (...args) => {
        calls.push(["write", ...args]);
        if (writeError) throw new Error("detalle interno");
        return result;
      } },
      "next/cache": { revalidatePath: async (ruta) => {
        calls.push(["cache", ruta]);
        if (ruta === failRoute) throw new Error("detalle interno de caché");
      } },
    })(path);
    const invoke = api[action];
    const input = { [idField]: id.toUpperCase(), ...fields };
    invalido(await invoke({ ...input, [idField]: "inválido" }), idField);
    invalido(await invoke({ ...input, actorEmail: "forjado@example.test" }));
    assert.deepEqual(calls.splice(0), [["auth"], ["auth"]]);

    const written = [["auth"], ["prisma"], ["write", db, { [idField]: id, ...normalized }, actor]];
    const refreshed = [...written, ...rutas.map((ruta) => ["cache", ruta])];
    assert.deepEqual(await invoke(input), exito);
    assert.deepEqual(calls.splice(0), refreshed);
    for (const unchanged of [
      { ...exito, changed: false },
      { ok: false, code: "CONFLICT", message: "Recarga la vista." },
    ]) {
      result = unchanged;
      assert.deepEqual(await invoke(input), unchanged);
      assert.deepEqual(calls.splice(0), written);
    }
    writeError = true;
    assert.deepEqual(await invoke(input), { ok: false, code: "UNAVAILABLE", message: "No se pudo guardar el cambio. Inténtalo nuevamente." });
    assert.deepEqual(calls.splice(0), written);

    writeError = false;
    result = exito;
    failRoute = rutas[0];
    assert.deepEqual(await invoke(input), { ...exito, advertencia: { code: "REVALIDATION_FAILED", rutas: [failRoute] } });
    assert.deepEqual(calls, refreshed);
  });
}
