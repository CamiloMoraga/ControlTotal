const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { createElement, isValidElement } = React;
const { renderToStaticMarkup } = require("react-dom/server");
const { moduleLoader } = require("./load-module.cjs");

const load = moduleLoader();
const { resumirCamaras, resumirCamarasGlobal } = load("src/lib/camaras/stats.ts");
const { filtrarMonitorCamaras } = load("src/components/camaras/filtros-monitor.ts");
const {
  generarPngCamarasGeneral, generarPngCamarasPiscicultura, entregarPngCamaras,
} = load("src/lib/camaras/export-png.ts");
const corte = new Date("2026-07-02T03:30:00.000Z");
const inicio = "2026-07-01T03:30:00.000Z";
const limpio = { pisciculturaId: "", soloAfectadas: false, busqueda: "" };

function datos() {
  function centro(id, nombre, notaCamaras, filas) {
    const camaras = filas.map(([nombre, estado, nota = null, desde = inicio], i) => ({
      id: `${id}-${i}`, pisciculturaId: id, nombre, orden: i, activa: true, nota, estado,
      incidenciaActiva: estado === "OK" ? null : {
        id: `${id}-incidencia-${i}`, tipo: estado, inicio: desde, observacion: "Observación histórica no es una nota",
      },
    }));
    return { id, nombre, notaCamaras, orden: 0, activa: true, camaras, resumen: resumirCamaras(camaras) };
  }
  const pisciculturas = [
    centro("a", "Álamo Norte", "Turno del centro", [
      ["Óptica Norte", "FALLA", "Cable por revisar"],
      ["Muelle Poniente", "INTERMITENTE", "Revisar enlace", "2026-07-02T02:24:01.000Z"],
      ["Patio Sano", "OK", "Nota de cámara sana"],
    ]),
    centro("b", "Centro Sur", null, [["Acceso Sur", "FALLA"]]),
    centro("c", "Centro Sano", null, [["Portón Sano", "OK"], ["Canal Sano", "OK"]]),
    centro("d", "Centro Vacío", null, []),
  ];
  return { pisciculturas, totales: resumirCamarasGlobal(pisciculturas.map(({ resumen }) => resumen)) };
}

const unexpected = () => assert.fail("Filtrar y exportar no deben escribir ni navegar");
const uiMocks = {
  "next/link": ({ prefetch: _prefetch, ...props }) => createElement("a", props),
  "next/navigation": { useRouter: () => ({ refresh: unexpected }) },
  "@/app/(app)/camaras/actions": {
    actualizarNotaCamaraAction: unexpected, actualizarNotaCentroCamarasAction: unexpected,
    cambiarEstadoCamaraAction: unexpected,
  },
  "@/app/(app)/configuracion/camaras-actions": {
    cambiarEstadoActivoCamaraAction: unexpected, crearCamaraAction: unexpected, editarCamaraAction: unexpected,
  },
};

function elements(node, predicado) {
  if (Array.isArray(node)) return node.flatMap((parte) => elements(parte, predicado));
  if (!isValidElement(node)) return [];
  return [...(predicado(node) ? [node] : []), ...elements(node.props.children, predicado)];
}

// Solo el componente raíz usa slots simulados al invocar handlers; el SSR de
// sus hijos usa React real. No simula efectos, hidratación ni un navegador.
function monitor(overrides = {}) {
  let cursor, simular = false;
  const slots = [];
  const { MonitorCamaras } = moduleLoader({ ...uiMocks, react: {
    ...React,
    useEffect: (...args) => { if (!simular) React.useEffect(...args); },
    useMemo: (callback, deps) => simular ? callback() : React.useMemo(callback, deps),
    useState: (initial) => {
      if (!simular) return React.useState(initial);
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], (value) => { slots[i] = value; }];
    },
  }, ...overrides })("src/components/camaras/monitor-camaras.tsx");
  return (snapshot) => {
    cursor = 0;
    simular = true;
    try {
      return MonitorCamaras({ snapshot, serverNowIso: corte.toISOString() });
    } finally {
      simular = false;
    }
  };
}

function visibilidad(html) {
  return [...html.matchAll(/<article\b([^>]*)>([\s\S]*?)<\/article>/gu)]
    .filter(([, attrs]) => !/\bhidden=""/u.test(attrs))
    .map(([, , contenido]) => [
      contenido.match(/<h2\b[^>]*>([^<]+)<\/h2>/u)[1],
      [...contenido.matchAll(/<li\b([^>]*)>[\s\S]*?<h3\b[^>]*>([^<]+)<\/h3>/gu)]
        .filter(([, attrs]) => !/\bhidden=""/u.test(attrs)).map(([, , nombre]) => nombre),
    ]);
}

test("Monitor: el filtro puro compone estado, centro y búsqueda normalizada sin mutar el snapshot", () => {
  const snapshot = datos();
  const original = structuredClone(snapshot);
  const filtros = { ...limpio, soloAfectadas: true, pisciculturaId: "a", busqueda: "  OPTICA \n norte " };
  const resultado = filtrarMonitorCamaras(snapshot, filtros);
  assert.equal(resultado.length, 1);
  assert.deepEqual(resultado[0].camaras.map(({ nombre }) => nombre), ["Óptica Norte"]);
  assert.deepEqual(resultado[0].resumen, { totalActivas: 3, ok: 1, intermitentes: 1, fallas: 1, afectadas: 2, porcentajeAfectacion: 67 });
  assert.deepEqual(filtrarMonitorCamaras(snapshot, { ...filtros, pisciculturaId: "b" }), []);
  assert.deepEqual(filtrarMonitorCamaras(snapshot, limpio), original.pisciculturas);
  assert.deepEqual(snapshot, original);
});

function cambiar(vista, indice, value) {
  const controles = elements(vista, ({ type }) => type === "select" || type === "input");
  controles[indice].props.onChange({ target: { value } });
}

test("Monitor: los controles cambian la visibilidad, no los KPI; distingue cero activas de filtro vacío", () => {
  const snapshot = datos();
  const vista = monitor();
  const html = () => renderToStaticMarkup(vista(snapshot));
  const resumenGlobal = (markup) => markup.match(/<dl aria-label="Resumen global"[\s\S]*?<\/dl>/u)[0];
  const inicial = html();
  const todos = snapshot.pisciculturas.map(({ nombre, camaras }) => [nombre, camaras.map((c) => c.nombre)]);
  assert.deepEqual(visibilidad(inicial), todos);
  assert.match(inicial, /Sin cámaras activas\./u);
  assert.match(inicial, /Turno del centro/u);
  assert.match(inicial, /Cable por revisar/u);
  assert.match(inicial, /Desde <time dateTime="2026-07-01T03:30:00.000Z">30\/06 23:30<\/time> · Duración 1d 0h 0m/u);
  assert.deepEqual([...resumenGlobal(inicial).matchAll(/<dt\b[^>]*>([^<]+)<\/dt><dd\b[^>]*>([^<]+)<\/dd>/gu)]
    .map(([, label, valor]) => [label, valor]),
  [["Total activas", "6"], ["OK", "3"], ["Intermitentes", "1"], ["Fallas", "2"], ["% Afectación", "50%"]]);
  cambiar(vista(snapshot), 0, "afectadas");
  assert.deepEqual(visibilidad(html()), [["Álamo Norte", ["Óptica Norte", "Muelle Poniente"]], todos[1]]);
  cambiar(vista(snapshot), 1, "a");
  cambiar(vista(snapshot), 2, "  OPTICA  norte ");
  assert.deepEqual(visibilidad(html()), [["Álamo Norte", ["Óptica Norte"]]]);
  cambiar(vista(snapshot), 2, "Patio Sano");
  const sinCoincidencias = html();
  assert.deepEqual(visibilidad(sinCoincidencias), []);
  assert.match(sinCoincidencias, /role="status"[^>]*>No hay cámaras que coincidan con estos filtros\./u);
  assert.doesNotMatch(sinCoincidencias, /100% OK/u);
  assert.equal(resumenGlobal(sinCoincidencias), resumenGlobal(inicial));
  cambiar(vista(snapshot), 0, "todas");
  assert.deepEqual(visibilidad(html()), [["Álamo Norte", ["Patio Sano"]]]);
  cambiar(vista(snapshot), 1, "");
  cambiar(vista(snapshot), 2, "");
  assert.deepEqual(visibilidad(html()), todos);

  const vacio = { pisciculturas: [snapshot.pisciculturas[3]], totales: resumirCamaras([]) };
  const htmlVacio = renderToStaticMarkup(vista(vacio));
  assert.match(htmlVacio, /No hay cámaras activas\./u);
  assert.doesNotMatch(htmlVacio, /No hay cámaras que coincidan/u);
});

test("Configuración: el badge de incidencia abierta no equivale a cámara activa", () => {
  const { CamaraList } = moduleLoader(uiMocks)("src/components/configuracion/camara-list.tsx");
  const { camaras, ...centro } = datos().pisciculturas[0];
  const rows = camaras.map((camara, i) => ({
    ...camara, activa: i < 2, piscicultura: centro, tieneIncidenciaAbierta: i === 0,
  }));
  const html = renderToStaticMarkup(createElement(CamaraList, { rows, centros: [centro] }));
  const filas = [...html.matchAll(/<tr\b[^>]*aria-busy[^>]*>([\s\S]*?)<\/tr>/gu)].map(([, fila]) => fila);
  assert.equal(filas.length, 3);
  assert.match(filas[0], /Óptica Norte[\s\S]*>Activa<\/span>[\s\S]*>Incidencia abierta<\/span>/u);
  assert.match(filas[1], /Muelle Poniente[\s\S]*>Activa<\/span>/u);
  assert.match(filas[2], /Patio Sano[\s\S]*>Inactiva<\/span>/u);
  assert.doesNotMatch(filas.slice(1).join(""), /Incidencia abierta/u);
});

function globalMock(t, key, value) {
  const previo = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => previo ? Object.defineProperty(globalThis, key, previo) : delete globalThis[key]);
}

function canvasMock(t, { contexto = true, conBlob = true } = {}) {
  const blob = new Blob(["PNG simulado"], { type: "image/png" });
  const dibujos = [];
  globalMock(t, "document", { createElement(tag) {
    assert.equal(tag, "canvas");
    const dibujo = { textos: [], escalas: [], cajas: [], codificaciones: [] };
    dibujos.push(dibujo);
    const ctx = {
      measureText(texto) {
        const tamano = Number(this.font.match(/ (\d+)px/u)[1]);
        return { width: [...texto].length * tamano * 0.55 };
      },
      scale: (...args) => dibujo.escalas.push(args),
      fillRect: (...args) => dibujo.cajas.push(args),
      strokeRect() {}, beginPath() {}, roundRect() {}, fill() {},
      fillText(texto, x, y, maxWidth) { dibujo.textos.push({ texto, x, y, maxWidth, font: this.font }); },
    };
    const canvas = {
      getContext: (tipo) => { assert.equal(tipo, "2d"); return contexto ? ctx : null; },
      toBlob(cb, mime) {
        dibujo.codificaciones.push({ mime, width: this.width, height: this.height });
        cb(conBlob ? blob : null);
      },
    };
    dibujo.canvas = canvas;
    return canvas;
  } });
  return { blob, dibujos };
}

const textos = (dibujo) => dibujo.textos.map(({ texto }) => texto);
function comprobarCanvas({ cajas, escalas, codificaciones, canvas, textos }) {
  const [x, y, w, h] = cajas[0];
  assert.deepEqual([x, y], [0, 0]);
  assert.deepEqual(escalas, [[2, 2]]);
  assert.deepEqual(codificaciones, [{ mime: "image/png", width: 2 * w, height: 2 * h }]);
  assert.deepEqual([canvas.width, canvas.height], [0, 0]);
  assert.ok(textos.every(({ x, y, maxWidth, font }) => x >= 0 && y >= 0 && x + maxWidth <= w &&
    y + Number(font.match(/ (\d+)px/u)[1]) <= h), "Los textos quedan dentro del lienzo lógico");
}

function comprobarMetricas(dibujo, etiquetas, valores) {
  const fila = etiquetas.map((etiqueta) => {
    const leyenda = dibujo.textos.find(({ texto }) => texto === etiqueta);
    assert.ok(leyenda, etiqueta);
    return dibujo.textos.find(({ x, y, texto }) => x === leyenda.x && y > leyenda.y && /^\d+%?$/u.test(texto))?.texto;
  });
  assert.deepEqual(fila, valores);
}

test("PNG General e Individual: 2×, solo cámaras afectadas, métricas, notas, tiempos de Santiago y nombres", async (t) => {
  const { blob, dibujos } = canvasMock(t);
  const snapshot = datos();
  const archivo = await generarPngCamarasGeneral(snapshot, corte);
  const individual = await generarPngCamarasPiscicultura(snapshot.pisciculturas[0], corte);
  assert.deepEqual(archivo, { blob, nombre: "reporte-camaras-2026-07-01.png" });
  assert.deepEqual(individual, { blob, nombre: "reporte-camaras-alamo-norte-2026-07-01.png" });
  dibujos.forEach(comprobarCanvas);

  const [general, alamo] = dibujos;
  for (const dibujo of dibujos) {
    const contenido = textos(dibujo);
    for (const texto of ["Álamo Norte", "Óptica Norte", "Muelle Poniente", "INTERMITENTE", "FALLA",
      "Nota: Turno del centro", "Nota: Cable por revisar", "Nota: Revisar enlace",
      "Corte: 01/07/2026 23:30 · America/Santiago", "Inicio: 30/06 23:30 · Duración: 1d 0h 0m",
      "Inicio: 01/07 22:24 · Duración: 1h 5m"]) assert.ok(contenido.includes(texto), texto);
    assert.doesNotMatch(contenido.join("\n"), /Patio Sano|Portón Sano|Canal Sano|Nota de cámara sana|Observación histórica/u);
  }
  assert.deepEqual(textos(general).filter((text) => snapshot.pisciculturas.some(({ nombre }) => text === nombre)),
    ["Álamo Norte", "Centro Sur", "Centro Sano", "Centro Vacío"]);
  assert.ok(textos(general).includes("Acceso Sur"));
  assert.doesNotMatch(textos(alamo).join("\n"), /Centro Sur|Acceso Sur|Centro Sano|Centro Vacío/u);
  comprobarMetricas(general, ["Total activas", "OK", "Intermitentes", "Fallas", "% Afectación"], ["6", "3", "1", "2", "50%"]);
  comprobarMetricas(alamo, ["Total", "OK", "Intermitentes", "Fallas", "% Afectación"], ["3", "1", "1", "1", "67%"]);
});

test("PNG sin afectadas: mensajes literales para centro sano y centro activo sin cámaras", async (t) => {
  const { dibujos } = canvasMock(t);
  const { pisciculturas } = datos();
  const centros = pisciculturas.slice(2);
  const snapshot = { pisciculturas: centros, totales: resumirCamarasGlobal(centros.map(({ resumen }) => resumen)) };
  await generarPngCamarasGeneral(snapshot, corte);
  for (const centro of centros) await generarPngCamarasPiscicultura(centro, corte);
  dibujos.forEach(comprobarCanvas);
  const mensaje = "Sin fallas ni intermitentes (100% OK)";
  assert.deepEqual(textos(dibujos[0]).filter((texto) => centros.some(({ nombre }) => nombre === texto) || texto === mensaje),
    ["Centro Sano", mensaje, "Centro Vacío", mensaje]);
  comprobarMetricas(dibujos[0], ["Total activas", "OK", "Intermitentes", "Fallas", "% Afectación"], ["2", "2", "0", "0", "0%"]);
  for (const [i, dibujo] of dibujos.slice(1).entries()) {
    assert.ok(textos(dibujo).includes(centros[i].nombre));
    assert.ok(textos(dibujo).includes("Todas las cámaras operativas (100% OK)"));
    comprobarMetricas(dibujo, ["Total", "OK", "Intermitentes", "Fallas", "% Afectación"],
      i === 0 ? ["2", "2", "0", "0", "0%"] : ["0", "0", "0", "0", "0%"]);
  }
  for (const dibujo of dibujos) assert.doesNotMatch(textos(dibujo).join("\n"), /Portón Sano|Canal Sano|\bFALLA\b|\bINTERMITENTE\b/u);
});

test("Monitor: los generadores conectados al General e Individual no heredan filtros visuales", async (t) => {
  const { dibujos } = canvasMock(t);
  const snapshot = datos();
  const exportadores = new Map();
  const vista = monitor({ "./botones-png": { BotonesPngCamaras: ({ centro, generar }) => {
    exportadores.set(centro, generar);
    return null;
  } } });
  const exportar = async () => {
    exportadores.clear();
    renderToStaticMarkup(vista(snapshot));
    await exportadores.get(undefined)(corte);
    await exportadores.get("Álamo Norte")(corte);
  };
  await exportar();
  cambiar(vista(snapshot), 0, "afectadas");
  cambiar(vista(snapshot), 1, "a");
  cambiar(vista(snapshot), 2, "optica");
  assert.deepEqual(visibilidad(renderToStaticMarkup(vista(snapshot))), [["Álamo Norte", ["Óptica Norte"]]]);
  await exportar();
  assert.deepEqual(dibujos[2].textos, dibujos[0].textos);
  assert.deepEqual(dibujos[3].textos, dibujos[1].textos);
  assert.ok(textos(dibujos[2]).includes("Acceso Sur"));
  assert.ok(textos(dibujos[3]).includes("Muelle Poniente"));
  assert.ok(!textos(dibujos[3]).includes("Acceso Sur"));
});

test("Canvas negativo: sin contexto 2D o sin blob no se entrega un PNG", async (t) => {
  for (const [opciones, error] of [[{ contexto: false }, /iniciar Canvas 2D/u], [{ conBlob: false }, /codificar la imagen/u]]) {
    await t.test(error.source, async (sub) => {
      const { dibujos } = canvasMock(sub, opciones);
      await assert.rejects(generarPngCamarasGeneral(datos(), corte), error);
      assert.equal(dibujos[0].codificaciones.length, opciones.contexto === false ? 0 : 1);
    });
  }
});

test("Entrega PNG: copia durante el gesto, descarga directa y fallback con el mismo archivo y una sola generación", async (t) => {
  const blob = new Blob(["captura"], { type: "image/png" });
  const nombre = "reporte-camaras-2026-07-01.png";
  const efectos = [];
  let item, denegar = false, generaciones = 0;
  globalMock(t, "ClipboardItem", class { constructor(data) { this.data = data; } });
  globalMock(t, "navigator", { clipboard: { async write([captura]) {
    item = captura;
    if (denegar) throw new DOMException("Permiso denegado", "NotAllowedError");
    assert.equal(await item.data["image/png"], blob);
  } } });
  globalMock(t, "document", {
    createElement(tag) {
      assert.equal(tag, "a");
      return { click() { efectos.push(["click", this.download, this.href]); }, remove() { efectos.push("remove"); } };
    },
    body: { append: () => efectos.push("append") },
  });
  t.mock.method(URL, "createObjectURL", (contenido) => { assert.equal(contenido, blob); return "blob:camaras"; });
  t.mock.method(URL, "revokeObjectURL", (url) => efectos.push(["revoke", url]));
  t.mock.timers.enable({ apis: ["setTimeout"] });

  const gate = Promise.withResolvers();
  const generar = () => { generaciones++; return gate.promise; };
  const copia = entregarPngCamaras(generar, true);
  assert.ok(item?.data["image/png"] instanceof Promise);
  assert.equal(generaciones, 0, "La escritura se solicita antes de que comience la generación");
  gate.resolve({ blob, nombre });
  assert.deepEqual(await copia, { tipo: "copiado" });
  assert.deepEqual(efectos, []);

  denegar = true;
  assert.deepEqual(await entregarPngCamaras(generar, true), { tipo: "fallback" });
  assert.equal(generaciones, 2);
  assert.equal(await item.data["image/png"], blob);
  const descarga = ["append", ["click", nombre, "blob:camaras"], "remove"];
  assert.deepEqual(efectos.splice(0), descarga);
  t.mock.timers.tick(1000);
  assert.deepEqual(efectos.splice(0), [["revoke", "blob:camaras"]]);
  assert.deepEqual(await entregarPngCamaras(generar, false), { tipo: "descargado" });
  assert.equal(generaciones, 3);
  assert.deepEqual(efectos.splice(0), descarga);
  t.mock.timers.tick(1000);
  assert.deepEqual(efectos.splice(0), [["revoke", "blob:camaras"]]);
  assert.deepEqual(await entregarPngCamaras(() => Promise.reject(new Error("interno")), true),
    { tipo: "error", mensaje: "No se pudo generar el PNG." });
  assert.deepEqual(efectos, []);
});
