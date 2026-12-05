const assert = require("node:assert/strict");
const { test } = require("node:test");
const { moduleLoader } = require("./load-module.cjs");

const actionPath = "src/app/(app)/reportes/actions.ts";
const load = moduleLoader();
const { validarReporteCabecera, validarReporteDetalle } = load("src/lib/reportes/validation.ts");
const { presentacionEvento } = load("src/lib/reportes/presentation.ts");
const {
  computeVentanaReporteSantiago, resolveDefaultFechaCierreSantiago,
  reporteFechaToPrisma, reporteHoraToPrisma,
} = load("src/lib/reportes/window.ts");
const centro = "96b516de-4cf6-454b-b558-241844258d84";
const revision = "2026-07-15T13:30:00.007Z";
const cabecera = { fechaEmision: "2026-07-15", expectedUpdatedAt: null, patch: { horaFin: "07:30" } };
const detalle = { ...cabecera, pisciculturaId: centro, patch: { novedades: "Novedad" } };

function valido(result) {
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.data;
}

function invalido(result, field, code = "INVALID_INPUT") {
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(result.code, code);
  if (field) assert.equal(result.field, field);
}

test("fecha de cierre cambia a las 07:30 en Santiago, en verano, invierno y fin de año", () => {
  for (const [antes, exacta, hoy, siguiente] of [
    ["2026-01-15T10:29:59.999Z", "2026-01-15T10:30:00.000Z", "2026-01-15", "2026-01-16"],
    ["2026-07-15T11:29:59.999Z", "2026-07-15T11:30:00.000Z", "2026-07-15", "2026-07-16"],
    ["2026-12-31T10:29:59.999Z", "2026-12-31T10:30:00.000Z", "2026-12-31", "2027-01-01"],
  ]) {
    assert.equal(resolveDefaultFechaCierreSantiago(new Date(antes)), hoy);
    assert.equal(resolveDefaultFechaCierreSantiago(new Date(exacta)), siguiente);
  }
});

test("ventana civil cruza medianoche y dura 23/25 horas en cambios de hora; DATE/TIME no desplazan valores", () => {
  for (const [fechaEmision, fechaInicioStr, inicio, fin, horas] of [
    ["2026-09-06", "2026-09-05", "2026-09-05T11:30:00.000Z", "2026-09-06T10:30:00.000Z", 23],
    ["2026-04-05", "2026-04-04", "2026-04-04T10:30:00.000Z", "2026-04-05T11:30:00.000Z", 25],
  ]) {
    const ventana = computeVentanaReporteSantiago({ fechaEmision, horaInicio: "07:30", horaFin: "07:30" });
    assert.equal(ventana.fechaInicioStr, fechaInicioStr);
    assert.equal(ventana.periodoInicio.toISOString(), inicio);
    assert.equal(ventana.periodoFin.toISOString(), fin);
    assert.equal((ventana.periodoFin - ventana.periodoInicio) / 3_600_000, horas);
  }
  assert.equal(reporteFechaToPrisma("2024-02-29").toISOString(), "2024-02-29T00:00:00.000Z");
  assert.equal(reporteHoraToPrisma("23:59").toISOString(), "1970-01-01T23:59:00.000Z");
});

test("presentación de eventos: precedencia de título, área histórica y tonos semánticos", () => {
  const base = { duracionMinutosAlCorte: 65, fin: null, area: null, observacion: null, valor: null, parametro: null };
  for (const [tipo, bordes] of [["Falla", "#b91c1c"], ["Alarma", "#b45309"], ["Incidencia", "#146f75"], [null, "#647384"]]) {
    const visual = presentacionEvento({ ...base, tipo });
    assert.deepEqual([visual.titulo, visual.tipo, visual.estado, visual.corte, visual.tono.borde, visual.area, visual.valor],
      [tipo ?? "Evento operacional", tipo ?? "Sin tipo", "En curso", "Al corte: 1h 5m", bordes, null, null]);
  }
  const conMotivo = {
    ...base, tipo: "Alarma", fin: "2026-07-15T09:30:00Z", motivo: { nombre: "Motivo" },
    area: { nombre: "Canal", activa: false }, valor: "5.2", parametro: { unidad: "mg/L" },
  };
  assert.equal(presentacionEvento(conMotivo).titulo, "Motivo");
  const visual = presentacionEvento({ ...conMotivo, submotivo: { nombre: "Submotivo" } });
  assert.deepEqual([visual.titulo, visual.area, visual.estado, visual.valor], ["Submotivo", "Canal (inactivo)", "Finalizado", "5.2 mg/L"]);
});

test("validación de cabecera: fechas, revisión canónica, horas no ambiguas y responsables posicionales", () => {
  const responsables = [" Camilo Moraga ", "", " Nicolás Carvajal Guzmán "];
  assert.deepEqual(valido(validarReporteCabecera({ ...cabecera, expectedUpdatedAt: revision, patch: { responsables } })), {
    fechaEmision: cabecera.fechaEmision, expectedUpdatedAt: revision,
    patch: { responsables: ["Camilo Moraga", "", "Nicolás Carvajal Guzmán"] },
  });
  for (const fechaEmision of ["0001-01-01", "2026-02-29", "2026-7-15", "2026-07-15\n"]) {
    invalido(validarReporteCabecera({ ...cabecera, fechaEmision }), "fechaEmision");
  }
  for (const expectedUpdatedAt of [undefined, "", "2026-07-15T13:30:00Z", "2026-07-15T13:30:00.007+00:00", "2026-02-30T00:00:00.007Z"]) {
    invalido(validarReporteCabecera({ ...cabecera, expectedUpdatedAt }), "expectedUpdatedAt");
  }
  for (const horaFin of ["7:30", "24:00", "07:60", "07:30:00", "07:30-04:00", "07:30\n"]) {
    invalido(validarReporteCabecera({ ...cabecera, patch: { horaFin } }), "horaFin");
  }
  for (const [fechaEmision, patch, field] of [
    ["2026-04-05", { horaInicio: "23:30" }, "horaInicio"],
    ["2026-09-06", { horaFin: "00:30" }, "horaFin"],
  ]) {
    invalido(validarReporteCabecera({ ...cabecera, fechaEmision, patch }), field, "INVALID_WINDOW");
  }
  for (const responsables of [["Camilo Moraga", ""], ["", "", "", ""], ["", null, ""], ["", "No está en nómina", ""]]) {
    invalido(validarReporteCabecera({ ...cabecera, patch: { responsables } }), "responsables");
  }
  for (const patch of [{}, { horaFin: undefined }, { horaFin: "07:30", actorEmail: "forjado@example.test" }]) {
    invalido(validarReporteCabecera({ ...cabecera, patch }), "patch");
  }
});

test("validación de detalle: UUID canónico, omisión distinta de limpieza y texto plano con límites", () => {
  const novedades = "**Alarma**\n- Revisar";
  assert.deepEqual(valido(validarReporteDetalle({
    ...detalle, pisciculturaId: centro.toUpperCase(), patch: { cabana: " ", tarde: null, novedades: ` ${novedades} ` },
  })), { ...detalle, patch: { cabana: null, tarde: null, novedades } });
  invalido(validarReporteDetalle({ ...detalle, pisciculturaId: "no-uuid" }), "pisciculturaId");
  invalido(validarReporteDetalle({ ...detalle, actorEmail: "forjado@example.test" }));
  invalido(validarReporteDetalle({ ...detalle, patch: {} }), "patch");
  for (const [field, max] of [["cabana", 120], ["tarde", 120], ["noche", 120], ["novedades", 4000]]) {
    assert.equal(valido(validarReporteDetalle({ ...detalle, patch: { [field]: "x".repeat(max) } })).patch[field].length, max);
    for (const bad of ["x".repeat(max + 1), "A\0B", "A\tB", "\ud800"]) {
      invalido(validarReporteDetalle({ ...detalle, patch: { [field]: bad } }), field);
    }
  }
  invalido(validarReporteDetalle({ ...detalle, patch: { tarde: "A\nB" } }), "tarde");
});

for (const [name, method, input, payload] of [
  ["guardarReporteCabeceraAction", "upsertReporteCabecera",
    { ...cabecera, patch: { responsables: [" Camilo Moraga ", "", ""] } },
    { ...cabecera, patch: { responsables: ["Camilo Moraga", "", ""] } }],
  ["guardarReportePisciculturaAction", "upsertReportePiscicultura",
    { ...detalle, pisciculturaId: centro.toUpperCase(), patch: { novedades: " Novedad " } }, detalle],
]) {
  test(`${name}: deniega antes de tocar entrada, Prisma o caché`, async () => {
    const denied = new Error("AUTH_REQUIRED");
    const forbidden = () => assert.fail("Se inspeccionó la entrada o se llamó un servicio antes de autorizar");
    const inputTrap = new Proxy({}, { get: forbidden, ownKeys: forbidden, getPrototypeOf: forbidden });
    const api = moduleLoader({
      "@/lib/auth": { requireAuthorizedUser: async () => { throw denied; } },
      "@/lib/prisma": new Proxy({}, { get: forbidden }),
      "@/lib/reportes/writes": { [method]: forbidden },
      "next/cache": { revalidatePath: forbidden },
    })(actionPath);
    await assert.rejects(api[name](inputTrap), (error) => error === denied);
  });

  test(`${name}: actor de sesión, revalidación solo por cambio y advertencia sin reintento`, async () => {
    const actor = { id: "session-id", email: "operadora@example.test" };
    const db = {};
    const calls = [];
    const success = {
      ok: true, changed: true, updatedAt: revision,
      [method === "upsertReporteCabecera" ? "cabecera" : "detalle"]: { id: centro },
    };
    let response = success;
    let failCache = false;
    const api = moduleLoader({
      "@/lib/auth": { requireAuthorizedUser: async () => { calls.push(["auth"]); return actor; } },
      "@/lib/prisma": { prisma: db },
      "@/lib/reportes/writes": {
        [method]: async (...args) => { calls.push(["write", ...args]); return response; },
      },
      "next/cache": {
        revalidatePath: async (...args) => {
          calls.push(["cache", ...args]);
          if (failCache) throw new Error("detalle interno de caché");
        },
      },
    })(actionPath);
    const invoke = api[name];
    invalido(await invoke({ ...input, actorEmail: "forjado@example.test" }));
    assert.deepEqual(calls.splice(0), [["auth"]]);

    assert.deepEqual(await invoke(input), success);
    const written = [["auth"], ["write", db, payload, actor]];
    const revalidated = [...written, ["cache", "/reportes"]];
    assert.deepEqual(calls.splice(0), revalidated);

    for (const noChange of [
      { ...success, changed: false },
      { ok: false, code: "CONFLICT", field: "expectedUpdatedAt", message: "Recarga." },
    ]) {
      response = noChange;
      assert.deepEqual(await invoke(input), noChange);
      assert.deepEqual(calls.splice(0), written);
    }

    response = success;
    failCache = true;
    const { advertencia, ...saved } = await invoke(input);
    assert.deepEqual(saved, success);
    assert.deepEqual(advertencia, {
      code: "REVALIDATION_FAILED", rutas: ["/reportes"],
      message: "El reporte se guardó, pero no se pudo refrescar la vista.",
    });
    assert.deepEqual(calls, revalidated);
  });
}
