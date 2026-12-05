const { test } = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { createElement, isValidElement } = React;
const { renderToStaticMarkup } = require("react-dom/server");
const { moduleLoader } = require("./load-module.cjs");

const load = moduleLoader();
const { crearColaReporte, reporteCoincideConEnvio, valorBorrador } = load("src/lib/reportes/autosave-ui.ts");
const { editarFormatoNovedades } = load("src/lib/reportes/novedades-ui.ts");
const { editarEventoHref, resumenCentrosReporte, indicadoresReporte, coincideFiltroReporte, estadoCentroReporte,
  detalleVisualReporte, camposTecnicosReporte } = load("src/lib/reportes/presentation.ts");
const { generarReportePng, entregarReportePng, nombreReportePng } = load("src/lib/reportes/export-png.ts");
const { parseEventoSearch } = load("src/lib/eventos/search.ts");
const fecha = "2026-12-03";
const tituloExportado = "Reporte Control Total — Novedades, Fallas y Alarmas";
const rangoConfirmado = "Rango confirmado: 02/12/2026 06:15 a 03/12/2026 08:45";
const rev = (n) => `2026-12-03T11:00:00.00${n}Z`;
const [a, b, c, eventoId] = [
  "945997b0-0cf0-4133-9773-d16b4a166a65", "96b516de-4cf6-454b-b558-241844258d84",
  "2c4c790a-3be9-4af0-830b-3dc1ef799ea7", "0372583d-b6e0-437a-a654-44c01d05c7d8",
];
const evento = {
  id: eventoId, pisciculturaId: a, inicio: "2026-12-02T02:45:00.000Z", fin: null,
  tipo: "Alarma", observacion: "Observación única", duracionMinutosAlCorte: 65, ocurrencias: 1,
  estanques: ["E-1"], motivo: { nombre: "Motivo histórico", activo: false }, submotivo: null,
  parametro: null, categoria: null, condicion: null, area: null, personal: null, valor: null,
};
const eventoCompleto = {
  ...evento, submotivo: { nombre: "Bajo caudal", activo: true },
  area: { nombre: "Captación", activa: true }, parametro: { nombre: "Oxígeno", unidad: "mg/L", activo: true },
  valor: "5.2", categoria: { nombre: "Sensores", activa: true }, condicion: { nombre: "Bajo", activa: true },
  personal: "Operadora QA",
};
const centro = (pisciculturaId, nombre, campos = {}) => ({
  id: null, pisciculturaId, nombre, codigo: null, activa: true, cabana: null, tarde: null, noche: null,
  novedades: null, eventos: [], ...campos,
});
function datos(updatedAt = null, campos = {}) {
  return {
    cabecera: { id: updatedAt ? "cabecera" : null, fechaEmision: fecha, updatedAt, existeEnBd: updatedAt !== null,
      horaInicio: "07:30", horaFin: "07:30", responsables: ["", "", ""],
      ventana: { fechaInicioStr: "2026-12-02", periodoInicio: "2026-12-02T10:30:00.000Z",
        periodoFin: "2026-12-03T10:30:00.000Z" }, ...campos },
    pisciculturas: [centro(a, "Santa Juana"), centro(b, "Centro Álamo"), centro(c, "Centro Sur")],
  };
}
function datosFormato() {
  const data = datos(rev(1), { horaInicio: "06:15", horaFin: "08:45", ventana: {
    fechaInicioStr: "2026-12-02", periodoInicio: "2026-12-02T09:15:00.000Z", periodoFin: "2026-12-03T11:45:00.000Z",
  } });
  data.pisciculturas = [
    centro(a, "Santa Juana", { codigo: "SANTA_JUANA", eventos: [eventoCompleto] }),
    centro(b, "PCC", { codigo: "PCC" }),
    centro(c, "Los Cipreses", { codigo: "LOS_CIPRESES", activa: false }),
  ];
  return data;
}
const nombres = ["Santa Juana", "Rahue", "PCC", "Trafún", "Liquiñe", "Los Cipreses"];
const identificador = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function datosSeis() {
  const data = datosFormato();
  const codigos = ["SANTA_JUANA", "RAHUE", "PCC", "TRAFUN", "LIQUINE", "LOS_CIPRESES"];
  const paraCentro = (n, i, extra) => ({ ...eventoCompleto, id: identificador(100 + i),
    pisciculturaId: identificador(n), ...extra });
  data.pisciculturas = nombres.map((nombre, i) => centro(identificador(i), nombre, {
    codigo: codigos[i], activa: i !== 5, novedades: ["  Aviso del centro  ", " \n ", null, "", "\n Otra nota ", null][i],
    eventos: [
      [paraCentro(0, 0, { ocurrencias: 99, tipo: "Falla" }), paraCentro(0, 1, { tipo: null }),
        paraCentro(0, 2, { fin: data.cabecera.ventana.periodoFin })],
      [paraCentro(1, 3, { fin: "2026-12-03T12:45:00.000Z" })],
      [paraCentro(2, 4, { tipo: "Incidencia" })],
    ][i] ?? [],
  }));
  return data;
}
const lectura = (id, data) => ({ id, data });
const edicion = (centro, campo, valor) => ({ centro, campo, valor });
const paso = () => new Promise((resolve) => setImmediate(resolve));
const okCabecera = (data, changed = true, extra = {}) => ({
  ok: true, changed, updatedAt: data.cabecera.updatedAt, cabecera: data.cabecera, ...extra,
});
function okDetalle(pisciculturaId, updatedAt, patch) {
  return { ok: true, changed: true, updatedAt, detalle: {
    pisciculturaId, id: `detalle-${pisciculturaId}`, cabana: null, novedades: null, tarde: null, noche: null, ...patch,
  } };
}
const enlace = ({ prefetch, ...props }) => createElement("a", props);
const redireccion = (destino) => Object.assign(new Error("redirect"), { destino });

test("Reporte: navegación principal y móvil, enlaces Inicio/Eventos intactos y título activo", () => {
  let pathname = "/reportes";
  const ui = moduleLoader({
    "next/link": enlace, "next/navigation": { usePathname: () => pathname },
  });
  const { AppSidebar, AppMobileNav } = ui("src/components/layout/app-sidebar.tsx");
  const { getCurrentModule } = ui("src/lib/navigation.ts");
  for (const Nav of [AppSidebar, AppMobileNav]) {
    const html = renderToStaticMarkup(createElement(Nav));
    assert.equal([...html.matchAll(/href="\/reportes"/g)].length, 1);
    assert.match(html, /href="\/reportes" aria-current="page"[^>]*>[\s\S]*?Reporte<\/a>/);
    assert.doesNotMatch(html, /href="\/reportes\/(?:diario|unificado)"/);
    assert.match(html, /href="\/eventos"/);
    assert.match(html, /href="\/"/);
  }
  assert.equal(getCurrentModule(pathname).title, "Reporte");
  pathname = "/";
  assert.match(renderToStaticMarkup(createElement(AppMobileNav)), /href="\/" aria-current="page"[^>]*>Inicio<\/a>/);
  assert.equal(getCurrentModule(pathname).title, "Inicio");
});

test("Reporte y alias: auth precede la fecha y la lectura; alias preservan solo fecha válida", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-02T10:30:00.000Z") });
  const registro = [];
  const prisma = {};
  let autorizado = false;
  const ui = moduleLoader({
    "next/link": enlace,
    "next/navigation": { redirect: (destino) => { throw redireccion(destino); } },
    "@/lib/auth": { requireAuthorizedUser: async () => {
      registro.push("auth");
      if (!autorizado) throw redireccion("/login?reason=denied");
    } },
    get ["@/lib/prisma"]() { registro.push("prisma"); return { prisma }; },
    "@/lib/reportes/queries": { getReporteDiarioConsolidado: async (db, dia) => {
      registro.push(["consulta", db, dia]);
      return datos();
    } },
    "@/components/reportes/reporte-editor": { ReporteEditor: () => null },
  });
  // Desestructurar props no resuelve los datos. Registrar el await, no el acceso al contenedor.
  const props = (value) => ({ searchParams: { then(resolve) { registro.push("fecha"); resolve({ fecha: value }); } } });
  const destino = (url) => (error) => error.destino === url;
  const Page = ui("src/app/(app)/reportes/page.tsx").default;
  const aliases = ["diario", "unificado"].map((sub) => ui(`src/app/(app)/reportes/${sub}/page.tsx`).default);
  for (const Ruta of [Page, ...aliases]) {
    await assert.rejects(Ruta(props(fecha)), destino("/login?reason=denied"));
    assert.deepEqual(registro.splice(0), ["auth"]);
  }
  autorizado = true;
  for (const Alias of aliases) {
    for (const [valor, url] of [[fecha, `/reportes?fecha=${fecha}`], [undefined, "/reportes"],
      ["2026-02-29", "/reportes"], [[fecha, fecha], "/reportes"]]) {
      await assert.rejects(Alias(props(valor)), destino(url));
      assert.deepEqual(registro.splice(0), ["auth", "fecha"]);
    }
  }
  await assert.rejects(Page(props(undefined)), destino(`/reportes?fecha=${fecha}`));
  assert.deepEqual(registro.splice(0), ["auth", "fecha"]);
  const suspenso = await Page(props(fecha));
  assert.deepEqual(registro.splice(0), ["auth", "fecha"]);
  const componente = suspenso.props.children;
  const editor = await componente.type(componente.props);
  assert.deepEqual(registro, ["prisma", ["consulta", prisma, fecha]]);
  assert.equal(editor.props.fecha, fecha);
  assert.equal(editor.key, fecha);
  assert.equal(editor.props.lectura.data.cabecera.fechaEmision, fecha);
});

test("Fecha inválida: redirección con marcador, consulta del cierre de Santiago y aviso con enlace canónico", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-02T10:30:00.000Z") });
  const consultas = [];
  const ui = moduleLoader({
    "next/link": enlace,
    "next/navigation": { redirect: (destino) => { throw redireccion(destino); } },
    "@/lib/auth": { requireAuthorizedUser: async () => {} },
    "@/lib/prisma": { prisma: {} },
    "@/lib/reportes/queries": { getReporteDiarioConsolidado: async (_db, dia) => {
      consultas.push(dia);
      return datos();
    } },
    "@/components/reportes/reporte-editor": { ReporteEditor: () => null },
  });
  const Page = ui("src/app/(app)/reportes/page.tsx").default;
  const entrar = (searchParams) => Page({ searchParams: Promise.resolve(searchParams) });
  for (const invalida of ["2026-02-29", [fecha, fecha], ""]) {
    await assert.rejects(entrar({ fecha: invalida }),
      (error) => error.destino === `/reportes?fecha=${fecha}&fechaInvalida=1`);
  }
  assert.deepEqual(consultas, []);
  const { ReporteEditor } = editorFixture();
  for (const marcador of ["1", undefined, ["1", "1"]]) {
    const vista = await entrar({ fecha, fechaInvalida: marcador });
    const lecturaAsync = encontrar(vista, ({ type, props }) => typeof type === "function" && props.fecha === fecha);
    assert.ok(lecturaAsync);
    const editor = await lecturaAsync.type(lecturaAsync.props);
    assert.equal(editor.props.fecha, fecha);
    assert.equal(editor.props.fechaInvalida, marcador === "1");
    const html = renderToStaticMarkup(createElement(ReporteEditor, editor.props));
    if (marcador === "1") {
      const aviso = html.match(/<p\b[^>]*role="status"[^>]*>La fecha solicitada no es válida[\s\S]*?<\/p>/)?.[0];
      assert.ok(aviso);
      assert.ok(aviso.includes(`href="/reportes?fecha=${fecha}"`));
      assert.doesNotMatch(aviso, /fechaInvalida/);
      assert.ok(html.indexOf(aviso) < html.indexOf("Santa Juana"), "aviso encima de los datos del reporte");
    } else {
      assert.doesNotMatch(html, /La fecha solicitada no es válida/);
    }
  }
  assert.deepEqual(consultas, [fecha, fecha, fecha]);
});

function encontrar(node, predicado) {
  if (Array.isArray(node)) return node.map((child) => encontrar(child, predicado)).find(Boolean);
  if (isValidElement(node)) return predicado(node) ? node : encontrar(node.props.children, predicado);
}

function editorFixture(overrides = {}, data = datos(rev(1))) {
  const cola = crearColaReporte(fecha, lectura("editor", data), async () => assert.fail("guardado inesperado"),
    async () => null);
  const { ReporteEditor } = moduleLoader({
    "next/link": enlace,
    "./use-reporte": { useReporte: () => ({
      cola, estado: cola.snapshot(), ocupado: false, ir() {}, ...overrides,
    }) },
  })("src/components/reportes/reporte-editor.tsx");
  return { ReporteEditor, data };
}

test("Editor: una sola barra de formato para todas las novedades, no una por centro", () => {
  const { ReporteEditor, data } = editorFixture();
  const html = renderToStaticMarkup(createElement(ReporteEditor, { fecha, lectura: lectura("editor", data) }));
  assert.equal([...html.matchAll(/<textarea\b/g)].length, data.pisciculturas.length);
  assert.equal([...html.matchAll(/role="group" aria-label="Formato de novedades"/g)].length, 1);
  const botones = [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map(([, contenido]) =>
    contenido.replace(/<span\b[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/span>/g, "").replace(/<[^>]*>/g, "").trim());
  assert.equal(botones.filter((texto) => texto === "Negrita").length, 1,
    "Debe existir un único control de negrita para las novedades");
  assert.equal(botones.filter((texto) => texto === "Viñetas").length, 1);
});

test("WEB y PDF: rango confirmado exacto, orden, códigos invisibles y tarjeta con parámetro, área y estado", () => {
  const data = datosFormato();
  const { ReporteEditor } = editorFixture({}, data);
  const { ReporteImpresion } = moduleLoader({ "next/link": enlace })("src/components/reportes/reporte-contenido.tsx");
  const editor = renderToStaticMarkup(createElement(ReporteEditor, { fecha, lectura: lectura("editor", data) }));
  const web = editor.split('<div class="reporte-solo-impresion">')[0];
  const pdf = renderToStaticMarkup(createElement(ReporteImpresion, { data }));
  for (const html of [web, pdf]) {
    assert.ok(html.includes(rangoConfirmado));
    assert.doesNotMatch(html, /\(Santiago\)|Rango 24h|SANTA_JUANA|LOS_CIPRESES/);
    assert.deepEqual([...html.matchAll(/<h3\b[^>]*>(Santa Juana|PCC|Los Cipreses)<\/h3>/g)].map((m) => m[1]),
      ["Santa Juana", "PCC", "Los Cipreses"]);
    assert.match(html, /Centro histórico \(inactivo\)/);
    assert.match(html, /<h5\b[^>]*>Oxígeno<\/h5>/);
    assert.match(html, />Bajo caudal<\/p>/);
    assert.match(html, /Área: Captación/);
    assert.match(html, /Valor medido<\/span>5\.2 mg\/L/);
    assert.match(html, /<li data-tono="abierto"[^>]*>[\s\S]*?En curso/);
    assert.match(html, /<strong>Duración: 1h 5m<\/strong>/);
  }
  assert.ok(pdf.includes(tituloExportado));
  assert.doesNotMatch(pdf, /<(?:a|button|nav)\b/);
});

test("PDF: el rango confirmado tiene su propia píldora", () => {
  const { ReporteImpresion } = moduleLoader({ "next/link": enlace })("src/components/reportes/reporte-contenido.tsx");
  const html = renderToStaticMarkup(createElement(ReporteImpresion, { data: datosFormato() }));
  const clase = [...html.matchAll(/<(?:p|span|div)\b[^>]*class="([^"]+)"[^>]*>([^<]+)<\/(?:p|span|div)>/g)]
    .find(([, , texto]) => texto === rangoConfirmado)?.[1] ?? "";
  assert.match(clase, /(?:^|\s)reporte-pill(?:\s|$)/);
});

test("Consolidado: KPI, filtros y estados dependen de eventos, fin nulo y novedades recortadas", () => {
  const { pisciculturas } = datosSeis();
  const valores = [6, 3, 3, 2];
  assert.deepEqual(resumenCentrosReporte(pisciculturas), { centros: 6, activos: 3, conIncidencias: 3, sinFallas: 3, novedades: 2 });
  assert.deepEqual(indicadoresReporte(pisciculturas).map(({ valor }) => valor), valores);
  assert.deepEqual(indicadoresReporte([]).map(({ valor }) => valor), [0, 0, 0, 0]);
  for (const [filtro, seleccion] of [["all", nombres], ["alert", nombres.slice(0, 3)], ["ok", nombres.slice(3)]]) {
    assert.deepEqual(pisciculturas.filter((item) => coincideFiltroReporte(item, filtro)).map(({ nombre }) => nombre), seleccion);
  }
  assert.deepEqual(pisciculturas.map((item) => estadoCentroReporte(item).estado),
    ["abierto", "cerrado", "abierto", "sinFallas", "sinFallas", "sinFallas"]);
  assert.equal(estadoCentroReporte(pisciculturas[0], true).etiqueta, "2 Incidencias activas");
  assert.equal(estadoCentroReporte(pisciculturas[2], true).etiqueta, "1 Incidencia activa");
  assert.equal(estadoCentroReporte(pisciculturas[1]).etiqueta, "1 Finalizada");
  assert.equal(estadoCentroReporte({ eventos: Array(2).fill(pisciculturas[1].eventos[0]) }).etiqueta, "2 Finalizadas");
});

test("Web y print: el estado y la duración total se distinguen del corte; datos técnicos e históricos", () => {
  const { ReporteEventoTarjeta } = moduleLoader({ "next/link": enlace })("src/components/reportes/reporte-contenido.tsx");
  for (const [fin, finVisible, total] of [[null, "En curso", null], ["2026-12-02T04:15:00Z", "02/12/2026 01:15", "1h 30m"],
    ["2026-12-03T11:45:00Z", "03/12/2026 08:45", "33h 0m"], ["2026-12-03T12:45:00Z", "03/12/2026 09:45", "34h 0m"]]) {
    const actual = { ...eventoCompleto, fin, tipo: "Falla" };
    const estado = fin === null ? "En curso" : "Finalizado";
    const tono = fin === null ? "abierto" : "cerrado";
    const visual = detalleVisualReporte(actual);
    assert.deepEqual([visual.estado, visual.estadoVisual, visual.corte, visual.total, visual.parametro, visual.valor],
      [estado, tono, "Duración: 1h 5m", total, "Oxígeno", "5.2 mg/L"]);
    const tecnicos = Object.fromEntries(camposTecnicosReporte(actual));
    assert.equal(tecnicos.Fin, finVisible);
    assert.equal(tecnicos["Motivo / Sub-motivo"], "Motivo histórico (inactivo) / Bajo caudal");
    assert.equal(tecnicos.Parámetro, "Oxígeno (mg/L)");
    for (const imprimir of [false, true]) {
      const html = renderToStaticMarkup(createElement(ReporteEventoTarjeta, { evento: actual, imprimir }));
      assert.ok(html.includes(`data-tono="${tono}"`) && html.includes(`>${estado}</span>`));
      assert.match(html, /<strong>Duración: 1h 5m<\/strong>/);
      if (total) assert.ok(html.includes(`Duración total: ${total}`) && html.includes(finVisible));
      else assert.doesNotMatch(html, /Duración total:|>Fin<\/dt>/);
    }
  }
});

test("Editor: ambos cambios de hora son borrador hasta blur; blur guarda solo el último valor", async (t) => {
  const modulePath = "src/components/reportes/reporte-editor.tsx";
  for (const [label, campo] of [["Hora de inicio", "horaInicio"], ["Hora de cierre", "horaFin"]]) await t.test(label, async () => {
    const data = datos(rev(1));
    const entradas = [];
    const cola = crearColaReporte(fecha, lectura("editor", data), async (input) => {
      entradas.push(input);
      return okCabecera(datos(rev(2), input.patch));
    }, async () => lectura("refresco", datos(rev(2), { [campo]: "08:45" })));
    const { ReporteEditor } = moduleLoader({
      react: { ...React, useRef: (value) => ({ current: value }), useState: (value) => [value, () => {}] },
      "next/link": enlace,
      "./use-reporte": { useReporte: () => ({ cola, estado: cola.snapshot(), ocupado: false, ir() {} }) },
    })(modulePath);
    const cabecera = encontrar(ReporteEditor({ fecha, lectura: lectura("editor", data) }),
      ({ type, props }) => typeof type === "function" && props.data === data && typeof props.ir === "function");
    assert.ok(cabecera, "No se encontró la cabecera del editor");
    const control = encontrar(cabecera.type(cabecera.props), ({ type, props }) =>
      type === "label" && Array.isArray(props.children) && props.children.includes(label)).props.children
      .find((node) => isValidElement(node) && node.props.type === "time");
    control.props.onChange({ currentTarget: { value: "08:40" } });
    await paso();
    control.props.onChange({ currentTarget: { value: "08:45" } });
    await paso();
    assert.deepEqual(entradas, [], "Cambiar la hora no debe enviar antes de perder foco");
    assert.equal(typeof control.props.onBlur, "function");
    control.props.onBlur({ currentTarget: { value: "08:45" } });
    await paso();
    assert.deepEqual(entradas, [{ fechaEmision: fecha, expectedUpdatedAt: rev(1), patch: { [campo]: "08:45" } }]);
  });
});

test("Novedades: formato y selección en texto plano; SSR escapa HTML y agrupa viñetas", () => {
  assert.deepEqual(editarFormatoNovedades("xácido!", 1, 6, "negrita"),
    { texto: "x**ácido**!", inicio: 1, fin: 10 });
  const insercion = editarFormatoNovedades("x", 1, 1, "negrita");
  assert.deepEqual(insercion, { texto: "x**texto**", inicio: 3, fin: 8 });
  assert.equal(insercion.texto.slice(insercion.inicio, insercion.fin), "texto");
  assert.deepEqual(editarFormatoNovedades("uno\n\nfin", 0, 8, "negrita"),
    { texto: "**uno**\n\n**fin**", inicio: 0, fin: 16 });
  const lista = editarFormatoNovedades("fuera\nuno\n- dos\nfinal", 7, 15, "vineta");
  assert.deepEqual(lista, { texto: "fuera\n- uno\n- dos\nfinal", inicio: 6, fin: 17 });
  const { NovedadesFormateadas } = moduleLoader({ "next/link": enlace })("src/components/reportes/reporte-contenido.tsx");
  const texto = "**Aviso** <b> & <script>\n\n- uno\n- **dos**\nlinea **incompleta";
  const html = renderToStaticMarkup(createElement(NovedadesFormateadas, { texto }));
  assert.match(html, /<strong>Aviso<\/strong> &lt;b&gt; &amp; &lt;script&gt;/);
  assert.doesNotMatch(html, /<script>|<b>/);
  assert.match(html, /<p><br\/><\/p><ul[^>]*><li>uno<\/li><li><strong>dos<\/strong><\/li><\/ul>/);
  assert.match(html, /linea \*\*incompleta/);
  assert.match(renderToStaticMarkup(createElement(NovedadesFormateadas, { texto: null })), /<p>—<\/p>/);
});

test("Evento: el enlace abre edición externa del original por fecha de inicio en Santiago; impresión sin enlaces", () => {
  for (const [inicio, dia] of [["2026-12-02T02:45:00.000Z", "2026-12-01"],
    ["2026-07-01T03:30:00.000Z", "2026-06-30"], ["2026-04-05T03:30:00.000Z", "2026-04-04"]]) {
    const actual = { ...evento, inicio };
    const url = new URL(editarEventoHref(actual), "http://localhost");
    assert.equal(url.pathname, "/eventos");
    assert.equal(url.hash, "");
    const params = Object.fromEntries(url.searchParams);
    assert.deepEqual(params, { vista: "tarjetas", pisciculturaId: a, dia, detalle: eventoId, accion: "editar" });
    const parsed = parseEventoSearch(params);
    assert.deepEqual(parsed.errors, {});
    assert.deepEqual(parsed.panel, { mode: "editar", id: eventoId });
    assert.ok(parsed.data.desde <= new Date(inicio) && new Date(inicio) < parsed.data.hasta);
  }
  const { ReporteEventoTarjeta, ReporteImpresion } = moduleLoader({ "next/link": enlace })(
    "src/components/reportes/reporte-contenido.tsx");
  const html = renderToStaticMarkup(createElement(ReporteEventoTarjeta, { evento }));
  assert.match(html, /Editar en Eventos/);
  assert.match(html, /01\/12\/2026 23:45/);
  assert.match(html, /<strong>Duración: 1h 5m<\/strong>/);
  assert.doesNotMatch(html, /<(?:form|input|button)\b/);
  const data = datos();
  data.pisciculturas[0].eventos = [evento];
  const print = renderToStaticMarkup(createElement(ReporteImpresion, { data }));
  assert.match(print, /reporte-solo-impresion/);
  assert.match(print, /Observación única/);
  assert.doesNotMatch(print, /<(?:a|button|nav)\b/);
});

test("Cola: coalescing por destino, limpieza, cambios en vuelo y revisiones globales estrictamente seriales", async () => {
  const llamadas = [];
  const cola = crearColaReporte(fecha, lectura("inicial", datos(rev(0))), (input) => {
    const gate = Promise.withResolvers();
    llamadas.push({ input, ...gate });
    return gate.promise;
  }, async () => assert.fail("No debe releer por guardados normales"));
  cola.editar({ campo: "responsables", slot: 1, valor: "Jairo Rain" }, true);
  cola.editar(edicion(a, "novedades", "borrador anterior"));
  cola.editar(edicion(a, "novedades", "  **Óptimo**\n- revisar  "));
  cola.editar(edicion(a, "tarde", " "));
  cola.editar(edicion(b, "noche", "Otra piscicultura"));
  const vaciado = cola.vaciar();
  await paso();
  assert.deepEqual(llamadas.map(({ input }) => input), [
    { fechaEmision: fecha, expectedUpdatedAt: rev(0), patch: { responsables: ["", "Jairo Rain", ""] } },
  ]);
  // Una lectura incidental con otra revisión no puede rebasar los borradores en vuelo.
  cola.observar(lectura("incidental", datos(rev(8))));
  llamadas[0].resolve(okCabecera(datos(rev(1), { responsables: ["", "Jairo Rain", ""] })));
  await paso();
  assert.equal(llamadas.length, 2);
  const entradaA = { fechaEmision: fecha, expectedUpdatedAt: rev(1), pisciculturaId: a,
    patch: { novedades: "**Óptimo**\n- revisar", tarde: null } };
  assert.deepEqual(llamadas[1].input, entradaA);
  const nueva = edicion(a, "novedades", "Cambio mientras A guarda");
  cola.editar(nueva);
  await paso();
  assert.equal(llamadas.length, 2);
  llamadas[1].resolve(okDetalle(a, rev(2), entradaA.patch));
  await paso();
  assert.equal(valorBorrador(cola.snapshot(), nueva), nueva.valor);
  assert.equal(llamadas.length, 3);
  assert.deepEqual(llamadas[2].input, { fechaEmision: fecha, expectedUpdatedAt: rev(2), pisciculturaId: b,
    patch: { noche: "Otra piscicultura" } });
  llamadas[2].resolve(okDetalle(b, rev(3), llamadas[2].input.patch));
  assert.equal(await vaciado, null, "El nuevo borrador todavía no está listo");
  cola.blur(nueva);
  const segundo = cola.vaciar();
  await paso();
  assert.equal(llamadas.length, 4);
  assert.deepEqual(llamadas[3].input, { fechaEmision: fecha, expectedUpdatedAt: rev(3), pisciculturaId: a,
    patch: { novedades: nueva.valor } });
  llamadas[3].resolve(okDetalle(a, rev(4), llamadas[3].input.patch));
  assert.equal((await segundo).cabecera.updatedAt, rev(4));
  assert.equal(cola.snapshot().borradores.size, 0);
});

test("Cola: alta desde null y warning obligan a releer, sin reenviar y conservando la revisión en un no-op", async () => {
  const entradas = [];
  const gate = Promise.withResolvers();
  const creada = datos(rev(1), { responsables: ["Camilo Moraga", "", ""] });
  creada.pisciculturas[0] = centro(a, "Santa Juana", { id: "detalle-a", tarde: "Tarde confirmada" });
  let lecturas = 0;
  const cola = crearColaReporte(fecha, lectura("sin-fila", datos()), async (input) => {
    entradas.push(input);
    if (entradas.length === 1) return okDetalle(a, rev(1), input.patch);
    if (entradas.length === 2) return okCabecera(creada, false);
    return okDetalle(b, rev(2), input.patch);
  }, async () => { lecturas++; return gate.promise; });
  cola.editar(edicion(a, "tarde", "Tarde confirmada"));
  cola.editar({ campo: "responsables", slot: 0, valor: "Camilo Moraga" });
  cola.editar(edicion(b, "noche", "Otro turno"));
  const vaciado = cola.vaciar();
  await paso();
  assert.equal(lecturas, 1);
  assert.deepEqual(entradas.map((input) => input.expectedUpdatedAt), [null]);
  gate.resolve(lectura("alta", creada));
  assert.equal((await vaciado).cabecera.updatedAt, rev(2));
  assert.deepEqual(entradas.map((input) => input.expectedUpdatedAt), [null, rev(1), rev(1)]);

  const siguiente = Promise.withResolvers();
  const confirmada = datos(rev(3), { responsables: ["Camilo Moraga", "", ""] });
  const advertencia = { code: "REVALIDATION_FAILED", rutas: ["/reportes"], message: "Guardado sin revalidar" };
  const llamadas = [];
  const conAviso = crearColaReporte(fecha, lectura("previa", datos(rev(2))), async (input) => {
    llamadas.push(input);
    return llamadas.length === 1 ? okCabecera(confirmada, true, { advertencia }) : okDetalle(b, rev(4), input.patch);
  }, () => siguiente.promise);
  conAviso.editar({ campo: "responsables", slot: 0, valor: "Camilo Moraga" });
  conAviso.editar(edicion(b, "tarde", "Pendiente"));
  const fin = conAviso.vaciar();
  await paso();
  assert.equal(conAviso.snapshot().refrescando, true);
  assert.equal(conAviso.snapshot().guardado, rev(3));
  assert.equal(llamadas.length, 1);
  siguiente.resolve(lectura("tras-aviso", confirmada));
  assert.equal((await fin).cabecera.updatedAt, rev(4));
  assert.deepEqual(llamadas.map((input) => input.expectedUpdatedAt), [rev(2), rev(3)]);
});

test("Cola: cambios de horario no habilitan exportación hasta cargar eventos del período confirmado", async () => {
  const gate = Promise.withResolvers();
  const nueva = datos(rev(2), { horaFin: "08:30" });
  const cola = crearColaReporte(fecha, lectura("anterior", datos(rev(1))),
    async () => okCabecera(nueva), () => gate.promise);
  cola.editar({ campo: "horaFin", valor: "08:30" });
  let confirmada = false;
  const listo = cola.vaciar().then((value) => { confirmada = true; return value; });
  await paso();
  assert.equal(confirmada, false);
  assert.equal(cola.snapshot().refrescando, true);
  const completa = { ...nueva, pisciculturas: [centro(a, "Santa Juana", { eventos: [evento] })] };
  gate.resolve(lectura("periodo-nuevo", completa));
  assert.equal(await listo, completa);
});

test("Cola: error concluyente conserva el borrador; conflicto requiere recarga y decisión aun con la misma revisión", async () => {
  for (const [code, tipo] of [["VALIDATION", "reintento"], ["CONFLICT", "conflicto"]]) {
    const inputs = [];
    const data = datos(rev(1));
    const cola = crearColaReporte(fecha, lectura("inicial", data), async (input) => {
      inputs.push(input);
      return inputs.length === 1 ? { ok: false, code, message: "Guardado detenido" }
        : okDetalle(input.pisciculturaId, rev(inputs.length), input.patch);
    }, async () => lectura("lectura-nueva", data));
    const cambio = edicion(a, "noche", "Primer centro");
    cola.editar(cambio);
    cola.editar(edicion(b, "tarde", "Segundo centro"));
    assert.equal(await cola.vaciar(), null);
    assert.equal(cola.snapshot().fallo.tipo, tipo);
    assert.equal(cola.snapshot().fallo.mensaje, "Guardado detenido");
    assert.equal(cola.snapshot().data.cabecera.updatedAt, rev(1));
    assert.equal(valorBorrador(cola.snapshot(), cambio), cambio.valor);
    assert.equal(inputs.length, 1);
    if (code === "CONFLICT") {
      cola.reintentar();
      await paso();
      assert.equal(inputs.length, 1, "No se reintenta antes de recargar");
      await cola.recargar();
      assert.equal(cola.snapshot().fallo.tipo, "revision");
      assert.equal(await cola.vaciar(), null);
      assert.equal(inputs.length, 1, "Leer una revisión no equivale a aceptar el reenvío");
    }
    cola.reintentar();
    assert.equal((await cola.vaciar()).cabecera.updatedAt, rev(3));
    assert.deepEqual(inputs.map((input) => [input.pisciculturaId, input.expectedUpdatedAt]),
      [[a, rev(1)], [a, rev(1)], [b, rev(2)]]);
  }
});

test("Cola: rechazo de transporte no se reenvía tras comprobar que se persistió; relectura fallida conserva borradores", async () => {
  const previo = datos(rev(1));
  const persistido = datos(rev(2));
  persistido.pisciculturas[0] = centro(a, "Santa Juana", { id: "detalle-a", novedades: "Primer envío" });
  const lecturas = [null, lectura("misma-vista", previo), lectura("vieja", datos(rev(0))), lectura("fresca", persistido)];
  const inputs = [];
  const cola = crearColaReporte(fecha, lectura("misma-vista", previo), async (input) => {
    inputs.push(input);
    throw new Error("Transporte interrumpido");
  }, async () => lecturas.shift());
  const cambio = edicion(a, "novedades", "Primer envío");
  cola.editar(cambio);
  assert.equal(await cola.vaciar(), null);
  assert.equal(cola.snapshot().fallo.tipo, "incierto");
  cola.reintentar();
  for (let i = 0; i < 3; i++) {
    await cola.recargar();
    assert.equal(cola.snapshot().fallo.tipo, "incierto");
    assert.equal(valorBorrador(cola.snapshot(), cambio), cambio.valor);
    assert.equal(inputs.length, 1);
  }
  await cola.recargar();
  assert.equal(cola.snapshot().fallo, undefined);
  assert.equal(cola.snapshot().borradores.size, 0);
  assert.equal(cola.snapshot().guardado, rev(2));
  assert.equal(inputs.length, 1);
});

test("Cola: UNAVAILABLE requiere comparar; una revisión ajena no se pisa y descartar no envía", async () => {
  for (const nuevaRevision of [rev(1), rev(2)]) {
    const inputs = [];
    const cola = crearColaReporte(fecha, lectura("inicio", datos(rev(1))), async (input) => {
      inputs.push(input);
      return { ok: false, code: "UNAVAILABLE", message: "No disponible" };
    }, async () => lectura("nueva", datos(nuevaRevision)));
    cola.editar(edicion(a, "tarde", "No figura en lectura"));
    assert.equal(await cola.vaciar(), null);
    assert.equal(cola.snapshot().fallo.tipo, "incierto");
    await cola.recargar();
    assert.equal(cola.snapshot().fallo.tipo, nuevaRevision === rev(1) ? "reintento" : "revision");
    assert.equal(await cola.vaciar(), null);
    assert.equal(inputs.length, 1);
    cola.descartar();
    assert.equal((await cola.vaciar()).cabecera.updatedAt, nuevaRevision);
    assert.equal(inputs.length, 1);
  }
});

test("Read-back: coincide por fecha, destino, fila y patch completo, con NULL y responsables posicionales", () => {
  const data = datos(rev(2), { responsables: [" Ana ", "", "Luis"] });
  const cab = { fechaEmision: fecha, expectedUpdatedAt: rev(1), patch: { responsables: ["Ana", "", "Luis"], horaFin: "07:30" } };
  assert.equal(reporteCoincideConEnvio(data, cab), true);
  assert.equal(reporteCoincideConEnvio(data, { ...cab, fechaEmision: "2026-12-01" }), false);
  assert.equal(reporteCoincideConEnvio(datos(), cab), false);
  assert.equal(reporteCoincideConEnvio(data, { ...cab, patch: { responsables: ["Ana", "Luis", ""] } }), false);
  assert.equal(reporteCoincideConEnvio(data, { ...cab, patch: { ...cab.patch, horaFin: "08:30" } }), false);
  const det = { fechaEmision: fecha, expectedUpdatedAt: rev(1), pisciculturaId: a, patch: { tarde: null } };
  assert.equal(reporteCoincideConEnvio(data, det), false, "No basta que una fila inexistente se vea vacía");
  data.pisciculturas[0] = centro(a, "Santa Juana", { id: "detalle-a", novedades: "- nota" });
  assert.equal(reporteCoincideConEnvio(data, det), true);
  assert.equal(reporteCoincideConEnvio(data, { ...det, pisciculturaId: b }), false);
  assert.equal(reporteCoincideConEnvio(data, { ...det, patch: { tarde: "" } }), false);
  assert.equal(reporteCoincideConEnvio(data, { ...det, patch: { tarde: null, novedades: "otra" } }), false);
});

function globalMock(t, nombre, valor) {
  const previo = Object.getOwnPropertyDescriptor(globalThis, nombre);
  Object.defineProperty(globalThis, nombre, { configurable: true, value: valor });
  t.after(() => previo ? Object.defineProperty(globalThis, nombre, previo) : delete globalThis[nombre]);
}

function canvasMock(t, { contexto = true, conBlob = true } = {}) {
  const creaciones = [];
  const png = new Blob(["PNG simulado"], { type: "image/png" });
  globalMock(t, "document", { createElement(tipo) {
    assert.equal(tipo, "canvas");
      const rects = [], textos = [], escalas = [], mimes = [], fondos = [], bordes = [];
      let recorrido;
      const ctx = {
        font: "",
        measureText: (texto) => ({ width: [...texto].length * 8 }),
        scale: (...args) => escalas.push(args),
        fillRect(...args) { rects.push(args); fondos.push({ args, color: this.fillStyle }); },
        strokeRect(...args) { bordes.push({ args, color: this.strokeStyle }); },
        beginPath() { recorrido = undefined; },
        closePath() {},
        moveTo() {},
        lineTo() {},
        roundRect(x, y, w, h, radio) { recorrido = { args: [x, y, w, h], radio }; },
        fill() { if (recorrido) fondos.push({ ...recorrido, color: this.fillStyle }); },
        stroke() { if (recorrido) bordes.push({ ...recorrido, color: this.strokeStyle }); },
        fillText(texto, x, y) { textos.push({ texto, x, y, font: this.font, color: this.fillStyle }); },
    };
    const canvas = {
      getContext: (tipo) => { assert.equal(tipo, "2d"); return contexto ? ctx : null; },
      toBlob: (cb, mime) => { mimes.push(mime); cb(conBlob ? png : null); },
    };
    creaciones.push({ canvas, rects, textos, escalas, mimes, fondos, bordes });
    return canvas;
  } });
  return { creaciones, png };
}

test("Canvas: General 2× con seis centros en dos columnas y seis Individuales 2× sin otros centros", async (t) => {
  const { creaciones, png } = canvasMock(t);
  const corto = datosSeis();
  corto.cabecera.responsables = ["Camilo Moraga", "", "Jairo Rain"];
  corto.pisciculturas[0].cabana = "Permanencia QA";
  corto.pisciculturas[0].tarde = "Tarde QA";
  corto.pisciculturas[0].noche = "Noche QA";
  corto.pisciculturas[0].novedades = "- **Negrita**\nLínea corta";
  const largo = structuredClone(corto);
  largo.pisciculturas[0].novedades = `- **Negrita**\n${"Á".repeat(3600)}\nÚltima línea`;
  largo.pisciculturas[0].eventos.at(-1).observacion = `${"É".repeat(1500)}\nÚltimo comentario`;
  assert.equal(await generarReportePng(corto), png);
  assert.equal(await generarReportePng(largo), png);
  for (const { pisciculturaId } of largo.pisciculturas) assert.equal(await generarReportePng(largo, pisciculturaId), png);
  assert.equal(await generarReportePng({ ...corto, pisciculturas: [] }), png);
  for (const { canvas, rects, textos, escalas, mimes } of creaciones) {
    const [x, y, w, h] = rects[0];
    assert.deepEqual([x, y], [0, 0]);
    assert.deepEqual([canvas.width, canvas.height], [w * 2, h * 2]);
    assert.deepEqual(escalas, [[2, 2]]);
    assert.deepEqual(mimes, ["image/png"]);
    assert.ok(rects.every(([x, y, w1, h1]) => x >= 0 && y >= 0 && w1 > 0 && h1 > 0 && x + w1 <= w && y + h1 <= h));
    assert.ok(textos.every(({ texto, x, y, font }) => x >= 0 && y >= 0 &&
      x + [...texto].length * 8 <= w && y + Number(font.match(/ (\d+)px/)[1]) <= h));
  }
  const [base, extendido, ...resto] = creaciones;
  const vacio = resto.pop();
  const [individual] = resto;
  assert.ok(extendido.canvas.height > base.canvas.height);
  const buscar = (m, texto) => m.textos.find((x) => x.texto === texto);
  for (const captura of [extendido, ...resto]) {
    const literal = captura.textos.map(({ texto }) => texto).join(" ");
    for (const etiqueta of [tituloExportado, "Emisión: 03/12/2026", rangoConfirmado, "Responsables"]) {
      assert.ok(literal.toLowerCase().includes(etiqueta.toLowerCase()), etiqueta);
    }
    assert.doesNotMatch(literal, /\(Santiago\)|Rango 24h|SANTA_JUANA|RAHUE|TRAFUN|LIQUINE|LOS_CIPRESES/);
    assert.match(buscar(captura, rangoConfirmado).font, /^700 /);
    const turnos = ["PERMANENCIA", "TARDE", "NOCHE"].map((label) => buscar(captura, label));
    assert.ok(turnos.every(Boolean));
    assert.ok(turnos.every(({ y }) => y === turnos[0].y));
    assert.ok(turnos[0].x < turnos[1].x && turnos[1].x < turnos[2].x);
    assert.match(literal.replace(/\s+/gu, " "), /RESP\. 1 · TARDE.*RESP\. 2 · NOCHE.*RESP\. 3 · ENCARGADO DE MONITOREO/iu);
    assert.ok(buscar(captura, "Sin asignar"), "Marca el hueco en responsables");
    assert.doesNotMatch(literal, /Editar en Eventos|Descargar PNG|Copiar PNG/);
  }
  for (const captura of [extendido, individual]) {
    for (const label of ["Fallas y Alarmas (3)", "Duración: 1h 5m", "Bajo caudal", "Área: Captación",
      "VALOR MEDIDO", "5.2 mg/L", "Observación única", "Último comentario", "01/12/2026 23:45"]) {
      assert.ok(buscar(captura, label), label);
    }
    for (const [estado, color] of [["En curso", "#FFF7ED"], ["Finalizado", "#ECFDF5"]]) {
      const rotulo = captura.textos.find(({ texto }) => texto.endsWith(estado));
      assert.ok(rotulo, estado);
      assert.ok(captura.fondos.some((fondo) => fondo.color === color && contieneTexto(fondo.args, rotulo)),
        `Fondo de tarjeta de evento ${estado}: ${color}`);
    }
    assert.equal(captura.textos.filter(({ texto }) => /^É+$/u.test(texto)).map(({ texto }) => texto).join("").length, 1500);
  }
  assert.ok(extendido.textos.some(({ texto, font }) => texto === "Sin asignar" && font.startsWith("italic ")),
    "Los turnos sin datos de otros centros se dibujan en cursiva");
  assert.ok(buscar(extendido, "Camilo Moraga").x < buscar(extendido, "Jairo Rain").x);
  for (const etiqueta of ["MOTIVO / SUB-MOTIVO", "EQUIPO / CATEGORÍA", "CONDICIÓN", "N° OCURRENCIAS"]) {
    assert.ok(buscar(individual, etiqueta), `Falta el campo PNG ${etiqueta}`);
    assert.ok(!buscar(extendido, etiqueta), `Campo de detalle en PNG general: ${etiqueta}`);
  }
  for (const etiqueta of ["INICIO", "PERSONAL ATIENDE", "ESTANQUES", "PARÁMETRO"]) assert.ok(buscar(extendido, etiqueta));
  assert.ok(buscar(individual, "FIN"));
  assert.ok(buscar(individual, "En curso"), "Fin técnico de eventos activos");
  assert.ok(buscar(individual, "03/12/2026 08:45"));
  const titulos = extendido.textos.filter(({ texto }) => nombres.includes(texto));
  assert.deepEqual(titulos.map(({ texto }) => texto), nombres);
  for (let i = 0; i < titulos.length; i += 2) {
    assert.equal(titulos[i].y, titulos[i + 1].y);
    assert.equal(titulos[i].x, titulos[0].x);
    assert.equal(titulos[i + 1].x, titulos[1].x);
    assert.ok(titulos[i + 1].x > titulos[i].x);
    if (i) assert.ok(titulos[i].y > titulos[i - 2].y);
  }
  assert.ok(buscar(extendido, "Última línea").y < buscar(extendido, "Último comentario").y);
  assert.ok(buscar(extendido, "Último comentario").y < titulos[2].y, "La fila siguiente empieza bajo el centro más alto");
  for (const [i, captura] of resto.entries()) {
    assert.deepEqual(captura.textos.filter(({ texto }) => nombres.includes(texto)).map(({ texto }) => texto), [nombres[i]]);
    assert.ok(captura.canvas.width < extendido.canvas.width);
  }
  const valores = ["Centros", "Incidencias activas", "Centros sin fallas", "Novedades"].map((label) => {
    const titulo = buscar(extendido, label);
    assert.ok(titulo, label);
    return extendido.textos.find(({ texto, x, y }) => /^\d+$/.test(texto) && x === titulo.x && y > titulo.y).texto;
  });
  assert.deepEqual(valores, ["6", "3", "3", "2"]);
  assert.match(buscar(extendido, "Negrita").font, /^700 /);
  assert.ok(buscar(extendido, "•"));
  assert.equal(extendido.textos.filter(({ texto }) => /^Á+$/u.test(texto)).map(({ texto }) => texto).join("").length, 3600);
  assert.ok(buscar(extendido, "Centro histórico (inactivo)"));
  assert.ok(buscar(vacio, "No hay pisciculturas para este período."));
  assert.equal(nombreReportePng(fecha), `reporte-control-total-${fecha}.png`);
  assert.deepEqual(largo.pisciculturas.map((item) => nombreReportePng(fecha, item)),
    ["santa-juana", "rahue", "pcc", "trafun", "liquine", "los-cipreses"].map((slug) => `reporte-${slug}-${fecha}.png`));
  assert.equal(nombreReportePng(fecha, { nombre: "Liquiñe" }), `reporte-liquine-${fecha}.png`);
});

function contieneTexto([rx, ry, rw, rh], { x, y, texto, font }) {
  const alto = Number(font.match(/ (\d+)px/)[1]);
  return rx < x && x + [...texto].length * 8 < rx + rw && ry < y && y + alto < ry + rh;
}

test("Editor: clics de filtro cambian solo la pantalla; PNG y PDF consumen todos los centros confirmados", async (t) => {
  const { creaciones, png } = canvasMock(t);
  const data = datosSeis();
  const confirmados = structuredClone(data);
  confirmados.pisciculturas[5].novedades = "Confirmado para exportar";
  const lect = lectura("editor", data);
  const inesperado = () => assert.fail("Filtrar o exportar una lectura lista no debe editar, navegar ni recargar");
  const cola = crearColaReporte(fecha, lect, inesperado, inesperado);
  const slots = [];
  let cursor = 0;
  const slot = (inicial) => {
    const i = cursor++;
    if (!(i in slots)) slots[i] = inicial;
    return [slots[i], (valor) => { slots[i] = valor; }];
  };
  const entregados = [], impresiones = [];
  let confirmaciones = 0;
  const { ReporteEditor } = moduleLoader({
    react: { ...React, useState: slot, useRef: (current) => slot({ current })[0] },
    "react-dom": { flushSync: (fn) => fn() },
    "next/link": enlace,
    "./use-reporte": { useReporte: () => ({
      cola, estado: cola.snapshot(), ocupado: false, ir: inesperado,
      usarConfirmado: async (fn) => { confirmaciones++; return fn(confirmados); },
    }) },
    "@/lib/reportes/export-png": { generarReportePng, nombreReportePng, entregarReportePng: async (archivo, copiar) => {
      entregados.push({ ...await archivo, copiar });
      return copiar ? "copiado" : "descargado";
    } },
  })("src/components/reportes/reporte-editor.tsx");
  const arbol = () => { cursor = 0; return ReporteEditor({ fecha, lectura: lect }); };
  globalMock(t, "window", { print: () => {
    const impresion = encontrar(arbol(), ({ type, props }) =>
      typeof type === "function" && props.data === confirmados && !props.editor);
    assert.ok(impresion, "La impresión usa la lectura devuelta por usarConfirmado");
    impresiones.push(renderToStaticMarkup(impresion));
  } });
  const boton = (vista, etiqueta) => encontrar(vista, ({ type, props }) => {
    if (type !== "button") return false;
    const texto = [props.children].flat().filter((parte) => typeof parte === "string").join("");
    return texto === etiqueta || texto === `${etiqueta} ()`;
  });
  const nombresEn = (html) => [...html.matchAll(/<h3\b[^>]*>([^<]+)<\/h3>/g)].map(([, nombre]) => nombre);
  const tonosEn = (html) => [...html.matchAll(/<article\b[^>]*data-tono="([^"]+)"/g)].map(([, tono]) => tono);
  const tonos = ["abierto", "cerrado", "abierto", "sinFallas", "sinFallas", "sinFallas"];
  const kpisEn = (html) => [...html.matchAll(/data-kpi="([^"]+)"[^>]*>[\s\S]*?<dd\b[^>]*>(\d+)<\/dd>/g)]
    .map(([, key, valor]) => [key, Number(valor)]);
  for (const [etiqueta, visibles] of [["Todos", nombres], ["Con incidencias", nombres.slice(0, 3)],
    ["Sin fallas", nombres.slice(3)], ["Todos", nombres]]) {
    boton(arbol(), etiqueta).props.onClick();
    const vista = arbol();
    for (const [otro, conteo] of [["Todos", 6], ["Con incidencias", 3], ["Sin fallas", 3]]) {
      const control = boton(vista, otro);
      assert.equal(control.props["aria-pressed"], otro === etiqueta);
      assert.equal(encontrar(control, ({ type }) => type === "span").props.children, conteo);
    }
    const html = renderToStaticMarkup(vista).split('<div class="reporte-solo-impresion">')[0];
    assert.deepEqual(nombresEn(html), visibles);
    assert.deepEqual(tonosEn(html), visibles.map((nombre) => tonos[nombres.indexOf(nombre)]));
    assert.deepEqual(kpisEn(html), [["centros", 6], ["activos", 3], ["sinFallas", 3], ["novedades", 2]]);
    assert.doesNotMatch(html, /SANTA_JUANA|RAHUE|TRAFUN|LIQUINE|LOS_CIPRESES/);
    assert.equal(confirmaciones, entregados.length + impresiones.length, "Filtrar no pide una nueva confirmación");
    const general = encontrar(vista, ({ props }) => typeof props.exportar === "function" && !props.centro);
    boton(general.type(general.props), "Descargar PNG general").props.onClick();
    await paso();
    boton(arbol(), "Exportar PDF").props.onClick();
    await paso();
    assert.deepEqual(nombresEn(impresiones.at(-1)), nombres);
    assert.deepEqual(tonosEn(impresiones.at(-1)), tonos);
    assert.match(impresiones.at(-1), /Confirmado para exportar/);
    assert.deepEqual(impresiones.at(-1), impresiones[0]);
    assert.deepEqual(creaciones.at(-1).textos, creaciones[0].textos);
    assert.deepEqual(creaciones.at(-1).textos.filter(({ texto }) => nombres.includes(texto)).map(({ texto }) => texto), nombres);
    assert.ok(creaciones.at(-1).textos.some(({ texto }) => texto === "Confirmado para exportar"));
  }
  for (const filtro of ["all", "alert"]) {
    boton(arbol(), filtro === "all" ? "Todos" : "Con incidencias").props.onClick();
    const ficha = encontrar(arbol(), ({ props }) => props.centro?.nombre === nombres[0] && !!props.acciones);
    const { type: Acciones, props } = ficha.props.acciones;
    boton(Acciones(props), "Copiar PNG").props.onClick();
    await paso();
    assert.deepEqual(creaciones.at(-1).textos.filter(({ texto }) => nombres.includes(texto)).map(({ texto }) => texto), [nombres[0]]);
  }
  assert.deepEqual(creaciones.at(-1).textos, creaciones.at(-2).textos);
  assert.deepEqual(entregados, [
    ...Array(4).fill({ blob: png, nombre: `reporte-control-total-${fecha}.png`, copiar: false }),
    ...Array(2).fill({ blob: png, nombre: `reporte-santa-juana-${fecha}.png`, copiar: true }),
  ]);
});

test("Editor: distingue período vacío de filtro sin coincidencias", () => {
  for (const [centros, texto] of [[[], "No hay pisciculturas para este período."],
    [[centro(a, "Santa Juana")], "No hay centros que coincidan con este filtro."]]) {
    const data = { ...datos(), pisciculturas: centros };
    const lect = lectura("vacío", data);
    const cola = crearColaReporte(fecha, lect, () => assert.fail("guardado inesperado"), () => null);
    const { ReporteEditor } = moduleLoader({
      react: { ...React, useState: (inicial) => [inicial === "all" ? "alert" : inicial, () => {}] },
      "next/link": enlace,
      "./use-reporte": { useReporte: () => ({ cola, estado: cola.snapshot(), ocupado: false }) },
    })("src/components/reportes/reporte-editor.tsx");
    const html = renderToStaticMarkup(createElement(ReporteEditor, { fecha, lectura: lect }))
      .split('<div class="reporte-solo-impresion">')[0];
    assert.ok(html.includes(`role="status">${texto}</p>`));
    assert.doesNotMatch(html, /<article\b/);
  }
});

test("PNG general e individual: píldora de rango con fondo propio alrededor del texto", async (t) => {
  const { creaciones } = canvasMock(t);
  const data = datosFormato();
  await generarReportePng(data);
  await generarReportePng(data, a);
  for (const { textos, fondos } of creaciones) {
    const rango = textos.find(({ texto }) => texto === rangoConfirmado);
    assert.ok(rango);
    const fondo = fondos.find(({ args, color, radio }) => radio && color && contieneTexto(args, rango));
    assert.ok(fondo, "El rango necesita un fondo propio con esquinas redondeadas");
  }
});

test("Canvas: falla explícitamente al superar el límite sin codificar", async (t) => {
  const { creaciones } = canvasMock(t);
  const data = datos();
  data.pisciculturas[0].eventos = Array.from({ length: 100 }, () => ({
    ...evento, observacion: "Observación extensa para comprobar que el lienzo no se recorta. ".repeat(15),
  }));
  await assert.rejects(generarReportePng(data), /supera el tamaño/);
  assert.deepEqual(creaciones[0].mimes, []);
  assert.deepEqual(creaciones[0].escalas, []);
});

test("Canvas: centro ausente o Blob nulo no producen archivo", async (t) => {
  canvasMock(t, { conBlob: false });
  await assert.rejects(generarReportePng(datos(), "ausente"), /centro no figura/);
  await assert.rejects(generarReportePng(datos()), /no pudo generar/);
});

test("Canvas: contexto 2D ausente entrega un error", async (t) => {
  canvasMock(t, { contexto: false });
  await assert.rejects(generarReportePng(datos()), /Canvas 2D no disponible/);
});

test("PNG: entrega la promesa al portapapeles durante el gesto y, si se deniega, descarga el mismo archivo", async (t) => {
  let denegar = false;
  let item;
  const efectos = [];
  const blob = new Blob(["PNG simulado"], { type: "image/png" });
  const nombre = nombreReportePng(fecha);
  globalMock(t, "ClipboardItem", class { constructor(datos) { this.datos = datos; } });
  globalMock(t, "navigator", { clipboard: { async write([captura]) {
    item = captura;
    if (denegar) throw new DOMException("Permiso denegado", "NotAllowedError");
    await item.datos["image/png"];
  } } });
  globalMock(t, "document", {
    createElement(tipo) {
      assert.equal(tipo, "a");
      return {
        click() { efectos.push(["click", this.download, this.href]); },
        remove() { efectos.push("remove"); },
      };
    },
    body: { append: () => efectos.push("append") },
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(URL, "createObjectURL", (contenido) => { assert.equal(contenido, blob); return "blob:reporte"; });
  t.mock.method(URL, "revokeObjectURL", (url) => efectos.push(["revoke", url]));
  const gate = Promise.withResolvers();
  const copia = entregarReportePng(gate.promise, true);
  assert.ok(item.datos["image/png"] instanceof Promise);
  gate.resolve({ blob, nombre });
  assert.equal(await copia, "copiado");
  assert.deepEqual(efectos, []);
  denegar = true;
  assert.equal(await entregarReportePng(gate.promise, true), "fallback");
  assert.equal(await item.datos["image/png"], blob);
  assert.deepEqual(efectos, ["append", ["click", nombre, "blob:reporte"], "remove"]);
  t.mock.timers.tick(1000);
  assert.deepEqual(efectos.at(-1), ["revoke", "blob:reporte"]);
});
