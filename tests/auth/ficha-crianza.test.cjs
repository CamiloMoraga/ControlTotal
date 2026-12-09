const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { NextRequest } = require("next/server");
const { unstable_doesMiddlewareMatch } = require("next/experimental/testing/server");
const { moduleLoader } = require("./load-module.cjs");

const endpoint = "/api/parametros/ficha-crianza/csv";
const rutaHandler = "src/app/api/parametros/ficha-crianza/csv/route.ts";
const origen = "http://localhost:3000";
const fechas = ["2025-12-29", "2025-12-30", "2025-12-31", "2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"];
// En UTC es lunes; en Santiago todavía es domingo de la semana anterior.
const emision = new Date("2026-01-05T02:30:00.000Z");
const orden = [
  ["Hatchery", ["Temperatura", "pH", "Oxígeno"]],
  ...["Fry", "Ongrowing", "Smolt 1", "Smolt 2"].map((s) => [s, ["Temperatura", "pH", "Salinidad", "Oxígeno"]]),
];
const load = moduleLoader();
const { calcularSemana } = load("src/lib/parametros-rutina/calculations.ts");
const { ordenarParametrosFicha } = load("src/lib/parametros-rutina/ficha.ts");
const { serializarFichaCrianzaCsv } = load("src/lib/parametros-rutina/export-csv.ts");
const { copiarCapturaFicha, PALETA_FICHA } = load("src/components/parametros/captura-ficha-png.ts");
const tonos = [
  ["#EEF6FF", "#F5FAFF"], ["#ECFDF5", "#F4FDF9"], ["#FFFBEB", "#FFFDF3"],
  ["#F5F3FF", "#F9F8FF"], ["#F5F3FF", "#F9F8FF"],
];

function fichaFixture({ responsable = "Ana", unidad = "°C", conDatos = true } = {}) {
  const medicion = (codigo, valor, punto = "GENERAL") => ({ codigo, valor, punto });
  const muestras = [
    { sistema: "HATCHERY", hora: "00:00", flujoAbierto: null, mediciones: [medicion("TEMP", "-1.25")] },
    { sistema: "HATCHERY", hora: "04:00", flujoAbierto: null, mediciones: [medicion("TEMP", "0")] },
    { sistema: "FRY", hora: "00:00", flujoAbierto: null, mediciones: [medicion("TEMP", "0"), medicion("O2", "6", "F1"), medicion("O2", "8", "F2")] },
    { sistema: "ONGROWING", hora: "00:00", flujoAbierto: true, mediciones: [] },
    { sistema: "ONGROWING", hora: "04:00", flujoAbierto: true, mediciones: [] },
    { sistema: "ONGROWING", hora: "08:00", flujoAbierto: null, mediciones: [medicion("O2", "3", "ESTANQUE_35")] },
  ];
  const dias = fechas.map((fecha, i) => ({
    fecha, tieneJornada: conDatos && i === 0, tieneRegistro: conDatos && i === 0,
    responsable: conDatos && i === 0 ? responsable : null, horasFlujoAbierto: conDatos && i === 0 ? ["00:00", "04:00"] : [],
  }));
  return {
    fechas, dias, lunes: fechas[0], domingo: fechas[6], anterior: "2025-12-22", siguiente: "2026-01-05",
    sistemas: calcularSemana(fechas.map((fecha, i) => ({ fecha, muestras: conDatos && i === 0 ? muestras : [] })))
      .map(({ sistema, parametros }) => ({ sistema, parametros: ordenarParametrosFicha(parametros) })),
    catalogo: [{ codigo: "TEMP", unidad }, { codigo: "PH", unidad: null }], codigosFaltantes: [],
  };
}

test("Ficha SSR: ficha coloreada con cuatro tonos base, cinco grupos separados, 19 filas y siete días", () => {
  assert.deepEqual(PALETA_FICHA, Object.fromEntries(["HATCHERY", "FRY", "ONGROWING", "SMOLT_1", "SMOLT_2"]
    .map((sistema, i) => [sistema, tonos[i]])));
  const { FichaCrianza } = moduleLoader({
    "next/link": ({ prefetch, ...props }) => createElement("a", props),
    "next/navigation": { useRouter: () => ({}) },
  })("src/components/parametros/ficha-crianza.tsx");
  const html = renderToStaticMarkup(createElement(FichaCrianza, {
    ficha: { ...fichaFixture(), centroActivo: true },
    fecha: fechas[0], hoy: fechas[2], fechaInvalida: false, emision: { iso: emision.toISOString(), hora: "23:30" },
  }));
  assert.match(html, /<button\b[^>]*type="button"[^>]*>Copiar captura<\/button>/);
  assert.doesNotMatch(html, /Modo captura/);
  const [, tabla] = html.match(/<table class="ficha-tabla ficha-resumen">([\s\S]*?)<\/table>/);
  const grupos = [...tabla.matchAll(/<tbody\b([^>]*)>([\s\S]*?)<\/tbody>/g)];
  assert.deepEqual(grupos.map(([, , body]) => body.match(/scope="rowgroup"[^>]*>([^<]+)</)[1]),
    orden.map(([nombre]) => nombre));
  assert.deepEqual(grupos.map(([, , body]) => [...body.matchAll(/<tr\b/g)].length), [3, 4, 4, 4, 4]);
  for (const [, , fila] of tabla.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/g)) {
    if (fila.includes('scope="row"')) assert.equal([...fila.matchAll(/<td\b/g)].length, 8); // siete días y promedio
  }
  assert.equal([...tabla.matchAll(/aria-label="Registro diario:/g)].length, 7);
  assert.deepEqual(grupos.map(([, atributos]) => [...atributos.matchAll(/--ficha-grupo(?:-suave)?:(#[^;"]+)/g)]
    .map(([, color]) => color)), tonos);
});

function mockCaptura(t, { denegada = false } = {}) {
  const dibujados = [];
  const fondos = [];
  const descargas = [];
  const transformaciones = [];
  const revocados = [];
  const temporizadores = [];
  const mimetypes = [];
  let completarPNG;
  let item;
  let imagenDescarga;
  let removido = 0;
  const blob = new Blob(["PNG simulado"], { type: "image/png" });
  const contexto = {
    measureText: (texto) => ({ width: texto.length * 8 }),
    fillRect(x, y, w, h) { fondos.push([this.fillStyle, x, y, w, h]); },
    fillText(texto, x, y) { dibujados.push({ texto, x, y }); },
    scale: (...args) => transformaciones.push(args),
  };
  const canvas = {
    getContext: (tipo) => { assert.equal(tipo, "2d"); return contexto; },
    toBlob: (callback, mime) => { mimetypes.push(mime); completarPNG = () => callback(blob); },
  };
  const enlace = {
    click() { descargas.push({ nombre: this.download, href: this.href, oculto: this.hidden }); },
    remove() { removido++; },
  };
  const globales = {
    document: {
      createElement: (tipo) => { assert.ok(["canvas", "a"].includes(tipo)); return tipo === "canvas" ? canvas : enlace; },
      body: { append: (nodo) => assert.equal(nodo, enlace) },
    },
    window: { setTimeout: (callback, delay) => temporizadores.push({ callback, delay }) },
    navigator: { clipboard: { write: async (items) => {
      assert.equal(items.length, 1);
      item = items[0];
      if (denegada) throw new DOMException("Permiso denegado", "NotAllowedError");
      await item.datos["image/png"];
    } } },
    ClipboardItem: class { constructor(datos) { this.datos = datos; } },
  };
  for (const [nombre, valor] of Object.entries(globales)) {
    const previo = Object.getOwnPropertyDescriptor(globalThis, nombre);
    Object.defineProperty(globalThis, nombre, { configurable: true, value: valor });
    t.after(() => previo ? Object.defineProperty(globalThis, nombre, previo) : delete globalThis[nombre]);
  }
  t.mock.method(URL, "createObjectURL", (data) => { imagenDescarga = data; return "blob:captura-qa"; });
  t.mock.method(URL, "revokeObjectURL", (url) => revocados.push(url));
  return { blob, canvas, dibujados, fondos, descargas, transformaciones, revocados, temporizadores, mimetypes,
    png: () => completarPNG(), item: () => item, imagenDescarga: () => imagenDescarga, removido: () => removido };
}

function opcionesCaptura() {
  return { ficha: fichaFixture(), hoy: fechas[0], responsables: ["Ana"], unidadPara: (codigo) => codigo === "TEMP" ? "°C" : null };
}

test("Captura con Canvas/ClipboardItem simulados: PNG 2×, 19 filas de siete días, cero y nulo", async (t) => {
  const mock = mockCaptura(t);
  const resultado = copiarCapturaFicha(opcionesCaptura());
  const datos = mock.item()?.datos;
  // El portapapeles recibe la promesa durante el gesto, antes del callback de Canvas.
  assert.deepEqual(Object.keys(datos ?? {}), ["image/png"]);
  assert.ok(datos["image/png"] instanceof Promise);
  mock.png();
  assert.equal(await resultado, "copiada");
  assert.equal(await datos["image/png"], mock.blob);
  assert.deepEqual(mock.mimetypes, ["image/png"]);
  assert.deepEqual(mock.transformaciones, [[2, 2]]);
  const [, , , ancho, alto] = mock.fondos[0];
  assert.deepEqual([mock.canvas.width, mock.canvas.height], [2 * ancho, 2 * alto]);
  const cabecera = mock.dibujados.find(({ texto }) => texto === "Prom. Semanal").y;
  assert.deepEqual(mock.dibujados.filter(({ y }) => y === cabecera).slice(2, -1).map(({ texto }) => texto),
    ["Lun 29/12 · Hoy", "Mar 30/12", "Mié 31/12", "Jue 01/01", "Vie 02/01", "Sáb 03/01", "Dom 04/01"]);
  const nombres = new Set(orden.flatMap(([, parametros]) => parametros));
  const filas = mock.dibujados.filter(({ texto }) => nombres.has(texto.replace(/ \(°C\)$/, "")));
  assert.deepEqual(filas.map(({ texto }) => texto.replace(/ \(°C\)$/, "")), orden.flatMap(([, parametros]) => parametros));
  const celdas = filas.map(({ x, y }) => mock.dibujados.filter((dato) => dato.y === y && dato.x > x).map(({ texto }) => texto));
  assert.ok(celdas.every((fila) => fila.length === 8));
  assert.deepEqual(celdas[1], Array(8).fill("—"));
  assert.deepEqual(celdas[3], ["0.0", "—", "—", "—", "—", "—", "—", "0.0"]);
  assert.deepEqual(mock.dibujados.filter(({ texto }) => orden.some(([nombre]) => nombre === texto))
    .map(({ texto }) => texto), orden.map(([nombre]) => nombre));
  assert.deepEqual([...new Set(mock.fondos.map(([color]) => color).filter((color) => tonos.flat().includes(color)))],
    [...new Set(tonos.flat())]);
  assert.deepEqual(mock.descargas, []);
});

test("Captura: permiso de portapapeles denegado reutiliza el PNG y descarga con el lunes en el nombre", async (t) => {
  const mock = mockCaptura(t, { denegada: true });
  const resultado = copiarCapturaFicha(opcionesCaptura());
  mock.png();
  assert.equal(await resultado, "descarga-iniciada");
  assert.equal(mock.imagenDescarga(), await mock.item().datos["image/png"]);
  assert.deepEqual(mock.mimetypes, ["image/png"]);
  assert.deepEqual(mock.descargas, [{
    nombre: "ficha-crianza-santa-juana-2025-12-29.png", href: "blob:captura-qa", oculto: true,
  }]);
  assert.equal(mock.removido(), 1);
  assert.equal(mock.temporizadores.length, 1);
  assert.ok(mock.temporizadores[0].delay > 0);
  mock.temporizadores[0].callback();
  assert.deepEqual(mock.revocados, ["blob:captura-qa"]);
});

test("CSV: bytes UTF-8/BOM, separador, CRLF, 19 filas y detalle horario desde valores canónicos", () => {
  const csv = serializarFichaCrianzaCsv(fichaFixture(), emision);
  const bytes = Buffer.from(csv, "utf8");
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.deepEqual([...bytes.subarray(3, 9)], [0x46, 0x69, 0x63, 0x68, 0x61, 0x20]);
  assert.equal(csv.includes("\uFFFD"), false);
  assert.ok(bytes.includes(Buffer.from("Oxígeno", "utf8")));
  assert.ok(csv.endsWith("\r\n"));
  assert.doesNotMatch(csv.replaceAll("\r\n", ""), /[\r\n]/);
  const lineas = csv.slice(1).trimEnd().split("\r\n");
  assert.deepEqual(lineas.slice(0, 7), [
    "Ficha de Crianza", "Piscicultura;Santa Juana", "Lunes;2025-12-29;Domingo;2026-01-04",
    "Fecha de emisión;2026-01-04;America/Santiago", "", "Resumen Semanal",
    "Sistema;Parámetro;Unidad;Lun 29/12;Mar 30/12;Mié 31/12;Jue 01/01;Vie 02/01;Sáb 03/01;Dom 04/01;Promedio Semanal;Días con dato",
  ]);
  const resumen = lineas.slice(7, 26).map((linea) => linea.split(";"));
  assert.deepEqual(resumen.map((celdas) => celdas.slice(0, 2)),
    orden.flatMap(([s, parametros]) => parametros.map((parametro) => [s, parametro])));
  assert.ok(resumen.every((celdas) => celdas.length === 12));
  assert.deepEqual(resumen[0], ["Hatchery", "Temperatura", "°C", "-0.6", "", "", "", "", "", "", "-0.6", "1/7"]);
  assert.deepEqual(resumen[1], ["Hatchery", "pH", "", "", "", "", "", "", "", "", "", "0/7"]);
  assert.deepEqual(resumen[3].slice(3), ["0.0", "", "", "", "", "", "", "0.0", "1/7"]);
  assert.doesNotMatch(csv, /CO2|Carbono/);
  assert.deepEqual(lineas.slice(26, 29), ["", "Detalle Horario Semanal",
    "Fecha;Día;Responsable;Sistema;Hora;Flujo abierto;Parámetro;Unidad;Valor;Puntos medidos"]);
  const detalle = lineas.slice(29);
  const fila = (datos) => `2025-12-29;Lunes;Ana;${datos}`;
  assert.deepEqual(detalle, [
    fila("Hatchery;00:00;;Temperatura;°C;-1.3;1"), fila("Hatchery;04:00;;Temperatura;°C;0.0;1"),
    fila("Fry;00:00;;Temperatura;°C;0.0;1"), fila("Fry;00:00;;Oxígeno;mg/L;7.0;2"),
    fila("Ongrowing;00:00;Sí;Temperatura;°C;0.0;1"), fila("Ongrowing;00:00;Sí;pH;;;0"),
    fila("Ongrowing;00:00;Sí;Salinidad;ppt;;0"), fila("Ongrowing;00:00;Sí;Oxígeno;mg/L;;0"),
    fila("Ongrowing;04:00;Sí;Temperatura;°C;;0"), fila("Ongrowing;04:00;Sí;pH;;;0"),
    fila("Ongrowing;04:00;Sí;Salinidad;ppt;;0"), fila("Ongrowing;04:00;Sí;Oxígeno;mg/L;;0"),
    fila("Ongrowing;08:00;No;Oxígeno;mg/L;3.0;1"),
  ]);
  const vacia = serializarFichaCrianzaCsv(fichaFixture({ conDatos: false }), emision);
  assert.ok(vacia.endsWith(`${lineas[28]}\r\n`));
});

test("CSV: neutraliza = + - @ tab CR LF en responsable y unidad, incluso tras espacios", () => {
  for (const prefijo of ["=", "+", "-", "@", "\t", "\r", "\n"]) {
    for (const espacios of ["", "  "]) {
      const valor = `${espacios}${prefijo}dato`;
      const protegido = "'".concat(valor);
      const esperado = /[\t\r\n]/u.test(prefijo) ? `"${protegido}"` : protegido;
      const csv = serializarFichaCrianzaCsv(fichaFixture({ responsable: valor, unidad: valor }), emision);
      assert.ok(csv.includes(`Hatchery;Temperatura;${esperado};-0.6;`), JSON.stringify(valor));
      assert.ok(csv.includes(`;Lunes;${esperado};Hatchery;00:00;;Temperatura;${esperado};-1.3;1\r\n`), JSON.stringify(valor));
    }
  }
  const texto = 'Ana; "turno"\r\nSur';
  const csv = serializarFichaCrianzaCsv(fichaFixture({ responsable: texto, unidad: texto }), emision);
  assert.ok(csv.includes(';Lunes;"Ana; ""turno""\r\nSur";Hatchery;00:00;;Temperatura;"Ana; ""turno""\r\nSur";-1.3;1\r\n'));
});

function handlerFixture({ status = "authorized", resultado = { ok: true, data: fichaFixture() } } = {}) {
  const eventos = [];
  const prisma = {};
  const cargar = moduleLoader({
    "@/lib/auth": { getAuthorization: async () => {
      eventos.push("auth");
      await Promise.resolve();
      if (status instanceof Error) throw status;
      eventos.push(["autorización", status]);
      return { status };
    } },
    get ["@/lib/prisma"]() {
      eventos.push("prisma");
      return { prisma };
    },
    get ["@/lib/parametros-rutina/queries"]() {
      eventos.push("consultas");
      return { getFichaCrianzaSemanal: async (db, fecha) => {
        eventos.push(["semana", db, fecha]);
        if (resultado instanceof Error) throw resultado;
        return resultado;
      } };
    },
  });
  const { GET } = cargar(rutaHandler);
  function llamar(search = "") {
    const req = new NextRequest(`${origen}${endpoint}${search}`);
    return GET({ get nextUrl() { eventos.push("URL"); return req.nextUrl; } });
  }
  return { llamar, eventos, prisma };
}

async function errorSeguro(res, status, texto) {
  assert.equal(res.status, status);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.match(res.headers.get("content-type"), /^application\/json\b/);
  assert.equal(res.headers.get("content-disposition"), null);
  assert.equal(res.headers.get("location"), null);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ["error"]);
  assert.equal(typeof body.error, "string");
  assert.ok(body.error.length > 0);
  if (texto) assert.equal(body.error, texto);
  assert.doesNotMatch(body.error, /detalle interno privado/);
}

test("handler CSV: 401/403 y fallas Auth cierran antes de observar incluso la fecha inválida", async () => {
  for (const [status, codigo, mensaje] of [
    ["session", 401, "Se requiere una sesión válida."],
    ["denied", 403, "Acceso no autorizado."],
    ["configuration", 503, "La exportación no está disponible."],
    ["unavailable", 503, "La exportación no está disponible."],
    [new Error("detalle interno privado"), 503, "La exportación no está disponible."],
  ]) {
    const { llamar, eventos } = handlerFixture({ status });
    await errorSeguro(await llamar("?fecha=no&fecha=no"), codigo, mensaje);
    assert.deepEqual(eventos, status instanceof Error ? ["auth"] : ["auth", ["autorización", status]]);
  }
});

test("handler CSV: fecha inválida, vacía, imposible o repetida devuelve 400 sin importar Prisma", async () => {
  for (const search of ["?fecha=", "?fecha=2026-02-29", "?fecha=1/1/2026", "?fecha=0000-01-01",
    "?fecha=2026-01-04&fecha=2026-01-04"]) {
    const { llamar, eventos } = handlerFixture();
    await errorSeguro(await llamar(search), 400);
    assert.deepEqual(eventos, ["auth", ["autorización", "authorized"], "URL"], search);
  }
});

test("handler CSV: GET con fecha explícita o domingo por defecto en Santiago entrega adjunto con lunes", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: emision });
  for (const [search, fecha] of [["?fecha=2026-01-01", "2026-01-01"], ["", "2026-01-04"]]) {
    const { llamar, eventos, prisma } = handlerFixture();
    const res = await llamar(search);
    assert.deepEqual(eventos, ["auth", ["autorización", "authorized"], "URL", "prisma", "consultas", ["semana", prisma, fecha]]);
    assert.equal(res.status, 200);
    assert.deepEqual(Object.fromEntries(res.headers), {
      "cache-control": "no-store",
      "content-disposition": 'attachment; filename="ficha-crianza-santa-juana-2025-12-29.csv"',
      "content-type": "text/csv; charset=utf-8",
    });
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), Buffer.from(serializarFichaCrianzaCsv(fichaFixture(), emision)));
  }
});

test("handler CSV: 404 para centro ausente y 503 para lectura fallida o excepción sin detalle interno", async () => {
  for (const [resultado, status, mensaje] of [
    [{ ok: false, code: "NOT_FOUND", message: "detalle interno privado" }, 404, "La Ficha de Crianza no está disponible."],
    [{ ok: false, code: "UNAVAILABLE", message: "detalle interno privado" }, 503, "La exportación no está disponible."],
    [new Error("detalle interno privado"), 503, "La exportación no está disponible."],
  ]) {
    const { llamar, eventos, prisma } = handlerFixture({ resultado });
    await errorSeguro(await llamar("?fecha=2026-01-04"), status, mensaje);
    assert.deepEqual(eventos, ["auth", ["autorización", "authorized"], "URL", "prisma", "consultas", ["semana", prisma, "2026-01-04"]]);
  }
});

test("proxy CSV: excepción de ruta/método acotada, conserva renovación y no cambia vecinos privados", async (t) => {
  const config = {
    CONTROL_USER_EMAIL: "operator@example.test",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:1",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "qa-ficticia",
  };
  const previo = Object.fromEntries(Object.keys(config).map((k) => [k, process.env[k]]));
  Object.assign(process.env, config);
  t.after(() => {
    for (const [k, valor] of Object.entries(previo)) {
      if (valor === undefined) delete process.env[k];
      else process.env[k] = valor;
    }
  });
  const opciones = { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 };
  const cargar = moduleLoader({
    "@supabase/ssr": { createServerClient: (_url, _key, { cookies }) => ({ auth: {
      getClaims: async () => {
        cookies.setAll([{ name: "qa-session", value: "qa-renovada", options: opciones }],
          { "Cache-Control": "private, no-store", Pragma: "no-cache", Expires: "0" });
        return { data: { claims: null }, error: { status: 401 } };
      },
    } }) },
  });
  const { proxy, config: matcher } = cargar("src/proxy.ts");
  assert.equal(unstable_doesMiddlewareMatch({ config: matcher, nextConfig: {}, url: endpoint }), true);
  for (const method of ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"]) {
    const request = new NextRequest(`${origen}${endpoint}?fecha=2026-01-04`, { method });
    const res = await proxy(request);
    assert.equal(res.headers.get("location"), null, method);
    assert.equal(res.headers.get("x-middleware-next"), "1", method);
    assert.equal(res.headers.get("cache-control"),
      ["GET", "HEAD"].includes(method) ? null : "private, no-store, max-age=0, must-revalidate", method);
    assert.deepEqual(request.cookies.get("qa-session"), { name: "qa-session", value: "qa-renovada" });
    const cookie = res.cookies.get("qa-session");
    assert.equal(cookie?.value, "qa-renovada");
    for (const [atributo, valor] of Object.entries(opciones)) assert.equal(cookie[atributo], valor, atributo);
  }
  for (const path of [`${endpoint}-vecino`, `${endpoint}/otro`, "/api/parametros/ficha-crianza", "/parametros/ficha-crianza"]) {
    const res = await proxy(new NextRequest(`${origen}${path}?fecha=2026-01-04`));
    assert.equal(res.status, 307, path);
    assert.equal(res.headers.get("location"), `${origen}/login?reason=session`, path);
    assert.equal(res.headers.get("cache-control"), "private, no-store, max-age=0, must-revalidate", path);
  }
});
