const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createElement, isValidElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const jsxRuntime = require("react/jsx-runtime");
const { moduleLoader } = require("./load-module.cjs");

const registro = "/parametros";
const ficha = "/parametros/ficha-crianza";
const fecha = "2028-02-29";
const raw = { fecha, sistema: "SMOLT_2" };
const link = ({ prefetch, ...props }) => createElement("a", props);

function fixture({ deny, result = { ok: true, data: { fecha, updatedAt: null } },
  semana, params = raw, inspeccionarJsx } = {}) {
  const events = [];
  const reads = [];
  const prisma = {};
  const load = moduleLoader({
    "next/link": link,
    "next/navigation": { useRouter: () => ({ push() {}, refresh() {} }) },
    ...(inspeccionarJsx && { "react/jsx-runtime": {
      ...jsxRuntime,
      ...Object.fromEntries(["jsx", "jsxs"].map((metodo) => [metodo, (tipo, props, key) => {
        inspeccionarJsx(props.children);
        return jsxRuntime[metodo](tipo, props, key);
      }])),
    } }),
    "next/dynamic": () => ({ search, lectura }) => {
      events.push("registro");
      reads.push({ search, lectura });
      return createElement("p", null, lectura.error ?? "Registro cargado");
    },
    "@/lib/auth": {
      requireAuthorizedUser: async () => {
        events.push("auth");
        // El orden debe respetar también una autorización asíncrona.
        await Promise.resolve();
        if (deny) throw deny;
        events.push("autorizado");
      },
    },
    get ["@/lib/prisma"]() {
      events.push("prisma");
      return { prisma };
    },
    get ["@/lib/parametros-rutina/queries"]() {
      events.push("consultas");
      return {
        getJornadaParametros: async (db, date) => {
          events.push(["día", db, date]);
          if (result instanceof Error) throw result;
          return result;
        },
        getFichaCrianzaSemanal: async (db, date) => {
          events.push(["semana", db, date]);
          if (semana instanceof Error) throw semana;
          return typeof semana === "function" ? semana(date) : semana;
        },
      };
    },
  });

  return {
    events, prisma, reads,
    page: (path) => load(`src/app/(app)${path}/page.tsx`),
    search: { then(resolve) { events.push("search"); resolve(params); } },
  };
}

for (const path of [registro, ficha]) {
  test(`${path} no procesa la URL, consulta ni devuelve vista si auth rechaza`, async () => {
    const deny = new Error("redirect de autorización simulado");
    const { events, page, search } = fixture({ deny });
    await assert.rejects(async () => renderToStaticMarkup(await page(path).default({ searchParams: search })), (error) => error === deny);
    assert.deepEqual(events, ["auth"]);
  });
}

test("registro autorizado consulta solo el día seleccionado y pasa la lectura al editor", async () => {
  const { events, page, prisma, reads, search } = fixture();
  const route = page(registro);
  const html = renderToStaticMarkup(await route.default({ searchParams: search }));
  assert.deepEqual(events, ["auth", "autorizado", "search", "prisma", "consultas", ["día", prisma, fecha], "registro"]);
  assert.equal(reads.length, 1);
  assert.equal(reads[0].search.fecha, fecha);
  assert.equal(reads[0].search.sistema, "SMOLT_2");
  assert.deepEqual(reads[0].lectura.dia, { fecha, updatedAt: null });
  assert.ok(reads[0].lectura.id);
  assert.match(html, /<h1\b[^>]*>Registro diario de parámetros<\/h1>/);
  assert.match(html, /Registro cargado/);
  assert.equal(route.metadata.title, "Parámetros · Registro diario | Control Total");
});

test("registro entrega un error seguro ante excepciones de lectura", async () => {
  const { page, reads, search } = fixture({ result: new Error("detalle interno del driver") });
  const html = renderToStaticMarkup(await page(registro).default({ searchParams: search }));
  assert.match(html, /No se pudieron consultar los parámetros rutinarios/);
  assert.doesNotMatch(html, /detalle interno del driver/);
  assert.equal(reads[0].lectura.dia, undefined);
});

function semanaFixture(anchor, { conDatos = false, soloFA = false, activa = true, faltantes = [] } = {}) {
  const load = moduleLoader();
  const { fechaCivil, parseFechaCivil, semanaCivil } = load("src/lib/parametros-rutina/dates.ts");
  const { calcularSemana } = load("src/lib/parametros-rutina/calculations.ts");
  const { ordenarParametrosFicha } = load("src/lib/parametros-rutina/ficha.ts");
  const periodo = semanaCivil(parseFechaCivil(anchor));
  const fechas = periodo.fechas.map(fechaCivil);
  const flujos = [
    { sistema: "ONGROWING", hora: "00:00", flujoAbierto: true, mediciones: [] },
    { sistema: "ONGROWING", hora: "04:00", flujoAbierto: true, mediciones: [] },
  ];
  const lecturas = soloFA ? flujos : [
    { sistema: "FRY", hora: "00:00", flujoAbierto: null, mediciones: [
      { codigo: "TEMP", punto: "GENERAL", valor: "0" }, { codigo: "O2", punto: "F1", valor: "8" },
    ] },
    ...flujos,
  ];
  return { ok: true, data: {
    centro: { id: "id-centro-no-publicar", activa },
    lunes: fechaCivil(periodo.lunes), domingo: fechaCivil(periodo.domingo), fechas,
    anterior: periodo.anterior, siguiente: periodo.siguiente,
    dias: fechas.map((fecha, i) => ({
      fecha, responsable: conDatos && i === 1 ? "Ana <turno>" : null,
      tieneJornada: conDatos && [0, 1].includes(i), tieneRegistro: conDatos && i === 1,
      horasFlujoAbierto: conDatos && i === 1 ? ["00:00", "04:00"] : [],
    })),
    sistemas: calcularSemana(fechas.map((fecha, i) => ({ fecha, muestras: conDatos && i === 1 ? lecturas : [] })))
      .map(({ sistema, parametros }) => ({ sistema, parametros: ordenarParametrosFicha(parametros) })),
    catalogo: [{ codigo: "O2", unidad: "mg/L" }, { codigo: "CO2", unidad: "ppm" }],
    codigosFaltantes: faltantes,
  } };
}

function enlaceFicha(html, label) {
  const href = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)]
    .find(([, , texto]) => texto === label)?.[1].match(/\bhref="([^"]+)"/)?.[1];
  assert.ok(href, label);
  return href.replaceAll("&amp;", "&");
}

test("ficha autorizada: render real, 19 filas por sistema, semana completa y anexo colapsado sin avisos React", async (t) => {
  const errores = t.mock.method(console, "error", () => {});
  const avisos = t.mock.method(console, "warn", () => {});
  const gruposDinamicos = [];
  const { events, page, prisma, search } = fixture({
    semana: semanaFixture(fecha, { conDatos: true, activa: false, faltantes: ["SALINIDAD"] }),
    inspeccionarJsx: (children) => {
      if (Array.isArray(children)) {
        // React SSR no avisa necesariamente por claves duplicadas; inspeccionar cada lista dinámica.
        gruposDinamicos.push(...children.filter(Array.isArray).map((items) => items.filter(isValidElement)));
        if (children.every(isValidElement)) gruposDinamicos.push(children);
      }
    },
  });
  const route = page(ficha);
  const vista = await route.default({ searchParams: search });
  assert.deepEqual(events, ["auth", "autorizado", "search", "prisma", "consultas", ["semana", prisma, fecha]]);
  assert.equal(vista.props.ficha.centro, undefined);
  const html = renderToStaticMarkup(vista);
  const heading = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[1];
  assert.match(heading ?? "", />Ficha de Crianza · Santa Juana<\/span>/);
  assert.match(heading ?? "", />Control Total · Ficha de Crianza Semanal · Santa Juana<\/span>/);
  assert.match(html, /Lunes 28\/02\/2028 – Domingo 05\/03\/2028/);
  const resumen = html.match(/<table class="ficha-tabla ficha-resumen">([\s\S]*?)<\/table>/)[1];
  const grupos = [...resumen.matchAll(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/g)].map(([, cuerpo]) => cuerpo);
  assert.deepEqual(grupos.map((cuerpo) => cuerpo.match(/scope="rowgroup"[^>]*>([^<]*)<\/th>/)[1]),
    ["Hatchery", "Fry", "Ongrowing", "Smolt 1", "Smolt 2"]);
  assert.deepEqual(grupos.map((cuerpo) => [...cuerpo.matchAll(/<tr\b/g)].length), [3, 4, 4, 4, 4]);
  assert.doesNotMatch(grupos[0], /Salinidad/);
  assert.doesNotMatch(html, /CO2|Carbono|ppm|id-centro-no-publicar/);
  assert.deepEqual([...resumen.matchAll(/aria-label="Registro diario: ([^"]+)"/g)].map(([, label]) => label.replace(/, hoy$/, "")), [
    "Lunes 28/02/2028", "Martes 29/02/2028", "Miércoles 01/03/2028", "Jueves 02/03/2028",
    "Viernes 03/03/2028", "Sábado 04/03/2028", "Domingo 05/03/2028",
  ]);
  assert.match(resumen, /href="\/parametros\?fecha=2028-03-05&amp;sistema=SMOLT_2"/);
  assert.match(grupos[1], />0\.0<\/span>.*1\/6/);
  assert.match(resumen, /—<\/span><span class="sr-only">Sin dato<\/span>/);
  assert.equal([...resumen.matchAll(/>FA<\/abbr>/g)].length, 1);
  assert.match(resumen, /Flujo abierto en 2 de 6 horarios/);
  assert.match(html, /Santa Juana está inactiva/);
  assert.match(html, /Faltan códigos en el catálogo: SALINIDAD/);
  const control = html.match(/aria-expanded="false" aria-controls="([^"]+)"[^>]*>Ver detalle horario/);
  assert.ok(control);
  const anexo = html.slice(html.indexOf(`<section id="${control[1]}"`));
  assert.match(anexo, /data-abierto="false" data-vacio="false"/);
  assert.match(anexo, /Responsable: Ana &lt;turno&gt;/);
  assert.equal([...anexo.matchAll(/<table\b/g)].length, 5);
  for (const [, cuerpo] of anexo.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)) {
    assert.deepEqual([...cuerpo.matchAll(/<th scope="row">([^<]+)<\/th>/g)].map(([, hora]) => hora),
      ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00"]);
  }
  assert.match(anexo, /Sí · FA/);
  assert.match(anexo, /· Fry/);
  assert.equal(enlaceFicha(html, "Volver al registro diario"), `${registro}?fecha=${fecha}&sistema=SMOLT_2`);
  assert.equal(enlaceFicha(html, "Semana anterior"), `${ficha}?fecha=2028-02-21&sistema=SMOLT_2`);
  assert.equal(enlaceFicha(html, "Semana siguiente"), `${ficha}?fecha=2028-03-06&sistema=SMOLT_2`);
  assert.equal(enlaceFicha(html, "Semana actual"), `${ficha}?fecha=${vista.props.hoy}&sistema=SMOLT_2`);
  assert.equal(enlaceFicha(html, "Exportar CSV (Excel)"), `/api${ficha}/csv?fecha=${fecha}`);
  assert.equal(route.metadata.title, "Parámetros · Ficha de Crianza | Control Total");
  const conClaves = gruposDinamicos.map((nodos) => nodos.map((nodo) => nodo.key).filter((key) => key !== null));
  assert.ok(conClaves.some((claves) => claves.length === 7), "debe inspeccionar la lista real de los siete días");
  for (const claves of conClaves) assert.equal(new Set(claves).size, claves.length, claves.join(", "));
  assert.deepEqual(errores.mock.calls.map(({ arguments: args }) => args), []);
  assert.deepEqual(avisos.mock.calls.map(({ arguments: args }) => args), []);
});

test("ficha sin sistema válido: navegación sin sistema, rollover de año y controles de borde", async () => {
  for (const params of [{ fecha: "2025-01-01" }, { fecha: "2025-01-01", sistema: ["FRY", "SMOLT_2"] }]) {
    const { page, search } = fixture({ params, semana: semanaFixture(params.fecha) });
    const html = renderToStaticMarkup(await page(ficha).default({ searchParams: search }));
    assert.match(html, /Lunes 30\/12\/2024 – Domingo 05\/01\/2025/);
    assert.match(html, /No hay mediciones de parámetros en esta semana/);
    assert.match(html, /data-vacio="true"/);
    assert.doesNotMatch(html, /sistema=|name="sistema"|Ver detalle horario/);
    assert.equal(enlaceFicha(html, "Semana anterior"), `${ficha}?fecha=2024-12-23`);
    assert.equal(enlaceFicha(html, "Semana siguiente"), `${ficha}?fecha=2025-01-06`);
    assert.equal(enlaceFicha(html, "Volver al registro diario"), `${registro}?fecha=2025-01-01`);
  }
  for (const [fecha, bloqueada] of [["0001-01-01", "Semana anterior"], ["9999-12-31", "Semana siguiente"]]) {
    const { page, search } = fixture({ params: { fecha }, semana: semanaFixture(fecha) });
    const html = renderToStaticMarkup(await page(ficha).default({ searchParams: search }));
    assert.match(html, new RegExp(`aria-disabled="true"[^>]*>${bloqueada}</span>`));
    assert.doesNotMatch(html, /href="[^"]*%2B0?10000/);
  }
});

test("ficha con solo flujo abierto: avisa que no hay mediciones pero incluye el anexo", async () => {
  const { page, search } = fixture({ semana: semanaFixture(fecha, { conDatos: true, soloFA: true }) });
  const html = renderToStaticMarkup(await page(ficha).default({ searchParams: search }));
  assert.match(html, /No hay mediciones de parámetros en esta semana/);
  assert.match(html, /data-abierto="false" data-vacio="false"/);
  assert.match(html, /Sí · FA/);
  assert.doesNotMatch(html, /class="ficha-valor"/);
});

test("ficha: fecha repetida vuelve a hoy de Santiago; error de consulta no publica detalles ni exportación", async () => {
  const { page, search, events, prisma } = fixture({
    params: { fecha: [fecha, fecha], sistema: "FRY" }, semana: new Error("detalle del driver privado"),
  });
  const vista = await page(ficha).default({ searchParams: search });
  assert.deepEqual(events, ["auth", "autorizado", "search", "prisma", "consultas", ["semana", prisma, vista.props.hoy]]);
  const html = renderToStaticMarkup(vista);
  assert.match(html, /La fecha de la URL no es válida/);
  assert.match(html, /No se pudo consultar la Ficha de Crianza/);
  assert.doesNotMatch(html, /detalle del driver privado|Exportar CSV|Exportar PDF|Copiar captura/);
  assert.equal(enlaceFicha(html, "Corregir URL"), `${ficha}?fecha=${vista.props.hoy}&sistema=FRY`);
});

async function assertMenu({ pathname, search, suffix, active, title }) {
  const load = moduleLoader({
    "next/link": link,
    "next/navigation": { usePathname: () => pathname, useSearchParams: () => new URLSearchParams(search) },
    "@/lib/auth": { requireAuthorizedUser: async () => ({ email: "qa@example.invalid" }) },
    "@/components/auth/logout-form": { LogoutForm: () => null },
  });
  const Layout = load("src/app/(app)/layout.tsx").default;
  const html = renderToStaticMarkup(await Layout({ children: null }));
  assert.match(html.match(/<header\b[\s\S]*?<\/header>/)[0], new RegExp(`>${title}<`));
  const controls = [];
  for (const label of ["Navegación principal", "Navegación móvil"]) {
    const contexto = `${label}: ${pathname}?${search}`;
    const nav = [...html.matchAll(/<nav\b([^>]*)>([\s\S]*?)<\/nav>/g)].find(([, attrs]) => attrs.includes(`aria-label="${label}"`));
    assert.ok(nav, contexto);
    const button = nav[2].match(/<button\b([^>]*)>[\s\S]*?Parámetros[\s\S]*?<\/button>/);
    assert.ok(button, contexto);
    assert.match(button[1], new RegExp(`aria-expanded="${active}"`), contexto);
    const id = button[1].match(/aria-controls="([^"]+)"/)?.[1];
    assert.ok(id, contexto);
    controls.push(id);
    // El primer ul exterior puede envolver al submenú; buscamos desde el botón.
    const submenu = nav[2].slice(button.index + button[0].length).match(/^\s*<ul\b([^>]*)>([\s\S]*?)<\/ul>/);
    assert.ok(submenu, contexto);
    assert.ok(submenu[1].includes(`id="${id}"`), contexto);
    assert.equal(/\bhidden=""/.test(submenu[1]), !active, contexto);
    const links = [...submenu[2].matchAll(/<a\b([^>]*)>([^<]+)<\/a>/g)].map(([, attrs, text]) => ({
      text, href: attrs.match(/\bhref="([^"]+)"/)?.[1].replaceAll("&amp;", "&"), current: attrs.includes('aria-current="page"'),
    }));
    assert.deepEqual(links, [
      { text: "Registro diario", href: registro + suffix, current: active && pathname === registro },
      { text: "Ficha de Crianza", href: ficha + suffix, current: active && pathname === ficha },
    ], contexto);
  }
  assert.notEqual(controls[0], controls[1]);
}

const rutasDelMenu = [
  [registro, "Parámetros · Registro diario"],
  [ficha, "Parámetros · Ficha de Crianza"],
];

test("menú lateral y móvil: ambas rutas conservan fecha/sistema válidos y señalan el enlace activo", async () => {
  for (const [pathname, title] of rutasDelMenu) {
    await assertMenu({ pathname, title, active: true,
      search: `extra=ignorar&sistema=SMOLT_2&fecha=${fecha}`, suffix: `?fecha=${fecha}&sistema=SMOLT_2` });
  }
});

test("menú lateral y móvil: omiten parámetros repetidos, inválidos o ausentes sin perder el otro válido", async () => {
  for (const [pathname, title] of rutasDelMenu) {
    for (const [search, suffix] of [
      ["", ""],
      ["fecha=2027-02-29&sistema=fry", ""],
      [`fecha=${fecha}&fecha=${fecha}&sistema=FRY`, "?sistema=FRY"],
      [`fecha=${fecha}&sistema=FRY&sistema=ONGROWING`, `?fecha=${fecha}`],
      [`fecha=2027-02-29&sistema=HATCHERY`, "?sistema=HATCHERY"],
      [`fecha=${fecha}&sistema=`, `?fecha=${fecha}`],
    ]) await assertMenu({ pathname, title, active: true, search, suffix });
  }
});

test("menú lateral y móvil: fuera de las dos rutas se muestran enlaces predeterminados sin contexto ajeno", async () => {
  for (const [pathname, title] of [["/eventos", "Eventos"], [`${ficha}/extra`, "Control Total"]]) {
    await assertMenu({ pathname, title, active: false, search: `fecha=${fecha}&sistema=SMOLT_2`, suffix: "" });
  }
});

test("registro: el borrador de Fry aumenta solo su contador, no el de Ongrowing con flujo abierto", () => {
  const search = { fecha, hoy: fecha, sistema: "FRY" };
  const load = moduleLoader({
    "next/link": link,
    "./use-jornada": { useJornada: () => ({
      dia, configuracion: dia.configuracion, search,
      filas: { "04:00": { valores: { "TEMP:GENERAL": "0" } } }, soloLectura: [],
    }) },
    "./cabecera-jornada": {
      ConfigurarPuntos: () => null, NavegacionFecha: () => null, ResponsableJornada: () => null,
    },
    "./tabla-jornada": { TablaJornada: () => null },
  });
  const { calcularDia } = load("src/lib/parametros-rutina/calculations.ts");
  const { configuracionPredeterminada } = load("src/lib/parametros-rutina/constants.ts");
  const muestras = [
    { sistema: "FRY", hora: "00:00", flujoAbierto: null, mediciones: [{ codigo: "TEMP", punto: "GENERAL", valor: "12" }] },
    ...["00:00", "04:00"].map((hora) => ({ sistema: "ONGROWING", hora, flujoAbierto: true, mediciones: [] })),
  ];
  const dia = { muestras, configuracion: configuracionPredeterminada(), promedios: calcularDia(muestras) };
  const { RegistroDiario } = load("src/components/parametros/registro-diario.tsx");
  const html = renderToStaticMarkup(createElement(RegistroDiario, { search, lectura: { id: "qa", dia } }));
  const tab = (name) => [...html.matchAll(/<a\b([^>]*)>([^<]+)([\s\S]*?)<\/a>/g)]
    .find(([, , label]) => label === name);
  assert.match(tab("Fry")?.[1] ?? "", /aria-current="page"/);
  assert.match(tab("Fry")?.[3] ?? "", />2\/6<\/span>/);
  assert.doesNotMatch(tab("Ongrowing")?.[1] ?? "", /aria-current/);
  assert.match(tab("Ongrowing")?.[3] ?? "", />1\/6<\/span>/);
});

function fixtureRegistroDiario() {
  const load = moduleLoader({
    "next/link": link,
    "./use-jornada": { useJornada: (search, { dia }) => ({
      search, dia, configuracion: dia.configuracion, filas: {}, soloLectura: [],
      estadoFila: () => "Sin cambios pendientes",
    }) },
  });
  const { calcularDia } = load("src/lib/parametros-rutina/calculations.ts");
  const { configuracionPredeterminada } = load("src/lib/parametros-rutina/constants.ts");
  const { RegistroDiario } = load("src/components/parametros/registro-diario.tsx");
  const dia = {
    fecha, updatedAt: null, origenConfiguracion: { tipo: "default", fecha: null },
    configuracion: configuracionPredeterminada(), muestras: [], catalogo: [], promedios: calcularDia([]),
  };
  const props = (sistema) => ({ search: { fecha, hoy: fecha, sistema }, lectura: { id: "qa", dia } });
  return { load, RegistroDiario, props };
}

// No normalizar con React.Children: interesa la .key original dentro de cada grupo.
function* gruposHermanos(children) {
  const nodos = Array.isArray(children) ? children : [children];
  yield nodos.filter(isValidElement);
  for (const nodo of nodos) {
    if (Array.isArray(nodo)) yield* gruposHermanos(nodo);
    else if (isValidElement(nodo)) yield* gruposHermanos(nodo.props.children);
  }
}

test("registro: responsable, configuración y tabla tienen claves únicas entre hermanos", async (t) => {
  const { load, RegistroDiario, props } = fixtureRegistroDiario();
  const { ResponsableJornada, ConfigurarPuntos } = load("src/components/parametros/cabecera-jornada.tsx");
  const { TablaJornada } = load("src/components/parametros/tabla-jornada.tsx");
  for (const sistema of ["FRY", "ONGROWING", "SMOLT_1", "SMOLT_2"]) {
    await t.test(sistema, () => {
      const grupos = [...gruposHermanos(RegistroDiario(props(sistema)))];
      for (const tipo of [ResponsableJornada, ConfigurarPuntos, TablaJornada]) {
        const coincidencias = grupos.flatMap((hermanos) => hermanos
          .filter((nodo) => nodo.type === tipo).map((nodo) => ({ nodo, hermanos })));
        assert.equal(coincidencias.length, 1, `${tipo.name} debe aparecer una vez`);
        const [{ nodo, hermanos }] = coincidencias;
        assert.equal(typeof nodo.key, "string", `${tipo.name} requiere clave explícita`);
        const colisiones = hermanos.filter((otro) => otro !== nodo && otro.key === nodo.key);
        assert.deepEqual(colisiones.map((otro) => otro.type.name ?? otro.type), [],
          `${tipo.name} comparte la clave ${nodo.key} con un hermano`);
      }
    });
  }
});

test("registro SSR: solo el panel de configuración del sistema activo y sus controles exactos", () => {
  const { RegistroDiario, props } = fixtureRegistroDiario();
  for (const [sistema, desde, hasta] of [
    ["HATCHERY"], ["FRY"], ["ONGROWING", 35, 49], ["SMOLT_1", 1, 8], ["SMOLT_2", 9, 20],
  ]) {
    const html = renderToStaticMarkup(createElement(RegistroDiario, props(sistema)));
    const paneles = [...html.matchAll(/<section\b[^>]*\baria-labelledby="configurar-puntos"[^>]*>[\s\S]*?<\/section>/g)];
    assert.equal(paneles.length, sistema === "HATCHERY" ? 0 : 1, sistema);
    const panel = paneles[0]?.[0] ?? "";
    assert.doesNotMatch(panel ? html.replace(panel, "") : html,
      /id="configurar-puntos"|aria-label="Estanque (?:de |[0-9])/, sistema);
    assert.deepEqual([...panel.matchAll(/<input\b[^>]*\baria-label="Estanque de ([^"]+)"/g)].map((m) => m[1]),
      sistema === "FRY" ? ["F1", "F2", "F3", "F4", "F5"] : [], sistema);
    assert.deepEqual([...panel.matchAll(/<button\b[^>]*\baria-label="Estanque ([^"]+)"/g)].map((m) => m[1]),
      desde === undefined ? [] : Array.from({ length: hasta - desde + 1 }, (_, i) => String(desde + i)), sistema);
  }
});

function fixtureVistasOxigeno() {
  const load = moduleLoader({ "next/link": link });
  const { calcularDia } = load("src/lib/parametros-rutina/calculations.ts");
  const { configuracionPredeterminada } = load("src/lib/parametros-rutina/constants.ts");
  const { columnasJornada } = load("src/components/parametros/modelo.ts");
  const { TablaJornada } = load("src/components/parametros/tabla-jornada.tsx");
  const { ConfigurarPuntos } = load("src/components/parametros/cabecera-jornada.tsx");
  const { DialogoOxigeno } = load("src/components/parametros/dialogo-oxigeno.tsx");
  const configuracion = configuracionPredeterminada();
  configuracion.fryEstanques.F2 = "Estanque Norte";
  configuracion.ongrowingEstanques = ["35", "49"];
  configuracion.smolt1Estanques = ["1"];
  const lectura = (codigo, punto, valor) => ({ codigo, punto, valor });
  const muestras = [
    { sistema: "FRY", hora: "00:00", flujoAbierto: null, mediciones: [
      lectura("TEMP", "GENERAL", "12"), lectura("O2", "F2", "5"), lectura("O2", "F9", "7"),
    ] },
    { sistema: "ONGROWING", hora: "00:00", flujoAbierto: true, mediciones: [
      lectura("O2", "ESTANQUE_1", "8"), lectura("O2", "ESTANQUE_35", "0"),
    ] },
    { sistema: "ONGROWING", hora: "04:00", flujoAbierto: null, mediciones: [lectura("O2", "ESTANQUE_49", "6")] },
  ];
  const editor = { dia: { configuracion, muestras, catalogo: [] }, configuracion, filas: {},
    estadoFila: () => "Sin cambios pendientes", noEditable: false, noBotones: false };
  const puntos = (sistema, filas) => columnasJornada(editor.dia, sistema, configuracion, filas).filter(({ codigo }) => codigo === "O2");
  const tabla = (sistema, filas = {}) => renderToStaticMarkup(createElement(TablaJornada, {
    sistema, editor: { ...editor, filas }, puntos: puntos(sistema, filas), resumen: calcularDia(muestras).find((c) => c.sistema === sistema).parametros,
  }));
  return { editor, tabla, puntos, ConfigurarPuntos, DialogoOxigeno };
}

test("tablas SSR: orden exacto por sistema; Fry usa F1–F5 y abre retirados debajo, no como columnas", () => {
  const { tabla } = fixtureVistasOxigeno();
  for (const [sistema, encabezados] of [
    ["HATCHERY", ["Hora", "Temp", "pH", "O₂"]],
    ["FRY", ["Hora", "Temp", "pH", "Salinidad", "F1", "F2", "F3", "F4", "F5", "Prom O₂"]],
    ["ONGROWING", ["Hora", "Flujo", "Temp", "pH", "Salinidad", "Prom O₂", "O₂"]],
    ...["SMOLT_1", "SMOLT_2"].map((sistema) => [sistema, ["Hora", "Temp", "pH", "Salinidad", "Prom O₂", "O₂"]]),
  ]) {
    const html = tabla(sistema);
    const thead = html.match(/<thead\b[^>]*>([\s\S]+?)<\/thead>/)[1];
    assert.deepEqual([...thead.matchAll(/<th scope="col"[^>]*>([^<]*)/g)].map((m) => m[1]), encabezados, sistema);
    const tbody = html.match(/<tbody>([\s\S]+?)<\/tbody>/)[1];
    assert.equal([...tbody.matchAll(/<tr\b/g)].length, 6, sistema);
    if (sistema === "FRY") {
      assert.match(thead, />F2<span[^>]*>Estanque Norte<\/span>/);
      assert.doesNotMatch(thead + tbody, /F9|Lecturas retiradas de Fry/);
      assert.match(tbody, /aria-label="Oxígeno F2, Fry, 00:00"[^>]*value="5"/);
      assert.match(html, /<\/table>[\s\S]*aria-haspopup="dialog" aria-label="Lecturas retiradas de Fry, 00:00"/);
      assert.doesNotMatch(html, /aria-label="Lecturas retiradas de Fry, 04:00"/);
    } else {
      assert.doesNotMatch(html, /Lecturas retiradas de Fry/);
    }
    if (sistema === "ONGROWING") {
      assert.match(tbody, /aria-label="Flujo abierto, Ongrowing, 00:00"[^>]*checked/);
      assert.match(tbody, />12<\/span><span[^>]*>De Fry<\/span>/);
      assert.doesNotMatch(tbody, /aria-label="Temperatura, Ongrowing, 00:00"/);
      assert.match(tbody, /aria-haspopup="dialog" aria-label="O₂ \(1\/2\), estanques activos con lectura, Ongrowing, 00:00"/);
    }
  }
});

test("configuración SSR: cinco etiquetas Fry y selectores con rango y estado accesible por sistema", () => {
  const { editor, ConfigurarPuntos } = fixtureVistasOxigeno();
  const vista = (sistema) => renderToStaticMarkup(createElement(ConfigurarPuntos, { sistema, editor, retirados: 1 }));
  const fry = vista("FRY");
  assert.deepEqual([...fry.matchAll(/aria-label="Estanque de (F\d)"[^>]*maxLength="20"/g)].map((m) => m[1]),
    ["F1", "F2", "F3", "F4", "F5"]);
  assert.match(fry, /aria-label="Estanque de F2"[^>]*value="Estanque Norte"/);
  assert.match(fry, /1 con lecturas retiradas/);
  for (const [sistema, desde, hasta, activos] of [
    ["ONGROWING", 35, 49, [35, 49]], ["SMOLT_1", 1, 8, [1]], ["SMOLT_2", 9, 20, []],
  ]) {
    const html = vista(sistema);
    assert.match(html, /role="group" aria-labelledby="configurar-puntos"/);
    assert.deepEqual([...html.matchAll(/aria-label="Estanque (\d+)" aria-pressed="(true|false)"/g)]
      .map(([, n, activo]) => [Number(n), activo === "true"]),
    Array.from({ length: hasta - desde + 1 }, (_, i) => [desde + i, activos.includes(desde + i)]));
  }
});

test("validación inline SSR de la celda: aria-describedby solo para inválida, blanco y cero siguen siendo distintos", () => {
  const { tabla } = fixtureVistasOxigeno();
  const html = tabla("HATCHERY", { "00:00": { valores: {
    "TEMP:GENERAL": "1e3", "PH:GENERAL": "   ", "O2:GENERAL": "0",
  } } });
  const input = (label) => html.match(new RegExp(`<input[^>]*aria-label="${label}, Hatchery, 00:00"[^>]*>`))[0];
  const temp = input("Temperatura");
  assert.match(temp, /aria-invalid="true"/);
  const id = temp.match(/aria-describedby="([^"]+)"/)[1];
  assert.ok(html.includes(`id="${id}"`));
  assert.match(html, /Usa hasta ocho dígitos enteros y cuatro decimales/);
  assert.match(input("pH"), /aria-invalid="false"[^>]*value="   "/);
  assert.match(input("Oxígeno"), /aria-invalid="false"[^>]*value="0"/);
  assert.doesNotMatch(input("pH") + input("Oxígeno"), /aria-describedby/);
});

test("modal SSR: relaciones accesibles, sección de retirados independiente y cobertura por hora", () => {
  const { editor, puntos, DialogoOxigeno } = fixtureVistasOxigeno();
  const vista = (sistema, hora) => renderToStaticMarkup(createElement(DialogoOxigeno, {
    sistema, seleccion: { hora }, columnas: puntos(sistema), promedio: "4.0", editor, focoAlternativo: { current: null },
  }));
  const html = vista("ONGROWING", "00:00");
  const [, titulo, descripcion] = html.match(/<dialog\b[^>]*aria-labelledby="([^"]+)" aria-describedby="([^"]+)"/);
  assert.ok(html.includes(`<h2 id="${titulo}"`));
  assert.ok(html.includes(`<p id="${descripcion}"`));
  assert.match(html, /Oxígeno · Ongrowing · 00:00/);
  assert.match(html, /1\/2 estanques activos con lectura/);
  assert.match(html, /aria-label="Oxígeno, estanque 35, Ongrowing, 00:00"[^>]*value="0"/);
  assert.match(html, /aria-label="Oxígeno, estanque 49, Ongrowing, 00:00"[^>]*value=""/);
  assert.match(html, /aria-label="Limpiar oxígeno de estanque retirado 1, 00:00"/);
  assert.doesNotMatch(html, /aria-label="Oxígeno, estanque 1,/);
  assert.match(html, /<button\b[^>]*>Cerrar<\/button>/);
  assert.match(vista("ONGROWING", "04:00"), /1\/2 estanques activos con lectura/);
  assert.doesNotMatch(vista("ONGROWING", "04:00"), /Limpiar oxígeno/);
  const fry = vista("FRY", "00:00");
  assert.match(fry, /1\/5 sensores activos con lectura/);
  assert.match(fry, /aria-label="Limpiar oxígeno de sensor retirado F9, 00:00"/);
  assert.doesNotMatch(fry, /<input\b/);
});

test("handlers del modal sin DOM: Cerrar y Cancel (Esc) adelantan exactamente la fila antes de desmontar", () => {
  const load = moduleLoader({ react: {
    useRef: (current) => ({ current }), useLayoutEffect: () => {}, useId: () => "id-de-prueba",
  } });
  const { DialogoOxigeno } = load("src/components/parametros/dialogo-oxigeno.tsx");
  const eventos = [];
  const modal = DialogoOxigeno({
    sistema: "SMOLT_2", seleccion: { hora: "08:00" }, columnas: [], focoAlternativo: { current: null },
    editor: { filas: {}, estadoFila: () => "", vaciar: (destino) => eventos.push(destino) },
    alCerrar: () => eventos.push("cerrar"),
  });
  const cierre = modal.props.children[0].props.children.find((nodo) => nodo.type === "button");
  cierre.props.onClick();
  assert.deepEqual(eventos.splice(0), ["SMOLT_2:08:00", "cerrar"]);
  modal.props.onCancel({ preventDefault: () => eventos.push("cancelar comportamiento nativo") });
  assert.deepEqual(eventos, ["cancelar comportamiento nativo", "SMOLT_2:08:00", "cerrar"]);
});
