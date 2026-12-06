const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setImmediate: paso } = require("node:timers/promises");
const React = require("react");
const { createElement } = React;
const { renderToStaticMarkup } = require("react-dom/server");
const { moduleLoader } = require("./load-module.cjs");

const carpeta = "src/components/bitacora";
const ruta = "src/app/(app)/bitacora";
const action = "@/app/(app)/bitacora/actions";
const fecha = "2026-07-15";
const ayer = "2026-07-14";
const rev = (n) => `${fecha}T12:00:00.00${n}Z`;
const enlaces = ({ prefetch, ...props }) => createElement("a", props);
const inesperado = () => assert.fail("Operación inesperada");

function centro(nombre, codigo, updatedAt, campos = {}) {
  return {
    pisciculturaId: codigo, nombre, codigo, activa: true, id: updatedAt ? `fila-${codigo}` : null,
    updatedAt, existeEnBd: updatedAt !== null, cabana: null, tarde: null, noche: null, contenido: null, ...campos,
  };
}
const a = centro("Rahue", "RAHUE", rev(1), { noche: "Turno anterior" });
const b = centro("PCC", "PCC", null);
const dia = (centros = [a, b], seleccion = fecha, hoy = fecha) =>
  ({ fecha: seleccion, hoySantiago: hoy, esHoy: seleccion === hoy, centros });
const ok = (registro, updatedAt, campos = {}, changed = true) => ({
  ok: true, changed, updatedAt, registro: {
    ...registro, ...campos, updatedAt, existeEnBd: updatedAt !== null,
    id: updatedAt ? (registro.id ?? `fila-${registro.codigo}`) : null,
  },
});

const load = moduleLoader();
const {
  DEBOUNCE_BITACORA, crearEstadoBitacora, editarBitacora, promoverBitacora, prepararEnvioBitacora,
  resolverEnvioBitacora, incorporarLecturaBitacora, valorBitacora,
} = load(`${carpeta}/cola-bitacora.ts`);
const { editarFormatoBitacora, parsearBitacora, formatBitacoraCentro, formatBitacoraDia } =
  load(`${carpeta}/format-bitacora.ts`);

test("Bitácora: enlace en Reportes, activo en escritorio y móvil e ícono propio", () => {
  let pathname = "/bitacora";
  const ui = moduleLoader({ "next/link": enlaces, "next/navigation": { usePathname: () => pathname } });
  const { AppSidebar, AppMobileNav } = ui("src/components/layout/app-sidebar.tsx");
  const { getCurrentModule, modules, navigationGroups } = ui("src/lib/navigation.ts");
  const { ModuleIcon } = ui("src/components/layout/module-icon.tsx");
  const icono = renderToStaticMarkup(createElement(ModuleIcon, { module: "bitacora" }));
  assert.match(icono, /aria-hidden="true"><path d="[^"]+"/);
  assert.notEqual(icono, renderToStaticMarkup(createElement(ModuleIcon, { module: "diario" })));
  assert.ok(navigationGroups.find(({ title }) => title === "Reportes").items.includes("bitacora"));
  const escritorio = renderToStaticMarkup(createElement(AppSidebar));
  const grupo = escritorio.match(/>Reportes<\/p>(<ul\b[^>]*>[\s\S]*?<\/ul>)/)?.[1];
  assert.match(grupo, /href="\/bitacora"[^>]*><svg\b[^>]*aria-hidden="true"><path d="[^"]+"[^>]*><\/path><\/svg>Bitácora<\/a>/);
  for (const Nav of [AppSidebar, AppMobileNav]) {
    pathname = "/bitacora";
    const html = renderToStaticMarkup(createElement(Nav));
    assert.equal([...html.matchAll(/href="\/bitacora"/g)].length, 1);
    assert.match(html, /href="\/bitacora" aria-current="page"/);
    assert.equal([...html.matchAll(/aria-current="page"/g)].length, 1);
    for (const href of ["/reportes", "/eventos", "/"]) assert.ok(html.includes(`href="${href}"`));
    assert.equal(getCurrentModule(pathname), modules.bitacora);
    pathname = "/reportes";
    assert.match(renderToStaticMarkup(createElement(Nav)), /href="\/reportes" aria-current="page"/);
    assert.equal(getCurrentModule(pathname).title, "Reporte");
  }
});

function rutaFixture(autorizar, consultar) {
  const llamadas = [];
  const prisma = {};
  const ui = moduleLoader({
    "@/lib/auth": { requireAuthorizedUser: async () => {
      await autorizar();
      llamadas.push("auth");
    } },
    get ["@/lib/prisma"]() { llamadas.push("prisma"); return { prisma }; },
    "@/lib/bitacora/queries": { getBitacoraDia: async (...args) => {
      llamadas.push(["consulta", ...args]);
      return consultar(...args);
    } },
    "@/components/bitacora/bitacora-editor": { BitacoraEditor: () => null },
  });
  const Page = ui(`${ruta}/page.tsx`).default;
  const props = (params) => ({ searchParams: { get then() {
    llamadas.push("searchParams");
    return (resolve) => resolve(params);
  } } });
  return { Page, props, llamadas, prisma };
}

test("Ruta: no resuelve parámetros ni carga Prisma antes de terminar Auth, aun si se deniega", { timeout: 5000 }, async () => {
  const inicio = Promise.withResolvers();
  const bloqueo = Promise.withResolvers();
  let denegado;
  const { Page, props, llamadas, prisma } = rutaFixture(() => {
    if (denegado) throw denegado;
    inicio.resolve();
    return bloqueo.promise;
  }, () => dia());
  assert.deepEqual(llamadas, [], "El módulo de la ruta no debe cargar Prisma");
  const pendiente = Page(props({ fecha }));
  try {
    assert.equal(await Promise.race([pendiente.then(() => false), inicio.promise.then(() => true)]), true);
    await paso();
    assert.deepEqual(llamadas, []);
  } finally {
    bloqueo.resolve();
  }
  assert.equal((await pendiente).props.lectura.dia.fecha, fecha);
  assert.deepEqual(llamadas.splice(0), ["auth", "searchParams", "prisma", ["consulta", prisma, fecha]]);
  for (const motivo of ["session", "denied", "unavailable"]) {
    denegado = new Error(`/login?reason=${motivo}`);
    await assert.rejects(Page(props({ fecha: [fecha, fecha] })), (error) => error === denegado);
    assert.deepEqual(llamadas, []);
  }
});

function renderEditor(lectura, query = "") {
  const ui = moduleLoader({
    "next/link": enlaces,
    "next/navigation": { useRouter: () => ({ refresh: inesperado }), useSearchParams: () => new URLSearchParams(query) },
    [action]: { guardarBitacoraCentroAction: inesperado },
  });
  return renderToStaticMarkup(createElement(ui(`${carpeta}/bitacora-editor.tsx`).BitacoraEditor, { lectura }));
}

test("Ruta: ausencia/vacío usan hoy sin aviso; válida es explícita; inválida/repetida usa hoy con aviso", async (t) => {
  const { getHoySantiago } = load("src/lib/bitacora/dates.ts");
  t.mock.timers.enable({ apis: ["Date"], now: new Date(`${fecha}T03:59:59.999Z`) });
  const { Page, props, llamadas, prisma } = rutaFixture(() => {}, (_db, elegida) => {
    const hoy = getHoySantiago();
    return dia([], elegida ?? hoy, hoy);
  });
  for (const [valor, explicita, invalida] of [
    [undefined, null, false], ["", null, false], [fecha, fecha, false], ["2000-02-29", "2000-02-29", false],
    ["2026-02-29", null, true], ["2026-7-15", null, true], [[fecha, fecha], null, true], [[fecha, ayer], null, true],
  ]) {
    const { props: { lectura } } = await Page(props({ fecha: valor }));
    assert.deepEqual(llamadas.splice(0), ["auth", "searchParams", "prisma",
      ["consulta", prisma, ...(explicita ? [explicita] : [])]]);
    assert.equal(lectura.explicita, explicita);
    assert.equal(lectura.fechaInvalida, invalida);
    assert.deepEqual(lectura.dia, dia([], explicita ?? ayer, ayer));
    const query = new URLSearchParams();
    for (const item of [valor].flat()) if (item !== undefined) query.append("fecha", item);
    const html = renderEditor(lectura, query);
    assert.match(html, new RegExp(`<time dateTime="${explicita ?? ayer}"`, "i"));
    const aviso = html.match(/<p role="status"[^>]*>La fecha no es válida o está repetida\.[\s\S]*?<\/p>/)?.[0];
    assert.equal(!!aviso, invalida);
    if (aviso) assert.match(aviso, /href="\/bitacora\?fecha=2026-07-14"[^>]*>Hoy<\/a>/);
  }
  t.mock.timers.tick(1);
  const { props: { lectura } } = await Page(props({}));
  assert.deepEqual(lectura.dia, dia([], fecha, fecha), "El defecto cambia a medianoche, no a las 07:30");
});

test("Editor SSR: campos etiquetados, controles de formato, histórico de solo lectura y texto inerte", () => {
  const datos = dia([b, { ...a, activa: false,
    contenido: "- **[rojo]<b> & «actividad»[/rojo]**\n- mantiene texto\nmarca **incompleta",
  }]);
  const html = renderEditor({ id: "lectura", dia: datos, explicita: fecha, fechaInvalida: false }, `fecha=${fecha}`);
  const [activo, historico] = [...html.matchAll(/<article\b[\s\S]*?<\/article>/g)].map(([parte]) => parte);
  assert.equal([...html.matchAll(/aria-label="Formato de la bitácora"/g)].length, 1);
  for (const formato of ["Negrita", "Viñeta", "Rojo"]) assert.match(html, new RegExp(`disabled="">${formato}</button>`));
  assert.match(activo, /Personal de emergencia/);
  for (const etiqueta of ["Cabaña / Permanencia", "Turno tarde", "Turno noche", "Actividades"]) {
    assert.ok(activo.includes(`${etiqueta}<span`));
  }
  for (const [, id] of activo.matchAll(/<textarea id="([^"]+)"/g)) assert.ok(activo.includes(`for="${id}"`));
  assert.equal([...activo.matchAll(/<textarea\b/g)].length, 4);
  assert.match(activo, /rows="7" maxLength="10000"/);
  assert.match(historico, /Solo lectura/);
  assert.doesNotMatch(historico, /<textarea\b|>Editar |<b>/);
  assert.match(historico, /<ul[^>]*><li><strong><span[^>]*text-red-600[^>]*>&lt;b&gt; &amp; «actividad»<\/span><\/strong><\/li><li>mantiene texto<\/li><\/ul>/);
  assert.match(historico, /marca \*\*incompleta/);
  assert.match(renderEditor({ id: "vacío", dia: dia([]), explicita: null, fechaInvalida: false }),
    /No hay pisciculturas disponibles para esta fecha/);
  assert.match(renderEditor({ id: "error", dia: null, explicita: null, fechaInvalida: false }),
    /role="alert">No se pudo cargar la bitácora/);
});

test("Formato: alterna negrita y rojo con selección interna, externa y vacía", () => {
  const texto = "→ácido🐟←";
  const fin = texto.indexOf("←");
  for (const [tipo, abre, cierra] of [["negrita", "**", "**"], ["rojo", "[rojo]", "[/rojo]"]]) {
    const editada = editarFormatoBitacora(texto, 1, fin, tipo);
    assert.deepEqual(editada, { valor: `→${abre}ácido🐟${cierra}←`, inicio: 1 + abre.length, fin: fin + abre.length });
    assert.deepEqual(editarFormatoBitacora(editada.valor, editada.inicio, editada.fin, tipo), { valor: texto, inicio: 1, fin });
    assert.deepEqual(editarFormatoBitacora(editada.valor, 1, editada.valor.indexOf("←"), tipo), { valor: texto, inicio: 1, fin });
    assert.deepEqual(editarFormatoBitacora("xy", 1, 1, tipo),
      { valor: `x${abre}${cierra}y`, inicio: 1 + abre.length, fin: 1 + abre.length });
  }
  assert.equal(editarFormatoBitacora("- uno\n\n- dos", 0, 12, "negrita").valor, "- **uno**\n\n- **dos**");
});

test("Formato: viñetas alternan solo sobre las líneas tocadas y conservan la selección semántica", () => {
  const texto = "fuera\nuno\n- dos\nfinal";
  const editada = editarFormatoBitacora(texto, 7, texto.indexOf("final"), "vineta");
  assert.deepEqual(editada, { valor: "fuera\n- uno\n- dos\nfinal", inicio: 9, fin: 18 });
  const sin = editarFormatoBitacora(editada.valor, editada.inicio, editada.fin, "vineta");
  assert.deepEqual(sin, { valor: "fuera\nuno\ndos\nfinal", inicio: 7, fin: 14 });
});

test("Formato: parser anida marcas válidas y conserva cruces, cierres sueltos e incompletos como texto", () => {
  assert.deepEqual(parsearBitacora("- **[rojo]uno[/rojo]**\r\n\r\n[rojo]**dos**[/rojo]"), [
    { vineta: true, nodos: [{ tipo: "negrita", hijos: [{ tipo: "rojo", hijos: ["uno"] }] }] },
    { vineta: false, nodos: [] },
    { vineta: false, nodos: [{ tipo: "rojo", hijos: [{ tipo: "negrita", hijos: ["dos"] }] }] },
  ]);
  assert.deepEqual(parsearBitacora("**[rojo]cruzado**[/rojo] **válido**\n[/rojo] abierto **"), [
    { vineta: false, nodos: ["**[rojo]cruzado**[/rojo]", " ", { tipo: "negrita", hijos: ["válido"] }] },
    { vineta: false, nodos: ["[/rojo]", " abierto ", "**"] },
  ]);
});

test("Copia: texto exacto por centro y día, viñetas y saltos, sin separadores de centros vacíos", () => {
  const rahue = { ...a, cabana: "**Ana**", tarde: " \n ", contenido: "- **[rojo]Agua[/rojo]**\r\n\r\nLiteral **" };
  const vacio = { ...b, contenido: "- \n** **\n[rojo][/rojo]" };
  const santa = centro("Santa Juana", "SANTA_JUANA", rev(2), { tarde: "[rojo]María[/rojo] <b>" });
  const textoA = "BITÁCORA — Rahue (15/07/2026)\nCabaña / Permanencia: Ana\nTurno noche: Turno anterior\nActividades:\n- Agua\n\nLiteral **";
  const textoB = "BITÁCORA — Santa Juana (15/07/2026)\nTurno tarde: María <b>";
  assert.equal(formatBitacoraCentro(rahue, fecha), textoA);
  assert.equal(formatBitacoraCentro(vacio, fecha), "");
  assert.equal(formatBitacoraDia([rahue, vacio, santa], fecha), `${textoA}\n\n---\n\n${textoB}`);
  assert.equal(formatBitacoraDia([vacio], fecha), "");
  assert.equal(formatBitacoraDia([], fecha), "");
});

test("Cola pura: consolida el último borrador, preserva el vuelo y usa revisiones independientes", () => {
  let [rahue, pcc] = crearEstadoBitacora(dia()).centros;
  rahue = editarBitacora(rahue, "tarde", "no enviar", 0);
  rahue = editarBitacora(rahue, "tarde", " Tarde ", 10);
  rahue = editarBitacora(rahue, "noche", "", 10);
  assert.equal(prepararEnvioBitacora(rahue, fecha, 9 + DEBOUNCE_BITACORA), undefined);
  const primero = prepararEnvioBitacora(rahue, fecha, 10 + DEBOUNCE_BITACORA);
  assert.deepEqual(primero.entrada,
    { pisciculturaId: a.pisciculturaId, fecha, expectedUpdatedAt: rev(1), patch: { tarde: " Tarde ", noche: null } });
  rahue = promoverBitacora({ ...rahue, vuelo: primero });
  assert.equal(rahue.borradores.noche, primero.borradores.noche, "Flush no duplica lo que ya se envió");
  rahue = editarBitacora(rahue, "tarde", "Más reciente", 900);
  assert.equal(prepararEnvioBitacora(promoverBitacora(rahue), fecha, 900), undefined);

  pcc = editarBitacora(pcc, "contenido", "Otra fila", 900);
  const envioPcc = prepararEnvioBitacora(promoverBitacora(pcc, "contenido"), fecha, 900);
  assert.deepEqual(envioPcc.entrada,
    { pisciculturaId: b.pisciculturaId, fecha, expectedUpdatedAt: null, patch: { contenido: "Otra fila" } });
  pcc = resolverEnvioBitacora({ ...pcc, vuelo: envioPcc }, envioPcc, ok(b, rev(3), envioPcc.entrada.patch));
  rahue = resolverEnvioBitacora(rahue, primero, ok(a, rev(2), { tarde: "Tarde", noche: null }));
  assert.equal(valorBitacora(rahue, "tarde"), "Más reciente");
  assert.equal(rahue.confirmado.tarde, "Tarde");
  assert.equal(rahue.borradores.noche, undefined);
  assert.equal(pcc.confirmado.updatedAt, rev(3));
  const segundo = prepararEnvioBitacora(promoverBitacora(rahue), fecha, 900);
  assert.deepEqual(segundo.entrada,
    { pisciculturaId: a.pisciculturaId, fecha, expectedUpdatedAt: rev(2), patch: { tarde: "Más reciente" } });
  assert.equal(resolverEnvioBitacora({ ...rahue, vuelo: segundo }, primero, null).vuelo, segundo);
});

test("Cola pura: refresh no pisa una revisión confirmada, una fila ocupada ni otra fecha", () => {
  const confirmado = { ...a, updatedAt: rev(2), tarde: "Ya confirmado" };
  const estado = crearEstadoBitacora(dia([confirmado, b]));
  const previo = incorporarLecturaBitacora(estado, dia([a, b]));
  assert.equal(previo.centros[0], estado.centros[0]);
  assert.equal(incorporarLecturaBitacora(estado, dia([a, b], ayer)), null);
  const rahue = promoverBitacora(editarBitacora(estado.centros[0], "tarde", "Borrador", 0));
  const ocupada = { ...rahue, vuelo: prepararEnvioBitacora(rahue, fecha, 0) };
  const fresca = incorporarLecturaBitacora({ ...estado, centros: [ocupada, estado.centros[1]] },
    dia([{ ...confirmado, updatedAt: rev(3), tarde: "Remoto" }, ok(b, rev(1), { tarde: "PCC fresco" }).registro]));
  assert.equal(fresca.centros[0], ocupada);
  assert.equal(valorBitacora(fresca.centros[0], "tarde"), "Borrador");
  assert.equal(valorBitacora(fresca.centros[1], "tarde"), "PCC fresco");
  assert.equal(incorporarLecturaBitacora(fresca, dia([b])).centros.at(-1), ocupada);
});

test("Cola pura: conflicto conserva el borrador hasta que se acepta descartar con una lectura fresca", () => {
  const estado = crearEstadoBitacora(dia());
  const rahue = promoverBitacora(editarBitacora(estado.centros[0], "tarde", "Local", 0));
  const envio = prepararEnvioBitacora(rahue, fecha, 0);
  const conflicto = resolverEnvioBitacora({ ...rahue, vuelo: envio }, envio,
    { ok: false, code: "CONFLICT", message: "Revisión antigua" });
  assert.deepEqual(conflicto.fallo, { tipo: "conflicto", mensaje: "Revisión antigua" });
  assert.equal(prepararEnvioBitacora(promoverBitacora(conflicto), fecha, 0), undefined);
  const trabada = { ...estado, centros: [conflicto, estado.centros[1]] };
  assert.equal(incorporarLecturaBitacora(trabada, dia(), a.pisciculturaId), null);
  const actual = dia([{ ...a, updatedAt: rev(2), tarde: "Remoto" }, b]);
  const normal = incorporarLecturaBitacora(trabada, actual);
  assert.equal(normal.centros[0], conflicto);
  assert.equal(valorBitacora(normal.centros[0], "tarde"), "Local");
  const descartada = incorporarLecturaBitacora(normal, actual, a.pisciculturaId);
  assert.equal(descartada.centros[0].fallo, undefined);
  assert.deepEqual(descartada.centros[0].borradores, {});
  assert.equal(valorBitacora(descartada.centros[0], "tarde"), "Remoto");
});

// Conecta el primer layout effect del hook. El refresh del router es un doble;
// los temporizadores y la cola siguen el código real, sin reconciliación React.
function conectarCola(t, guardar, refresh = inesperado) {
  const efectos = [];
  const anterior = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true, value: { location: { href: `http://localhost/bitacora?fecha=${fecha}` } },
  });
  t.after(() => anterior ? Object.defineProperty(globalThis, "window", anterior) : delete globalThis.window);
  const ui = moduleLoader({
    [action]: { guardarBitacoraCentroAction: guardar },
    "next/navigation": { useRouter: () => ({ refresh }) },
    react: {
      ...React, startTransition: (fn) => fn(), useCallback: (fn) => fn, useEffect() {}, useEffectEvent: (fn) => fn,
      useLayoutEffect: (fn) => efectos.push(fn), useRef: (current) => ({ current }),
      useState: (valor) => [typeof valor === "function" ? valor() : valor, () => {}],
      useSyncExternalStore: (_suscribir, leer) => leer(), useTransition: () => [false, (fn) => fn()],
    },
  });
  const inicial = dia();
  const { crearControlBitacora, useBitacora } = ui(`${carpeta}/use-bitacora.ts`);
  const cola = crearControlBitacora(inicial);
  useBitacora(cola, { id: "inicial", dia: inicial, explicita: fecha, fechaInvalida: false });
  t.after(efectos[0]());
  return cola;
}

test("Control: debounce no envía antes del plazo; error conserva el borrador; retry y flush no duplican", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const llamadas = [];
  const cola = conectarCola(t, async (entrada) => {
    llamadas.push(entrada);
    return llamadas.length === 1 ? { ok: false, code: "INVALID_INPUT", message: "Corrige el turno" }
      : ok(a, rev(2), entrada.patch);
  });
  cola.editar(a.pisciculturaId, "tarde", "Anterior");
  t.mock.timers.tick(100);
  cola.editar(a.pisciculturaId, "tarde", "Nuevo turno");
  t.mock.timers.tick(DEBOUNCE_BITACORA - 1);
  await paso();
  assert.deepEqual(llamadas, []);
  t.mock.timers.tick(1);
  await paso();
  assert.equal(cola.snapshot().data.centros[0].fallo.tipo, "error");
  assert.equal(valorBitacora(cola.snapshot().data.centros[0], "tarde"), "Nuevo turno");
  assert.equal(await cola.vaciar(), false);
  cola.reintentar(a.pisciculturaId);
  assert.equal(await cola.vaciar(), true);
  t.mock.timers.tick(DEBOUNCE_BITACORA);
  await paso();
  const esperado = { pisciculturaId: a.pisciculturaId, fecha, expectedUpdatedAt: rev(1), patch: { tarde: "Nuevo turno" } };
  assert.deepEqual(llamadas, [esperado, esperado]);
  assert.equal(cola.snapshot().data.centros[0].confirmado.updatedAt, rev(2));
});

test("Control: guardado con advertencia solo pide refresh, conserva la confirmación al vencer y no reenvía", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const llamadas = [];
  const message = "Se guardó, pero no se pudo refrescar";
  const cola = conectarCola(t, async (entrada) => {
    llamadas.push(entrada);
    return { ...ok(a, rev(2), entrada.patch), advertencia: { code: "REVALIDATION_FAILED", rutas: ["/bitacora"], message } };
  }, () => llamadas.push("refresh"));
  cola.editar(a.pisciculturaId, "tarde", "Confirmado");
  const fin = cola.vaciar();
  await paso();
  const entrada = { pisciculturaId: a.pisciculturaId, fecha, expectedUpdatedAt: rev(1), patch: { tarde: "Confirmado" } };
  assert.deepEqual(llamadas, [entrada, "refresh"]);
  assert.equal(cola.snapshot().recargando, true);
  assert.equal(cola.snapshot().data.centros[0].confirmado.updatedAt, rev(2));
  assert.deepEqual(cola.snapshot().data.centros[0].borradores, {});
  t.mock.timers.tick(15_000);
  assert.equal(await fin, true);
  assert.equal(cola.snapshot().aviso, message);
  assert.equal(cola.snapshot().data.centros[0].confirmado.tarde, "Confirmado");
  assert.deepEqual(llamadas, [entrada, "refresh"]);
});

function controlConAccion(guardar = inesperado) {
  return moduleLoader({
    [action]: { guardarBitacoraCentroAction: guardar },
    react: { ...React, startTransition: (fn) => fn() },
  })(`${carpeta}/use-bitacora.ts`);
}

test("Sesiones: un día fallido no muestra borradores ajenos, y volver recupera solo la cola de ese día", () => {
  const { crearControlBitacora, seleccionarSesionBitacora } = controlConAccion();
  const cola = crearControlBitacora(dia());
  cola.editar(a.pisciculturaId, "tarde", "Borrador de hoy");
  const inicial = { lecturaId: "hoy", activa: cola, pendientes: [] };
  const falla = seleccionarSesionBitacora(inicial, { id: "error-ayer", dia: null, explicita: ayer });
  assert.equal(falla.activa, null);
  assert.deepEqual(falla.pendientes, [cola]);
  const otro = seleccionarSesionBitacora(falla, { id: "ayer", dia: dia([a], ayer), explicita: ayer });
  assert.equal(otro.activa.fecha, ayer);
  assert.equal(valorBitacora(otro.activa.snapshot().data.centros[0], "tarde"), "");
  const regreso = seleccionarSesionBitacora(otro, { id: "vuelta", dia: null, explicita: fecha });
  assert.equal(regreso.activa, cola);
  assert.deepEqual(regreso.pendientes, []);
  assert.equal(valorBitacora(regreso.activa.snapshot().data.centros[0], "tarde"), "Borrador de hoy");
});

test("Control: un refresh no cambia la revisión de un centro enfocado sin borrador", async (t) => {
  const envios = [];
  const { crearControlBitacora } = controlConAccion(async (entrada) => {
    envios.push(entrada);
    return { ok: false, code: "CONFLICT", message: "Revisión antigua" };
  });
  const cola = crearControlBitacora(dia());
  const fresco = dia([{ ...a, updatedAt: rev(2), tarde: "Remoto" }, ok(b, rev(3), { tarde: "Otro" }).registro]);
  t.after(cola.conectar(async () => fresco));
  cola.enfocar(a.pisciculturaId, "tarde");
  await cola.recargar();
  assert.equal(cola.snapshot().data.centros[0].confirmado.updatedAt, rev(1));
  assert.equal(cola.snapshot().data.centros[1].confirmado.updatedAt, rev(3));
  cola.editar(a.pisciculturaId, "tarde", "Local");
  assert.equal(await cola.vaciar(), false);
  assert.deepEqual(envios, [{ pisciculturaId: a.pisciculturaId, fecha, expectedUpdatedAt: rev(1), patch: { tarde: "Local" } }]);
  assert.equal(valorBitacora(cola.snapshot().data.centros[0], "tarde"), "Local");
});

test("Control: recargar tras error bloquea el centro antes de confirmar; cancelar o fallar conserva el borrador", async (t) => {
  let escrituras = 0;
  let consultas = 0;
  const puerta = Promise.withResolvers();
  const { crearControlBitacora } = controlConAccion(async () => {
    escrituras++;
    return { ok: false, code: "INVALID_INPUT", message: "Corrige el turno" };
  });
  const cola = crearControlBitacora(dia());
  t.after(cola.conectar(() => {
    consultas++;
    return puerta.promise;
  }));
  cola.editar(a.pisciculturaId, "tarde", "Local");
  assert.equal(await cola.vaciar(), false);
  await cola.recargar(a.pisciculturaId, () => {
    assert.equal(cola.snapshot().descartando, a.pisciculturaId);
    assert.equal(cola.editar(a.pisciculturaId, "tarde", "No aceptar"), false);
    return false;
  });
  assert.equal(consultas, 0);
  const recarga = cola.recargar(a.pisciculturaId, () => true);
  await paso();
  assert.equal(consultas, 1);
  assert.equal(cola.editar(a.pisciculturaId, "tarde", "No aceptar durante la lectura"), false);
  puerta.resolve(null);
  await recarga;
  assert.equal(cola.snapshot().descartando, undefined);
  assert.match(cola.snapshot().aviso, /borradores se conservaron/);
  assert.equal(valorBitacora(cola.snapshot().data.centros[0], "tarde"), "Local");
  assert.equal(cola.snapshot().data.centros[0].fallo.tipo, "error");
  assert.equal(escrituras, 1);
});
