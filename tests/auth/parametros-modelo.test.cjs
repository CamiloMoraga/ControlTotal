const { test } = require("node:test");
const assert = require("node:assert/strict");
const { moduleLoader } = require("./load-module.cjs");

const load = moduleLoader();
const { parseParametrosSearch, desplazarFecha, registroHref, fichaHref } = load("src/components/parametros/ruta.ts");
const {
  columnasJornada, columnasTabla, coberturaOxigeno, cambiosFila, previsualizarDia,
  avanceSistema, motivosSoloLectura, aceptarLectura,
} = load("src/components/parametros/modelo.ts");
const { configuracionPredeterminada } = load("src/lib/parametros-rutina/constants.ts");
const {
  borradorSistema, configuracionVisible, confirmarPlan, editarTrabajo, planificarAutosave,
} = load("src/components/parametros/autosave.ts");
const { crearColaJornadas } = load("src/components/parametros/cola-jornada.ts");

const hoy = "2026-09-06";
const lectura = (codigo, valor, punto = "GENERAL") => ({ codigo, punto, valor });
const muestra = (sistema, hora, mediciones, flujoAbierto = null) => ({ sistema, hora, mediciones, flujoAbierto });
const dia = (...muestras) => ({
  fecha: hoy, updatedAt: null, responsable: null, muestras, centro: { activa: true },
  configuracion: configuracionPredeterminada(),
  catalogo: ["TEMP", "PH", "O2", "SALINIDAD"].map((codigo) => ({ codigo, activo: true })),
});

test("URL: distingue omisión de fecha/sistema inválidos o repetidos y conserva valores canónicos", () => {
  assert.deepEqual(parseParametrosSearch({}, hoy), {
    hoy, fecha: hoy, sistema: "HATCHERY", fechaInvalida: false, sistemaInvalido: false,
  });
  for (const raw of [
    { fecha: "", sistema: "" },
    { fecha: "2027-02-29", sistema: "fry" },
    { fecha: ["2028-02-29", "2028-02-29"], sistema: ["FRY"] },
  ]) {
    assert.deepEqual(parseParametrosSearch(raw, hoy), {
      hoy, fecha: hoy, sistema: "HATCHERY", fechaInvalida: true, sistemaInvalido: true,
    });
  }
  for (const [path, href] of [["/parametros", registroHref], ["/parametros/ficha-crianza", fichaHref]]) {
    const url = new URL(href("2028-02-29", "SMOLT_1"), "https://example.invalid");
    assert.equal(url.pathname, path);
    assert.deepEqual(parseParametrosSearch(Object.fromEntries(url.searchParams), hoy), {
      hoy, fecha: "2028-02-29", sistema: "SMOLT_1", fechaInvalida: false, sistemaInvalido: false,
    });
  }
});

test("fecha anterior/siguiente opera en calendario civil, con bisiesto, cambio horario y límites", () => {
  for (const [fecha, delta, esperado] of [
    ["0001-01-01", -1, null], ["0001-01-01", 1, "0001-01-02"], ["9999-12-31", 1, null],
    ["2028-03-01", -1, "2028-02-29"], ["2026-09-05", 1, hoy], ["2026-09-07", -1, hoy],
    ["2026-02-30", 1, null],
  ]) assert.equal(desplazarFecha(fecha, delta), esperado);
});

test("plan de configuración agrega y ordena estanques, consolida Fry y no consume textos inválidos", () => {
  const base = dia();
  const antes = structuredClone(base);
  const selecciona = (punto) => ({ tipo: "estanque", sistema: "SMOLT_2", punto, valor: true });
  const etiqueta = (sensor, valor) => ({ tipo: "fry", sensor, valor });
  const invalida = etiqueta("F1", "a".repeat(21));
  const nombre = etiqueta("F2", "  Norte ");
  const jornada = [selecciona("20"), selecciona("9"), etiqueta("F2", "anterior"), invalida, nombre]
    .reduce((estado, edicion) => editarTrabajo(estado, edicion, 0), { dia: base, trabajos: [] });
  const plan = planificarAutosave(jornada, jornada.trabajos[0]);
  const esperada = { ...base.configuracion, smolt2Estanques: ["9", "20"],
    fryEstanques: { ...base.configuracion.fryEstanques, F2: "Norte" } };
  assert.deepEqual(plan.escritura, { fecha: hoy, expectedUpdatedAt: null, configuracion: esperada });
  assert.deepEqual(plan.consumidas, [selecciona("20"), selecciona("9"), nombre]);
  assert.deepEqual(plan.botones, [selecciona("20"), selecciona("9")]);
  const nombrePosterior = etiqueta("F2", "Sur");
  const guardada = { ...base, updatedAt: revision(1), configuracion: esperada };
  const confirmada = confirmarPlan(editarTrabajo(jornada, nombrePosterior, 0), plan, guardada);
  assert.equal(confirmada.dia, guardada);
  assert.deepEqual(confirmada.trabajos[0].ediciones, [invalida, nombrePosterior]);
  assert.equal(planificarAutosave(confirmada, confirmada.trabajos[0]).escritura.expectedUpdatedAt, revision(1));
  assert.deepEqual(base, antes);
});

test("columnasTabla devuelve solo las columnas editables en su orden exacto", () => {
  for (const [sistema, esperadas] of [
    ["HATCHERY", ["TEMP:GENERAL", "PH:GENERAL", "O2:GENERAL"]],
    ["FRY", ["TEMP:GENERAL", "PH:GENERAL", "SALINIDAD:GENERAL", "O2:F1", "O2:F2", "O2:F3", "O2:F4", "O2:F5"]],
    ...["ONGROWING", "SMOLT_1", "SMOLT_2"].map((sistema) => [sistema, ["TEMP:GENERAL", "PH:GENERAL", "SALINIDAD:GENERAL"]]),
  ]) {
    const columnas = columnasTabla(sistema);
    assert.deepEqual(columnas.map(({ codigo, punto }) => `${codigo}:${punto}`), esperadas, sistema);
    assert.ok(columnas.every(({ retirada }) => !retirada));
  }
});

test("cambios de fila distinguen vacío explícito, cero, omisión, inválidos y claves fuera de grilla", () => {
  const previa = muestra("HATCHERY", "00:00", [lectura("TEMP", "5"), lectura("O2", "8")]);
  const columnas = columnasJornada(dia(previa), "HATCHERY");
  assert.deepEqual(cambiosFila("HATCHERY", columnas, previa), { mediciones: [], invalidas: [], fueraDeGrilla: [] });
  assert.deepEqual(cambiosFila("HATCHERY", columnas, previa, { valores: {
    "TEMP:GENERAL": "  ", "PH:GENERAL": "0,0000", "O2:GENERAL": "1e2", "O2:F9": "9",
  } }), {
    mediciones: [lectura("TEMP", null), lectura("PH", "0")],
    invalidas: ["O2:F9", "O2:GENERAL"], fueraDeGrilla: ["O2:F9"],
  });
});

test("puntos retirados se ven una sola vez y solo pueden limpiarse, no editarse", () => {
  const previa = muestra("ONGROWING", "00:00", [lectura("O2", "9", "ESTANQUE_10"), lectura("O2", "5", "ESTANQUE_7")]);
  const estado = dia(
    previa,
    muestra("ONGROWING", "04:00", [lectura("O2", "8", "ESTANQUE_10")]),
    muestra("SMOLT_2", "00:00", [lectura("O2", "8", "ESTANQUE_99")]),
  );
  estado.configuracion.ongrowingEstanques = ["35", "49"];
  const columnas = columnasJornada(estado, "ONGROWING");
  assert.deepEqual(columnas.filter(({ codigo }) => codigo === "O2").map(({ punto, retirada }) => [punto, retirada]), [
    ["ESTANQUE_35", false], ["ESTANQUE_49", false], ["ESTANQUE_7", true], ["ESTANQUE_10", true],
  ]);
  assert.deepEqual(cambiosFila("ONGROWING", columnas, previa, { valores: {
    "O2:ESTANQUE_7": "6", "O2:ESTANQUE_10": "",
  } }), {
    mediciones: [lectura("O2", null, "ESTANQUE_10")], invalidas: ["O2:ESTANQUE_7"], fueraDeGrilla: [],
  });
});

test("cobertura de O₂: solo activos de esa fila; cero presente, blanco limpia e inválido conserva", () => {
  const previa = muestra("ONGROWING", "00:00", [
    lectura("O2", "0", "ESTANQUE_35"), lectura("O2", "7", "ESTANQUE_36"), lectura("O2", "99", "ESTANQUE_1"),
  ]);
  const estado = dia(previa, muestra("ONGROWING", "04:00", [lectura("O2", "5", "ESTANQUE_49")]));
  estado.configuracion.ongrowingEstanques = ["35", "36", "49"];
  const columnas = columnasJornada(estado, "ONGROWING");
  assert.deepEqual(coberturaOxigeno(columnas), { presentes: 0, total: 3 });
  assert.deepEqual(coberturaOxigeno(columnas, previa), { presentes: 2, total: 3 });
  assert.deepEqual(coberturaOxigeno(columnas, previa, { valores: { "O2:ESTANQUE_35": " \t " } }), { presentes: 1, total: 3 });
  assert.deepEqual(coberturaOxigeno(columnas, previa, { valores: { "O2:ESTANQUE_49": "0,000" } }), { presentes: 3, total: 3 });
  assert.deepEqual(coberturaOxigeno(columnas, previa, { valores: {
    "O2:ESTANQUE_35": " \t ", "O2:ESTANQUE_36": "1e2", "O2:ESTANQUE_49": "0,000", "O2:ESTANQUE_1": "",
  } }), { presentes: 2, total: 3 });
  assert.deepEqual(coberturaOxigeno(columnas, previa, { valores: { "O2:ESTANQUE_49": "inválido" } }), { presentes: 2, total: 3 });
  assert.deepEqual(coberturaOxigeno(columnas.map((c) => ({ ...c, retirada: true })), previa), { presentes: 0, total: 0 });
});

test("preview conserva la lectura inválida previa, cuenta cero y puntos retirados hasta limpiar, sin mutar el día", () => {
  const estado = dia(muestra("FRY", "00:00", [lectura("TEMP", "12"), lectura("O2", "6", "F9")]));
  const base = structuredClone(estado);
  const columnas = columnasJornada(estado, "FRY");
  const filas = { "00:00": { valores: { "TEMP:GENERAL": "x" } }, "04:00": { valores: { "TEMP:GENERAL": "0" } } };
  const preview = () => previsualizarDia(estado, "FRY", filas, columnas).find(({ sistema }) => sistema === "FRY").parametros;
  const agregar = (codigo) => preview().find((p) => p.codigo === codigo);
  assert.equal(agregar("TEMP").valor, 6);
  assert.deepEqual(agregar("TEMP").cobertura, { presentes: 2, total: 6 });
  assert.equal(agregar("O2").valor, 6);
  assert.equal(avanceSistema(preview()), 2, "Cuenta horarios, no parámetros ni celdas");
  filas["00:00"].valores["O2:F9"] = "";
  assert.equal(agregar("O2").valor, null);
  assert.deepEqual(estado, base);
});

test("preview de flujo abierto toma Fry a la misma hora, conserva el O2 local y no inventa faltantes", () => {
  const previa = muestra("ONGROWING", "00:00", [lectura("TEMP", "25"), lectura("PH", "8"), lectura("O2", "7", "ESTANQUE_1")]);
  const estado = dia(
    previa,
    muestra("FRY", "00:00", [lectura("TEMP", "0"), lectura("SALINIDAD", "2")]),
    muestra("FRY", "04:00", [lectura("PH", "6")]),
  );
  const columnas = columnasJornada(estado, "ONGROWING");
  const borrador = { flujoAbierto: true, valores: { "TEMP:GENERAL": "5" } };
  assert.deepEqual(cambiosFila("ONGROWING", columnas, previa, borrador), {
    flujoAbierto: true, mediciones: [], invalidas: [], fueraDeGrilla: [],
  });
  const parametros = previsualizarDia(estado, "ONGROWING", { "00:00": borrador }, columnas)
    .find(({ sistema }) => sistema === "ONGROWING").parametros;
  const hora = (codigo) => parametros.find((p) => p.codigo === codigo).horas[0];
  assert.deepEqual(["TEMP", "PH", "SALINIDAD", "O2"].map((codigo) => {
    const { valor, origen, lecturas } = hora(codigo);
    return [valor, origen, lecturas];
  }), [[0, "FRY", 1], [null, "FRY", 0], [2, "FRY", 1], [7, "PROPIO", 1]]);
  assert.equal(avanceSistema(parametros), 1);
});

test("solo lectura distingue centro inactivo, parámetro ausente y catálogo inactivo", () => {
  const estado = dia();
  assert.deepEqual(motivosSoloLectura(estado), []);
  estado.centro.activa = false;
  estado.catalogo.find(({ codigo }) => codigo === "O2").activo = false;
  estado.catalogo = estado.catalogo.filter(({ codigo }) => codigo !== "SALINIDAD");
  assert.deepEqual(motivosSoloLectura(estado), [
    "Santa Juana está inactiva.", "Oxígeno está inactivo en el catálogo.", "Falta Salinidad en el catálogo.",
  ]);
});

test("revisiones: no se aplica otra fecha ni respuesta obsoleta; la misma revisión exige recarga explícita", () => {
  const sinJornada = dia();
  const anterior = { ...sinJornada, updatedAt: "2026-09-06T04:00:00.001Z" };
  const nueva = { ...anterior, updatedAt: "2026-09-06T04:00:00.002Z" };
  assert.equal(aceptarLectura(undefined, sinJornada), true);
  assert.equal(aceptarLectura(sinJornada, nueva), true);
  assert.equal(aceptarLectura(anterior, nueva), true);
  assert.equal(aceptarLectura(nueva, { ...nueva }), false);
  assert.equal(aceptarLectura(nueva, { ...nueva }, true), true);
  assert.equal(aceptarLectura(nueva, anterior, true), false);
  assert.equal(aceptarLectura(nueva, sinJornada, true), false);
  assert.equal(aceptarLectura(nueva, { ...nueva, fecha: "2026-09-07" }, true), false);
});

const revision = (n) => `2026-09-06T04:00:00.${String(n).padStart(3, "0")}Z`;
const editaResponsable = (valor) => ({ tipo: "responsable", valor });
const editaMedicion = (codigo, valor, sistema = "HATCHERY", punto = "GENERAL", hora = "00:00") =>
  ({ tipo: "medicion", codigo, valor, sistema, punto, hora });
const editaFlujo = (valor) => ({ tipo: "flujo", sistema: "ONGROWING", hora: "00:00", valor });
const catalogoOxigenoInactivo = (base) =>
  base.catalogo.map((parametro) => parametro.codigo === "O2" ? { ...parametro, activo: false } : parametro);
const turno = () => new Promise(setImmediate);

function colaControlada(t, base = dia()) {
  const solicitudes = [];
  let enVuelo = 0;
  let maximo = 0;
  const cola = crearColaJornadas(hoy, { id: "inicio", dia: base }, (escritura) => {
    const pendiente = Promise.withResolvers();
    maximo = Math.max(maximo, ++enVuelo);
    solicitudes.push({
      escritura,
      confirmar: (n, parche = {}, advertencia) => pendiente.resolve({
        ok: true, changed: true, updatedAt: revision(n), dia: { ...actual().dia, ...parche }, advertencia,
      }),
      fallar: (code) => pendiente.resolve({ ok: false, code, message: "Error de prueba" }),
      interrumpir: () => pendiente.reject(new Error("respuesta perdida")),
    });
    return pendiente.promise.finally(() => { enVuelo--; });
  });
  t.after(cola.activar());
  const actual = () => cola.snapshot().jornadas[hoy];
  const editar = (edicion, inmediato = false) => cola.editar(hoy, edicion, inmediato);
  return { cola, solicitudes, actual, editar, maximo: () => maximo };
}

test("cola: 600 ms desde la última edición; serializa cabecera y fila, combina campos y continúa tras aviso", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const { cola, solicitudes, actual, editar, maximo } = colaControlada(t);
  editar(editaResponsable("primero"));
  await turno();
  t.mock.timers.tick(599);
  await turno();
  assert.equal(solicitudes.length, 0);
  editar(editaResponsable("  última  "));
  await turno();
  t.mock.timers.tick(599);
  await turno();
  assert.equal(solicitudes.length, 0);
  t.mock.timers.tick(1);
  await turno();
  assert.deepEqual(solicitudes[0]?.escritura, { fecha: hoy, expectedUpdatedAt: null, responsable: "última" });

  editar(editaMedicion("TEMP", "10"));
  editar(editaMedicion("PH", "8"));
  editar(editaMedicion("TEMP", "0,000"));
  editar(editaMedicion("O2", "7", "FRY", "F5"));
  const vaciada = cola.vaciar(hoy);
  await turno();
  assert.equal(solicitudes.length, 1);
  const advertencia = { code: "REVALIDATION_FAILED", rutas: ["/parametros"], message: "No se refrescó la vista" };
  solicitudes[0].confirmar(1, { responsable: "última" }, advertencia);
  await turno();
  assert.deepEqual(actual().advertencia, { mensaje: advertencia.message });
  assert.deepEqual(solicitudes[1]?.escritura, {
    fecha: hoy, expectedUpdatedAt: revision(1), sistema: "HATCHERY", hora: "00:00",
    mediciones: [lectura("PH", "8"), lectura("TEMP", "0")],
  });
  solicitudes[1].confirmar(2, { muestras: [muestra("HATCHERY", "00:00", solicitudes[1].escritura.mediciones)] });
  await turno();
  assert.deepEqual(solicitudes[2]?.escritura, {
    fecha: hoy, expectedUpdatedAt: revision(2), sistema: "FRY", hora: "00:00", mediciones: [lectura("O2", "7", "F5")],
  });
  solicitudes[2].confirmar(3, { muestras: [...actual().dia.muestras, muestra("FRY", "00:00", solicitudes[2].escritura.mediciones)] });
  await vaciada;
  assert.equal(maximo(), 1);
  assert.equal(solicitudes.length, 3, "El aviso no reenvía la escritura exitosa");
  assert.equal(actual().dia.updatedAt, revision(3));
  assert.deepEqual(actual().trabajos, []);
});

test("cola: A→B→A en vuelo envía A si B se confirma; no pierde una edición posterior", async (t) => {
  const guardada = (valor) => ({ muestras: [muestra("HATCHERY", "00:00", [lectura("TEMP", valor)])] });
  const { cola, solicitudes, actual, editar, maximo } = colaControlada(t, { ...dia(), ...guardada("1"), updatedAt: revision(1) });
  editar(editaMedicion("TEMP", "2"), true);
  await turno();
  assert.deepEqual(solicitudes[0]?.escritura.mediciones, [lectura("TEMP", "2")]);
  editar(editaMedicion("TEMP", "1"), true);
  const vaciada = cola.vaciar(hoy);
  await turno();
  assert.equal(solicitudes.length, 1);
  solicitudes[0].confirmar(2, guardada("2"));
  await turno();
  assert.deepEqual(solicitudes[1]?.escritura.mediciones, [lectura("TEMP", "1")]);
  assert.equal(solicitudes[1].escritura.expectedUpdatedAt, revision(2));
  solicitudes[1].confirmar(3, guardada("1"));
  await vaciada;
  assert.equal(maximo(), 1);
  assert.deepEqual(actual().dia.muestras, guardada("1").muestras);
  assert.deepEqual(actual().trabajos, []);
});

for (const respuesta of ["CONFLICT", "indeterminada"]) {
  test(`cola: ${respuesta} detiene envíos/reintento y preserva borradores hasta recarga exitosa`, async (t) => {
    const { cola, solicitudes, actual, editar } = colaControlada(t);
    editar(editaResponsable("En vuelo"), true);
    await turno();
    editar(editaMedicion("TEMP", "7"), true);
    const vaciada = cola.vaciar(hoy);
    if (respuesta === "indeterminada") solicitudes[0].interrumpir();
    else solicitudes[0].fallar(respuesta);
    await vaciada;
    assert.equal(actual().fallo.tipo, "conflicto");
    assert.equal(actual().dia.updatedAt, null);
    assert.equal(actual().trabajos.length, 2);
    cola.reintentar(hoy);
    editar(editaResponsable("No se admite una nueva edición"), true);
    await cola.vaciar(hoy);
    assert.equal(solicitudes.length, 1);
    assert.equal(actual().trabajos[0].ediciones[0].valor, "En vuelo");
    cola.iniciarRecarga(hoy, "inicio");
    cola.observar(hoy, { id: "error", error: "No disponible" });
    assert.equal(cola.snapshot().avisoRecarga.tipo, "error");
    assert.equal(actual().trabajos.length, 2);
    cola.iniciarRecarga(hoy, "error");
    cola.observar(hoy, { id: "actualizada", dia: { ...dia(), updatedAt: revision(2) } });
    assert.equal(cola.snapshot().avisoRecarga.tipo, "exito");
    assert.equal(actual().dia.updatedAt, revision(2));
    assert.deepEqual(actual().trabajos, []);
    assert.equal(actual().fallo, undefined);
  });
}

test("cola: error confirmado retrocede el control optimista; reintentar mantiene la intención más reciente", async (t) => {
  const { cola, solicitudes, actual, editar } = colaControlada(t, { ...dia(), responsable: "Base", updatedAt: revision(1) });
  cola.alternarEstanque(hoy, "ONGROWING", "35");
  assert.deepEqual(configuracionVisible(actual()).ongrowingEstanques, ["35"]);
  await turno();
  editar(editaResponsable("Pendiente"), true);
  solicitudes[0].fallar("UNAVAILABLE");
  await cola.vaciar(hoy);
  assert.equal(actual().fallo.tipo, "error");
  assert.deepEqual(configuracionVisible(actual()).ongrowingEstanques, []);
  editar(editaResponsable(" Última intención "), true);
  await turno();
  assert.equal(solicitudes.length, 1);

  cola.reintentar(hoy);
  await turno();
  assert.deepEqual(solicitudes[1]?.escritura, solicitudes[0].escritura);
  solicitudes[1].confirmar(2, { configuracion: solicitudes[1].escritura.configuracion });
  await turno();
  assert.deepEqual(solicitudes[2]?.escritura, { fecha: hoy, expectedUpdatedAt: revision(2), responsable: "Última intención" });
  solicitudes[2].confirmar(3, { responsable: "Última intención" });
  await cola.vaciar(hoy);
  assert.equal(actual().fallo, undefined);
  assert.deepEqual(actual().trabajos, []);
});

test("cola: activar antes de capturar, guardar lecturas pendientes antes de retirar", async (t) => {
  const { cola, solicitudes, actual, editar, maximo } = colaControlada(t);
  cola.alternarEstanque(hoy, "ONGROWING", "1"); // Solo histórico: no se puede activar.
  await turno();
  assert.equal(solicitudes.length, 0);
  cola.alternarEstanque(hoy, "ONGROWING", "35");
  assert.deepEqual(configuracionVisible(actual()).ongrowingEstanques, ["35"]);
  assert.deepEqual(actual().dia.configuracion.ongrowingEstanques, []);
  editar(editaMedicion("O2", "0", "ONGROWING", "ESTANQUE_35"), true);
  await turno();
  assert.equal(solicitudes.length, 1);
  assert.deepEqual(solicitudes[0].escritura.configuracion.ongrowingEstanques, ["35"]);
  solicitudes[0].confirmar(1, { configuracion: solicitudes[0].escritura.configuracion });
  await turno();
  assert.equal(solicitudes[1]?.escritura.expectedUpdatedAt, revision(1));
  assert.deepEqual(solicitudes[1].escritura.mediciones, [lectura("O2", "0", "ESTANQUE_35")]);

  editar(editaMedicion("O2", "7", "ONGROWING", "ESTANQUE_35"));
  cola.alternarEstanque(hoy, "ONGROWING", "35");
  assert.deepEqual(configuracionVisible(actual()).ongrowingEstanques, []);
  assert.deepEqual(actual().dia.configuracion.ongrowingEstanques, ["35"]);
  solicitudes[1].confirmar(2, { muestras: [muestra("ONGROWING", "00:00", solicitudes[1].escritura.mediciones)] });
  await turno();
  assert.equal(solicitudes[2]?.escritura.expectedUpdatedAt, revision(2));
  assert.deepEqual(solicitudes[2].escritura.mediciones, [lectura("O2", "7", "ESTANQUE_35")]);
  solicitudes[2].confirmar(3, { muestras: [muestra("ONGROWING", "00:00", solicitudes[2].escritura.mediciones)] });
  await turno();
  assert.equal(solicitudes[3]?.escritura.expectedUpdatedAt, revision(3));
  assert.deepEqual(solicitudes[3].escritura.configuracion.ongrowingEstanques, []);
  solicitudes[3].confirmar(4, { configuracion: solicitudes[3].escritura.configuracion });
  await cola.vaciar(hoy);
  assert.equal(maximo(), 1);
  assert.deepEqual(actual().dia.muestras[0].mediciones, [lectura("O2", "7", "ESTANQUE_35")]);
  assert.deepEqual(actual().trabajos, []);
});

test("cola: abrir flujo descarta manuales pendientes de la hora, pero guarda O₂ y conserva otros horarios", async (t) => {
  const base = dia(muestra("FRY", "00:00", [lectura("TEMP", "12")]));
  base.configuracion.ongrowingEstanques = ["35"];
  const { cola, solicitudes, actual, editar } = colaControlada(t, base);
  for (const codigo of ["TEMP", "PH", "SALINIDAD"]) editar(editaMedicion(codigo, "99", "ONGROWING"));
  editar(editaMedicion("O2", "6,0", "ONGROWING", "ESTANQUE_35"));
  editar(editaMedicion("TEMP", "8", "ONGROWING", "GENERAL", "04:00"));
  editar({ tipo: "flujo", sistema: "ONGROWING", hora: "00:00", valor: true }, true);
  assert.deepEqual(borradorSistema(actual(), "ONGROWING"), {
    "00:00": { flujoAbierto: true, valores: { "O2:ESTANQUE_35": "6,0" } },
    "04:00": { valores: { "TEMP:GENERAL": "8" } },
  });
  await turno();
  assert.deepEqual(solicitudes[0]?.escritura, {
    fecha: hoy, expectedUpdatedAt: null, sistema: "ONGROWING", hora: "00:00", flujoAbierto: true,
    mediciones: [lectura("O2", "6", "ESTANQUE_35")],
  });
  const vaciada = cola.vaciar(hoy);
  solicitudes[0].confirmar(1, { muestras: [
    ...base.muestras, muestra("ONGROWING", "00:00", solicitudes[0].escritura.mediciones, true),
  ] });
  await turno();
  assert.deepEqual(solicitudes[1]?.escritura, {
    fecha: hoy, expectedUpdatedAt: revision(1), sistema: "ONGROWING", hora: "04:00",
    mediciones: [lectura("TEMP", "8")],
  });
  solicitudes[1].confirmar(2);
  await vaciada;
  assert.deepEqual(actual().trabajos, []);
});

test("cola: inválido queda como borrador mientras blanco y cero se confirman en la misma fila", async (t) => {
  const { cola, solicitudes, actual, editar } = colaControlada(t,
    dia(muestra("HATCHERY", "00:00", [lectura("TEMP", "5"), lectura("O2", "8")])));
  editar(editaMedicion("TEMP", " \t "));
  editar(editaMedicion("PH", "0"));
  editar(editaMedicion("O2", "1e2"));
  const vaciada = cola.vaciar(hoy);
  await turno();
  assert.deepEqual(solicitudes[0]?.escritura.mediciones, [lectura("TEMP", null), lectura("PH", "0")]);
  solicitudes[0].confirmar(1, { muestras: [muestra("HATCHERY", "00:00", [lectura("PH", "0"), lectura("O2", "8")])] });
  await vaciada;
  assert.deepEqual(borradorSistema(actual(), "HATCHERY"), { "00:00": { valores: { "O2:GENERAL": "1e2" } } });
  await cola.vaciar(hoy);
  assert.equal(solicitudes.length, 1, "No se reenvía la entrada inválida");
});

for (const resultado of ["error confirmado", "éxito"]) {
  test(`cola: flujo true→false durante TEMP=8 en vuelo con ${resultado}`, async (t) => {
    const inicial = muestra("ONGROWING", "00:00", [lectura("TEMP", "6")]);
    const guardada = muestra("ONGROWING", "00:00", [lectura("TEMP", "8")]);
    const { cola, solicitudes, actual, editar, maximo } = colaControlada(t, { ...dia(inicial), updatedAt: revision(1) });
    const escritura = { fecha: hoy, expectedUpdatedAt: revision(1), sistema: "ONGROWING", hora: "00:00", mediciones: [lectura("TEMP", "8")] };
    editar(editaMedicion("TEMP", "8", "ONGROWING"), true);
    await turno();
    assert.deepEqual(solicitudes[0]?.escritura, escritura);
    editar(editaFlujo(true), true);
    assert.equal(borradorSistema(actual(), "ONGROWING")["00:00"].flujoAbierto, true);
    editar(editaFlujo(false), true);
    const vaciada = cola.vaciar(hoy);
    await turno();
    assert.equal(solicitudes.length, 1);
    assert.equal(borradorSistema(actual(), "ONGROWING")["00:00"].flujoAbierto, false);

    if (resultado === "error confirmado") {
      solicitudes[0].fallar("UNAVAILABLE");
      await vaciada;
      assert.equal(actual().fallo?.tipo, "error");
      assert.equal(actual().dia.updatedAt, revision(1));
      assert.deepEqual(actual().dia.muestras, [inicial]);
      assert.deepEqual(borradorSistema(actual(), "ONGROWING"), {
        "00:00": { flujoAbierto: false, valores: { "TEMP:GENERAL": "8" } },
      });
      assert.equal(solicitudes.length, 1);
      cola.reintentar(hoy);
      await turno();
      // No se guardó ni TEMP ni un recambio de flujo: reintenta con el token inicial.
      assert.deepEqual(solicitudes[1]?.escritura, escritura);
      solicitudes[1].confirmar(2, { muestras: [guardada] });
      await cola.vaciar(hoy);
    } else {
      solicitudes[0].confirmar(2, { muestras: [guardada] });
      await vaciada;
    }
    assert.equal(solicitudes.length, resultado === "éxito" ? 1 : 2, "No duplica TEMP ni envía el giro de flujo cancelado");
    assert.equal(maximo(), 1);
    assert.equal(actual().dia.updatedAt, revision(2));
    assert.deepEqual(actual().dia.muestras, [guardada]);
    assert.deepEqual(actual().trabajos, []);
  });
}

test("cola: confirmar flujo abierto tras un TEMP fallido no resucita el valor manual al cerrar", async (t) => {
  const o2 = lectura("O2", "7", "ESTANQUE_35");
  const inicial = muestra("ONGROWING", "00:00", [lectura("TEMP", "6"), o2]);
  const abierta = muestra("ONGROWING", "00:00", [o2], true);
  const cerrada = muestra("ONGROWING", "00:00", [o2]);
  const { cola, solicitudes, actual, editar } = colaControlada(t, { ...dia(inicial), updatedAt: revision(1) });
  editar(editaMedicion("TEMP", "8", "ONGROWING"), true);
  await turno();
  assert.deepEqual(solicitudes[0]?.escritura.mediciones, [lectura("TEMP", "8")]);
  editar(editaFlujo(true), true);
  solicitudes[0].fallar("UNAVAILABLE");
  await cola.vaciar(hoy);
  assert.equal(actual().fallo?.tipo, "error");
  assert.equal(borradorSistema(actual(), "ONGROWING")["00:00"].valores["TEMP:GENERAL"], "8");
  cola.reintentar(hoy);
  await turno();
  const paraFlujo = { fecha: hoy, sistema: "ONGROWING", hora: "00:00", mediciones: [] };
  assert.deepEqual(solicitudes[1]?.escritura, { ...paraFlujo, expectedUpdatedAt: revision(1), flujoAbierto: true });
  solicitudes[1].confirmar(2, { muestras: [abierta] });
  await cola.vaciar(hoy);
  assert.deepEqual(actual().dia.muestras, [abierta]);
  assert.deepEqual(borradorSistema(actual(), "ONGROWING"), {});

  editar(editaFlujo(false), true);
  await turno();
  assert.deepEqual(solicitudes[2]?.escritura, { ...paraFlujo, expectedUpdatedAt: revision(2), flujoAbierto: false });
  solicitudes[2].confirmar(3, { muestras: [cerrada] });
  await cola.vaciar(hoy);
  assert.equal(solicitudes.length, 3);
  assert.deepEqual(actual().dia.muestras, [cerrada]);
  assert.deepEqual(actual().trabajos, []);
});

test("cola: O2 inactivo con igual token pausa al responsable; recarga sin descartar exige lectura nueva", async (t) => {
  const base = { ...dia(), updatedAt: revision(2), responsable: "Guardado" };
  const { cola, solicitudes, actual, editar } = colaControlada(t, base);
  const pendiente = editaResponsable(" Pendiente ");
  editar(pendiente);
  const inactiva = { ...base, catalogo: catalogoOxigenoInactivo(base) };
  cola.observar(hoy, { id: "inactiva", dia: inactiva });
  await cola.vaciar(hoy);
  assert.deepEqual(motivosSoloLectura(actual().dia), ["Oxígeno está inactivo en el catálogo."]);
  assert.equal(solicitudes.length, 0);
  assert.deepEqual(actual().trabajos[0].ediciones, [pendiente]);
  editar(editaResponsable("No se admite en solo lectura"), true);

  cola.observar(hoy, { id: "stale", dia: { ...base, updatedAt: revision(1) } });
  cola.observar(hoy, { id: "inicio", dia: base });
  await cola.vaciar(hoy);
  assert.equal(solicitudes.length, 0);
  assert.deepEqual(actual().dia.catalogo, inactiva.catalogo);
  assert.deepEqual(actual().trabajos[0].ediciones, [pendiente]);

  cola.iniciarRecarga(hoy, "inactiva", true);
  cola.observar(hoy, { id: "inicio", dia: base });
  assert.equal(cola.snapshot().avisoRecarga?.tipo, "error");
  await cola.vaciar(hoy);
  assert.equal(solicitudes.length, 0);

  cola.iniciarRecarga(hoy, "inactiva", true);
  cola.observar(hoy, { id: "reactivada", dia: base });
  assert.equal(cola.snapshot().avisoRecarga?.tipo, "exito");
  await turno();
  assert.deepEqual(solicitudes[0]?.escritura, { fecha: hoy, expectedUpdatedAt: revision(2), responsable: "Pendiente" });
  assert.deepEqual(actual().trabajos[0].ediciones, [pendiente]);
  solicitudes[0].confirmar(3, { responsable: "Pendiente" });
  await cola.vaciar(hoy);
  assert.equal(solicitudes.length, 1);
  assert.deepEqual(actual().trabajos, []);
});

test("cola: un éxito anterior en vuelo no levanta la restricción observada; reactivación posterior usa token confirmado", async (t) => {
  const base = { ...dia(), updatedAt: revision(1) };
  const { cola, solicitudes, actual, editar } = colaControlada(t, base);
  editar(editaMedicion("TEMP", "8"), true);
  await turno();
  assert.equal(solicitudes.length, 1);
  editar(editaResponsable("Pendiente"), true);
  const catalogo = catalogoOxigenoInactivo(base);
  cola.observar(hoy, { id: "baja-durante-vuelo", dia: { ...base, catalogo } });
  assert.deepEqual(actual().dia.catalogo, catalogo);

  const muestras = [muestra("HATCHERY", "00:00", [lectura("TEMP", "8")])];
  solicitudes[0].confirmar(2, { catalogo: base.catalogo, muestras });
  await cola.vaciar(hoy);
  assert.equal(solicitudes.length, 1);
  assert.equal(actual().dia.updatedAt, revision(2));
  assert.deepEqual(actual().dia.muestras, muestras);
  assert.deepEqual(actual().dia.catalogo, catalogo, "La disponibilidad observada manda sobre la respuesta anterior");
  assert.deepEqual(actual().trabajos.map(({ destino }) => destino), ["responsable"]);
  cola.observar(hoy, { id: "nueva-id-pero-token-viejo", dia: base });
  await cola.vaciar(hoy);
  assert.equal(solicitudes.length, 1);
  assert.deepEqual(actual().dia.catalogo, catalogo);

  cola.observar(hoy, { id: "alta", dia: { ...base, updatedAt: revision(2), muestras } });
  await turno();
  assert.deepEqual(solicitudes[1]?.escritura, { fecha: hoy, expectedUpdatedAt: revision(2), responsable: "Pendiente" });
  solicitudes[1].confirmar(3, { responsable: "Pendiente" });
  await cola.vaciar(hoy);
  assert.equal(solicitudes.length, 2);
  assert.deepEqual(motivosSoloLectura(actual().dia), []);
  assert.deepEqual(actual().trabajos, []);
});

test("cola: sin borradores adopta configuración heredada con igual token, no lecturas viejas ni IDs vistos", async (t) => {
  for (const updatedAt of [null, revision(2)]) {
    const origenConfiguracion = { tipo: "heredada", fecha: "2026-09-05" };
    const base = { ...dia(), origenConfiguracion, updatedAt };
    const { cola, solicitudes, actual } = colaControlada(t, base);
    const nueva = { ...base, configuracion: { ...base.configuracion, ongrowingEstanques: ["35"],
      fryEstanques: { ...base.configuracion.fryEstanques, F1: "Norte" } } };
    cola.observar(hoy, { id: "nueva-config", dia: nueva });
    assert.equal(actual().dia, nueva);
    cola.observar(hoy, { id: "inicio", dia: base });
    if (updatedAt) cola.observar(hoy, { id: "vieja-config", dia: { ...base, updatedAt: revision(1) } });
    assert.deepEqual(configuracionVisible(actual()).fryEstanques, nueva.configuracion.fryEstanques);
    assert.deepEqual(configuracionVisible(actual()).ongrowingEstanques, ["35"]);
    await turno();
    assert.deepEqual(actual().trabajos, []);
    assert.equal(solicitudes.length, 0);
  }
});
