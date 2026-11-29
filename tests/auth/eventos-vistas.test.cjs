const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { moduleLoader } = require("./load-module.cjs");

const load = moduleLoader();
const { parseEventoSearch } = load("src/lib/eventos/search.ts");
const { queryEventos } = load("src/lib/eventos/queries.ts");
const { ESTANQUES_PENDIENTES, collectEstanqueChips, mergeEstanqueChips } = load("src/lib/eventos/estanque-chips.ts");
const { eventoDateNeedsOffset, eventoDuration } = load("src/lib/eventos/datetime.ts");
const { EVENTO_LIMITS, validateEvento } = load("src/lib/eventos/validation.ts");
const site = "945997b0-0cf0-4133-9773-d16b4a166a65";
const id = "96b516de-4cf6-454b-b558-241844258d84";
const closedId = "2c4c790a-3be9-4af0-830b-3dc1ef799ea7";
const rawFilters = { pisciculturaId: site, desde: "2026-07-15T08:00-04:00", estado: "todos", page: "2", pageSize: "2" };
const filters = { pisciculturaId: site, desde: new Date("2026-07-15T12:00:00Z"), hasta: undefined, estado: "todos", page: 2, pageSize: 2 };
const event = {
  id, inicio: new Date("2026-07-15T13:30:00.007Z"), fin: null, tipo: "Alarma", ocurrencias: 1,
  updatedAt: new Date("2026-07-15T13:30:00.008Z"), piscicultura: { id: site, nombre: "Centro de prueba" },
  observacion: "Lectura fuera de rango", estanques: [], personal: null, valor: null,
  parametro: null, categoria: null, condicion: null, area: null, motivo: null, submotivo: null,
};

function fixture({ missingDetail = false, total = 8, detailSubject = {} } = {}) {
  const panels = [];
  const reads = [];
  const tx = {};
  const Page = moduleLoader({
    "next/link": ({ prefetch, ...props }) => createElement("a", props),
    "@/components/layout/page-header": { PageHeader: () => null },
    "@/components/eventos/evento-mutation-panel": { EventoMutationPanel: (props) => { panels.push(props); return null; } },
    "@/lib/auth": { requireAuthorizedUser: async () => { reads.push("auth"); } },
    get ["@/lib/prisma"]() {
      reads.push("import");
      return { prisma: { $transaction: async (callback, options) => {
        reads.push(options);
        return callback(tx);
      } } };
    },
    "@/lib/eventos/queries": {
      queryPisciculturasFiltroEvento: async (db) => { reads.push(["pisciculturas", db]); return [event.piscicultura]; },
      queryEventos: async (db, data) => {
        reads.push(["list", db, data]);
        return { rows: [event, { ...event, id: closedId, fin: new Date("2026-07-15T14:30:00Z"), observacion: null }],
          total, page: data.page, pageSize: data.pageSize, hasNext: data.page * data.pageSize < total };
      },
      queryEventoDetalle: async (db, detailId) => {
        reads.push(["detail", db, detailId]);
        return missingDetail ? null
          : { ...event, ...detailSubject, id: detailId, fin: detailId === closedId ? new Date("2026-07-15T14:30:00Z") : null };
      },
      queryCatalogosActivosEvento: async (db) => {
        reads.push(["catalogs", db]);
        return { pisciculturas: [], parametros: [], categorias: [], condiciones: [], areas: [], motivos: [], submotivos: [] };
      },
    },
  })("src/app/(app)/eventos/page.tsx").default;
  return {
    panels, reads, tx,
    render: async (raw) => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(raw) })),
  };
}

function links(markup, label) {
  return Array.from(markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g))
    .filter(([, , content]) => content.split("<", 1)[0] === label)
    .map(([, attributes]) => attributes.match(/\bhref="([^"]+)"/)[1].replaceAll("&amp;", "&"));
}

function expectHref(href, params, hash = "") {
  assert.ok(href, "Falta el enlace esperado");
  const url = new URL(href, "http://localhost");
  assert.equal(url.pathname, "/eventos");
  assert.equal(url.hash, hash);
  assert.equal(url.searchParams.size, Object.keys(params).length, href);
  assert.deepEqual(Object.fromEntries(url.searchParams), params);
}

test("vista ausente, explícita, inválida o repetida: cambia el marcado, no las lecturas autorizadas", async () => {
  for (const [vista, expected] of [
    [undefined, "tarjetas"], ["tarjetas", "tarjetas"], ["tabla", "tabla"],
    ["", "tarjetas"], ["Tabla", "tarjetas"], ["desconocida", "tarjetas"],
    [["tabla", "tabla"], "tarjetas"], [["tabla", "tarjetas"], "tarjetas"],
  ]) {
    const raw = vista === undefined ? rawFilters : { ...rawFilters, vista };
    const parsed = parseEventoSearch(raw);
    assert.equal(parsed.values.vista, expected);
    assert.deepEqual(parsed.errors, {});
    assert.deepEqual(parsed.data, filters);
    const { render, reads, tx } = fixture();
    const html = await render(raw);
    assert.equal(html.includes("<table "), expected === "tabla");
    assert.equal(html.includes('aria-label="Tarjetas de eventos"'), expected === "tarjetas");
    assert.match(html, /Lectura fuera de rango/);
    assert.deepEqual(reads, [
      "auth", "import", { isolationLevel: "RepeatableRead" }, ["pisciculturas", tx], ["list", tx, filters],
    ]);
  }
  const duplicate = parseEventoSearch({ vista: "tabla", page: ["1", "2"], accion: ["editar", "editar"], detalle: id });
  assert.equal(duplicate.values.vista, "tabla");
  assert.equal(duplicate.data, undefined);
  assert.ok(duplicate.errors.page);
  assert.equal(duplicate.panel, undefined);
  assert.ok(duplicate.panelError);
});

test("tabla se conserva en GET, limpiar, paginar y en los enlaces de detalle y mutación", async () => {
  const { render, panels } = fixture();
  const html = await render({ ...rawFilters, vista: "tabla", detalle: id });
  const { estado, ...active } = rawFilters;
  const base = { ...active, vista: "tabla" };
  const get = html.match(/<form\b[^>]*method="get"[^>]*>([\s\S]*?)<\/form>/i);
  assert.ok(get);
  assert.match(get[0], /\baction="\/eventos"/);
  assert.match(get[1], /<input[^>]*type="hidden"[^>]*name="vista"[^>]*value="tabla"/);
  assert.doesNotMatch(get[1], /\bname="(?:page|detalle|accion)"/);
  expectHref(links(html, "Limpiar")[0], { vista: "tabla" });
  const { page, ...first } = base;
  expectHref(links(html, "Anterior")[0], { ...first, detalle: id }, "#evento-detalle");
  expectHref(links(html, "Siguiente")[0], { ...base, page: "3", detalle: id }, "#evento-detalle");
  expectHref(links(html, "Tarjetas")[0], { ...base, vista: "tarjetas", detalle: id }, "#evento-detalle");
  expectHref(links(html, "Nuevo evento")[0], { ...base, accion: "nuevo" });
  expectHref(links(html, "Volver al listado")[0], base, "#eventos-listado");
  expectHref(links(html, "Ver detalle")[0], { ...base, detalle: id }, "#evento-detalle");
  expectHref(links(html, "Editar")[0], { ...base, detalle: id, accion: "editar" });
  expectHref(links(html, "Cerrar")[0], { ...base, detalle: id, accion: "cerrar" });
  expectHref(links(html, "Reabrir")[0], { ...base, detalle: closedId, accion: "reabrir" });
  const outOfRange = await render({ ...rawFilters, vista: "tabla", page: "5", detalle: id });
  expectHref(links(outOfRange, "Ir a la última página disponible")[0], { ...base, page: "4", detalle: id }, "#evento-detalle");

  for (const [accion, detalle] of [["editar", id], ["cerrar", id], ["reabrir", closedId]]) {
    await render({ ...rawFilters, vista: "tabla", detalle, accion });
    const props = panels.at(-1);
    assert.equal(props.latest.event.expectedUpdatedAt, event.updatedAt.toISOString());
    expectHref(props.listHref, base);
    expectHref(props.detailHref, { ...base, detalle }, "#evento-detalle");
  }
  await render({ ...rawFilters, vista: "tabla", accion: "nuevo" });
  assert.equal(panels.at(-1).latest.mode, "nuevo");
  expectHref(panels.at(-1).listHref, base);
});

test("eliminar: enlaces de tarjetas, tabla y detalle, resumen sin catálogos y destino ajustado tras desaparecer", async () => {
  const { estado, ...active } = rawFilters;
  for (const vista of ["tarjetas", "tabla"]) {
    const base = { ...active, vista };
    const { render } = fixture();
    const html = await render({ ...rawFilters, vista, detalle: id });
    const deletionLinks = links(html, "Eliminar");
    assert.equal(deletionLinks.length, 3, "Dos filas o tarjetas y el panel de detalle");
    deletionLinks.forEach((href, index) => expectHref(href, { ...base, detalle: [id, id, closedId][index], accion: "eliminar" }));
    assert.match(html, /<p[^>]*role="status"[^>]*><\/p>/, "Existe una región de estado inicialmente vacía");
  }

  const base = { ...active, vista: "tabla" };
  const raw = { ...rawFilters, vista: "tabla", detalle: closedId, accion: "eliminar" };
  const { render, panels, reads, tx } = fixture({
    detailSubject: { parametro: { id, nombre: "Oxígeno", unidad: "mg/L" }, motivo: { id, nombre: "Otro motivo" } },
  });
  await render(raw);
  const { latest, listHref, deleteReturnHref } = panels.at(-1);
  assert.equal(latest.mode, "eliminar");
  assert.deepEqual(latest.event, {
    id: closedId, expectedUpdatedAt: event.updatedAt.toISOString(), piscicultura: event.piscicultura.nombre,
    inicio: { local: "2026-07-15T09:30:00.007", offset: "UTC-04:00", iso: "2026-07-15T13:30:00.007Z" },
    fin: { local: "2026-07-15T10:30:00.000", offset: "UTC-04:00", iso: "2026-07-15T14:30:00.000Z" },
    tipo: "Alarma", subject: { label: "Parámetro", name: "Oxígeno" },
  });
  assert.deepEqual(reads, [
    "auth", "import", { isolationLevel: "RepeatableRead" }, ["pisciculturas", tx], ["list", tx, filters], ["detail", tx, closedId],
  ]);
  expectHref(listHref, base);
  assert.equal(deleteReturnHref, undefined, "No debe usar un total que aún contiene el registro");

  const gone = fixture({ missingDetail: true, total: 1 });
  await gone.render(raw);
  assert.equal(gone.panels.at(-1).latest, null);
  const { page, ...first } = base;
  expectHref(gone.panels.at(-1).deleteReturnHref, first);

  for (const invalid of [{ ...raw, accion: ["eliminar", "eliminar"] }, { ...raw, detalle: "no-uuid" }]) {
    const rejected = fixture();
    assert.match(await rejected.render(invalid), /La acción o el identificador del evento no es válido/);
    assert.deepEqual(rejected.panels, []);
    assert.ok(!rejected.reads.some((read) => Array.isArray(read) && (read[0] === "detail" || read[0] === "catalogs")));
  }
});

test("la proyección del listado incluye observación textual y nula sin cambiar filtro, orden o paginación", async () => {
  const where = { pisciculturaId: site, OR: [{ fin: null }, { fin: { gt: filters.desde } }] };
  const db = { eventoOperacional: {
    count: async (args) => { assert.deepEqual(args, { where }); return 5; },
    findMany: async ({ select, ...args }) => {
      assert.equal(select.observacion, true);
      assert.deepEqual(args, { where, orderBy: [{ inicio: "desc" }, { id: "desc" }], skip: 2, take: 2 });
      return [{ id, observacion: "Línea 1\nLínea 2", estanques: [] }, { id: closedId, observacion: null, estanques: [] }];
    },
  } };
  const { rows, ...result } = await queryEventos(db, parseEventoSearch({ ...rawFilters, vista: "tabla" }).data);
  assert.deepEqual(rows.map(({ observacion }) => observacion), ["Línea 1\nLínea 2", null]);
  assert.deepEqual(result, { page: 2, pageSize: 2, total: 5, hasNext: true });
});

test("chips mezclan separadores y llevan el pendiente sin blur al formulario sin perder la grafía histórica", () => {
  const historical = " A\u0301   1 ";
  const pending = "á 1, B 2; c 3\r\nb 2\n  D\t4 ;";
  assert.deepEqual(mergeEstanqueChips([historical], pending), {
    entries: [historical, "B 2", "c 3", "D 4"], additions: ["B 2", "c 3", "D 4"], error: undefined,
  });
  const form = new FormData();
  form.append("estanques", historical);
  form.set(ESTANQUES_PENDIENTES, pending);
  form.set("expectedUpdatedAt", event.updatedAt.toISOString());
  collectEstanqueChips(form);
  assert.deepEqual(form.getAll("estanques"), [historical, "B 2", "c 3", "D 4"]);
  assert.equal(form.has(ESTANQUES_PENDIENTES), false);
  assert.equal(form.get("expectedUpdatedAt"), event.updatedAt.toISOString());
});

test("chips validan el borde de cantidad y longitud sin truncar un envío inválido", () => {
  const { estanque: maxLength, estanques: maxCount } = EVENTO_LIMITS;
  const originals = Array.from({ length: maxCount - 1 }, (_, index) => `E${index}`);
  const exact = "á".repeat(maxLength);
  const valid = mergeEstanqueChips(originals, `e0, ${exact}`);
  assert.equal(valid.error, undefined);
  assert.equal(valid.entries.length, maxCount);
  assert.deepEqual(valid.additions, [exact]);
  const long = exact + "á";
  for (const [pending, error] of [[`${exact}; uno más`, /Máximo/], [long, /caracteres/], ["A\0B", /caracteres/]]) {
    const merged = mergeEstanqueChips(originals, pending);
    assert.match(merged.error, error);
    const form = new FormData();
    form.set("pisciculturaId", site);
    form.set("tipo", "Alarma");
    form.set("inicio", event.inicio.toISOString());
    originals.forEach((label) => form.append("estanques", label));
    form.set(ESTANQUES_PENDIENTES, pending);
    collectEstanqueChips(form);
    assert.deepEqual(form.getAll("estanques"), merged.entries);
    assert.ok(validateEvento(form).errors.estanques);
  }
});

test("duración usa instantes y reloj explícito, incluso durante cambios de hora de Santiago", () => {
  const early = Date.parse("2026-04-04T23:30:00.007-03:00");
  const late = Date.parse("2026-04-04T23:30:00.007-04:00");
  assert.equal(eventoDuration(early, late, late + 86_400_000), "1 h");
  assert.equal(eventoDuration(early, null, late + 61_000), "En curso · 1 h 1 min 1 s");
  assert.equal(eventoDuration(early, null, early - 1), "En curso · 0 s");
  assert.equal(eventoDuration(early, early + 999, late), "< 1 s");
  assert.equal(eventoDuration(early, early, late), null);
  assert.equal(eventoDuration(late, early, late), null);
  assert.equal(eventoDateNeedsOffset("2026-04-04T23:30"), true);
  assert.equal(eventoDateNeedsOffset("2026-09-06T00:30"), true);
  assert.equal(eventoDateNeedsOffset("2026-07-15T09:30"), false);
  assert.equal(eventoDateNeedsOffset("2026-02-30T09:30"), false);
});
