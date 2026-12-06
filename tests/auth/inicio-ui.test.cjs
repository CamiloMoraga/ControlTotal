const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setImmediate } = require("node:timers/promises");
const { createElement } = require("react");
const { renderToReadableStream, renderToStaticMarkup } = require("react-dom/server");
const { moduleLoader } = require("./load-module.cjs");

const id = "96b516de-4cf6-454b-b558-241844258d84";
const detalleHref = `/eventos?vista=tarjetas&detalle=${id}#evento-detalle`;
const sistemas = ["HATCHERY", "FRY", "ONGROWING", "SMOLT_1", "SMOLT_2"];

function resumen(conDatos) {
  const totales = conDatos
    ? { totalActivas: 4, ok: 2, intermitentes: 1, fallas: 1, afectadas: 2, porcentajeAfectacion: 50 }
    : { totalActivas: 0, ok: 0, intermitentes: 0, fallas: 0, afectadas: 0, porcentajeAfectacion: 0 };
  return {
    hoyStr: "2026-07-15",
    fechaCierreReporte: "2026-07-16",
    eventos: {
      totalEnCurso: conDatos ? 4 : 0,
      porTipo: { fallas: +conDatos, alarmas: +conDatos, incidencias: +conDatos, sinTipo: +conDatos },
      recientes: conDatos ? [{
        id, tipo: "Alarma", piscicultura: { id, nombre: "Rahue", ciudad: "Ciudad QA" },
        motivo: { nombre: "Caudal" }, submotivo: { nombre: "Bajo flujo" },
        parametro: { nombre: "Oxígeno", unidad: "mg/L" }, valor: "0", duracion: "En curso · 1 h 5 min",
        href: detalleHref,
      }] : [],
    },
    camaras: {
      totales,
      centrosAfectados: conDatos ? [{ pisciculturaId: id, nombre: "Rahue", ...totales }] : [],
    },
    reporte: {
      fechaEmision: "2026-07-16", rango: "15/07/2026 07:30 a 16/07/2026 07:30", existe: conDatos,
      responsables: conDatos ? [" Ana QA ", "", "Luis QA"] : ["", "", ""],
      centrosConNovedades: conDatos ? 2 : 0, eventosEnVentana: conDatos ? 9 : 0,
    },
    bitacora: [
      { codigo: "SANTA_JUANA", nombre: "Santa Juana", tieneRegistro: conDatos, personal: conDatos ? "Tarde: Eva QA" : null },
      { codigo: "RAHUE", nombre: "Rahue", tieneRegistro: conDatos, personal: null },
      { codigo: "PCC", nombre: "PCC", tieneRegistro: false, personal: null },
    ],
    parametros: {
      existeJornada: conDatos, responsable: conDatos ? "Luz QA" : null,
      horariosCompletados: conDatos ? 3 : 0, horariosTotales: 30,
      sistemas: sistemas.map((sistema, i) => ({
        sistema, horariosTotales: 6, horariosCompletados: conDatos ? [2, 1, 0, 0, 0][i] : 0,
      })),
    },
  };
}

function fixture({ autorizar = async () => {}, consultar = () => resumen(true), abrir = () => ({}) } = {}) {
  const pasos = [];
  const load = moduleLoader({
    "next/link": ({ href, prefetch, ...props }) => {
      assert.equal(prefetch, false, "Inicio no precarga enlaces privados");
      return createElement("a", { href, ...props });
    },
    "@/lib/auth": { requireAuthorizedUser: async () => {
      pasos.push("auth:inicio");
      await autorizar();
      pasos.push("auth:resuelta");
    } },
    get ["@/lib/prisma"]() {
      pasos.push("prisma:importar");
      return { prisma: abrir() };
    },
    "@/lib/inicio/queries": { getResumenInicio: async (prisma) => {
      pasos.push("prisma:consultar");
      return consultar(prisma);
    } },
  });
  return { Page: load("src/app/(app)/page.tsx").default, pasos };
}

// SSR del árbol real y su hijo asíncrono, sin navegador, runtime RSC de Next ni JSDOM.
async function html(view) {
  const stream = await renderToReadableStream(view);
  await stream.allReady;
  return (await new Response(stream).text()).replace(/<!--.*?-->/gs, "");
}

const links = (markup) => [...markup.matchAll(/<a\b[^>]* href="([^"]+)"/g)]
  .map(([, href]) => href.replaceAll("&amp;", "&"));

function seccion(markup, atributo) {
  const section = [...markup.matchAll(/<section\b[^>]*>.*?<\/section>/gs)]
    .map(([tag]) => tag).find((tag) => tag.slice(0, tag.indexOf(">")).includes(atributo));
  assert.ok(section, `Falta sección ${atributo}`);
  return section;
}

test("Inicio espera Auth antes de importar y consultar Prisma; ofrece fallback accesible", async () => {
  const gate = Promise.withResolvers();
  const db = {};
  const { Page, pasos } = fixture({ autorizar: () => gate.promise, abrir: () => db, consultar: (arg) => {
    assert.equal(arg, db);
    return resumen(true);
  } });
  assert.deepEqual(pasos, [], "Cargar el módulo no importa Prisma");
  const pendiente = Page();
  try {
    assert.equal(await Promise.race([pendiente.then(() => "resuelta"), setImmediate("pendiente")]), "pendiente");
    assert.deepEqual(pasos, ["auth:inicio"]);
  } finally {
    gate.resolve();
  }
  const view = await pendiente;
  assert.match(renderToStaticMarkup(view.props.fallback), /role="status"[^>]*>Cargando resumen de Inicio/);
  await html(view);
  assert.deepEqual(pasos, ["auth:inicio", "auth:resuelta", "prisma:importar", "prisma:consultar"]);
});

for (const reason of ["session", "denied", "unavailable"]) {
  test(`Inicio propaga rechazo de Auth (${reason}) sin importar ni consultar Prisma`, async () => {
    const rechazo = Object.assign(new Error("redirect"), { destination: `/login?reason=${reason}` });
    const { Page, pasos } = fixture({ autorizar: async () => { throw rechazo; } });
    await assert.rejects(Page(), (error) => error === rechazo);
    assert.deepEqual(pasos, ["auth:inicio"]);
  });
}

test("Inicio con datos: 4 KPI, 5 paneles, accesos y detalle con ancla", async () => {
  const { Page } = fixture();
  const markup = await html(await Page());
  assert.match(markup, /<h1[^>]*>Inicio<\/h1>/);
  assert.match(markup, /<time[^>]*dateTime="2026-07-15"[^>]*>Miércoles 15\/07\/2026<\/time>/i);
  assert.doesNotMatch(markup, /Ciudad QA|America\/Santiago|\b(?:UTC|GMT|TZ)\b|Zona horaria/i);
  const quick = markup.match(/<nav aria-label="Accesos rápidos"[^>]*>.*?<\/nav>/s)?.[0];
  assert.ok(quick);
  assert.deepEqual(links(quick), ["/estadisticas", "/historico", "/parametros/ficha-crianza"]);

  const kpis = seccion(markup, 'aria-label="Indicadores operacionales"');
  assert.deepEqual(links(kpis), ["/eventos?estado=abierto", "/camaras", "/reportes", "/bitacora"]);
  for (const pattern of [
    /Eventos en curso<\/h2>.*?>4<\/p>.*?1 Falla.*?1 Alarma.*?1 Incidencia.*?1 Sin tipo/s,
    /Cámaras<\/h2>.*?50% de afectación.*?1 falla.*?1 interm\..*?de 4 activas/s,
    /Reporte<\/h2>.*?16\/07\/2026.*?Guardado.*?9 eventos/s,
    /Bitácora<\/h2>.*?2\/3.*?Centros con registro hoy/s,
  ]) assert.match(kpis, pattern);

  assert.deepEqual([...markup.matchAll(/<section aria-labelledby="(inicio-[^"]+)"/g)].map(([, name]) => name),
    ["inicio-eventos", "inicio-camaras", "inicio-reporte", "inicio-bitacora", "inicio-parametros"]);
  const panel = (name) => seccion(markup, `aria-labelledby="inicio-${name}"`);
  const eventos = panel("eventos");
  assert.match(eventos, /Eventos en curso más recientes.*?Alarma.*?Rahue.*?Caudal \/ Bajo flujo.*?Oxígeno: 0 mg\/L.*?En curso · 1 h 5 min.*?Ver detalle/s);
  assert.deepEqual(links(eventos), [detalleHref, "/eventos?estado=abierto"]);
  assert.match(panel("camaras"), /Rahue.*?1 falla · 1 intermitentes.*?50% de afectación/s);
  assert.deepEqual(links(panel("camaras")), ["/camaras"]);
  assert.match(panel("reporte"), /15\/07\/2026 07:30 a 16\/07\/2026 07:30.*?Ana QA · Luis QA.*?Centros con novedades.*?>2<\/dd>/s);
  assert.deepEqual(links(panel("reporte")), ["/reportes"]);
  assert.match(panel("bitacora"), /Santa Juana.*?Tarde: Eva QA.*?Rahue.*?Registro sin personal.*?PCC.*?Sin registro hoy/s);
  assert.deepEqual(links(panel("bitacora")), ["/bitacora"]);
  const parametros = panel("parametros");
  assert.match(parametros, /Parámetros · Santa Juana \(hoy\).*?Responsable: Luz QA.*?Hatchery.*?2\/6.*?Fry.*?1\/6.*?Ongrowing.*?0\/6.*?Smolt 1.*?Smolt 2.*?3\/30/s);
  assert.deepEqual(links(parametros), ["/parametros", "/parametros/ficha-crianza"]);
});

test("Inicio vacío conserva indicadores, paneles y accesos sin inventar actividad", async () => {
  const { Page } = fixture({ consultar: () => resumen(false) });
  const markup = await html(await Page());
  const kpis = seccion(markup, 'aria-label="Indicadores operacionales"');
  assert.equal(links(kpis).length, 4);
  assert.match(kpis, /Eventos en curso<\/h2>.*?>0<\/p>.*?0% de afectación.*?Sin iniciar.*?0 eventos.*?0\/3/s);
  assert.doesNotMatch(kpis, /Sin tipo|100% OK/);
  for (const [name, text] of [
    ["eventos", /Sin eventos en curso/], ["camaras", /Todas las cámaras activas están operativas/],
    ["reporte", /Sin responsables asignados.*?Centros con novedades.*?>0<\/dd>/s],
    ["bitacora", /Santa Juana.*?Sin registro hoy.*?Rahue.*?Sin registro hoy.*?PCC.*?Sin registro hoy/s],
    ["parametros", /Sin jornada registrada.*?Total de horarios registrados.*?0\/30/s],
  ]) {
    const section = seccion(markup, `aria-labelledby="inicio-${name}"`);
    assert.match(section, text);
    assert.ok(links(section).length > 0, `Faltan accesos de ${name}`);
  }
  assert.doesNotMatch(markup, /Ver detalle|Ciudad QA|America\/Santiago|Zona horaria/);
});

for (const origen of ["importación", "consulta"]) {
  test(`Inicio ante error de ${origen} solo muestra mensaje genérico y enlace de recarga`, async () => {
    const falla = () => { throw new Error("detalle interno de infraestructura QA"); };
    const { Page, pasos } = fixture(origen === "consulta" ? { consultar: falla } : { abrir: falla });
    const markup = await html(await Page());
    const error = seccion(markup, 'aria-labelledby="inicio-no-disponible"');
    assert.match(error, /No se pudo cargar el resumen de Inicio.*?Intenta nuevamente en unos momentos\..*?Recargar Inicio/s);
    assert.deepEqual(links(error), ["/"]);
    assert.doesNotMatch(markup, /detalle interno|Indicadores operacionales|Cargando resumen/);
    assert.deepEqual(pasos, ["auth:inicio", "auth:resuelta", "prisma:importar",
      ...(origen === "consulta" ? ["prisma:consultar"] : [])]);
  });
}
