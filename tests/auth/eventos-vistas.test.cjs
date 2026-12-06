const { test } = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { createElement, isValidElement } = React;
const { renderToStaticMarkup } = require("react-dom/server");
const { moduleLoader } = require("./load-module.cjs");

const load = moduleLoader();
const { parseEventoSearch } = load("src/lib/eventos/search.ts");
const { queryEventos } = load("src/lib/eventos/queries.ts");
const { ESTANQUES_PENDIENTES, collectEstanqueChips, mergeEstanqueChips } = load("src/lib/eventos/estanque-chips.ts");
const { eventoDateNeedsOffset, eventoDateValue, eventoDuration } = load("src/lib/eventos/datetime.ts");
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
    "next/navigation": { useRouter: () => ({}) },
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

function findNode(node, predicate) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findNode(child, predicate);
      if (found) return found;
    }
  } else if (isValidElement(node)) {
    return predicate(node) ? node : findNode(node.props.children, predicate);
  }
}

function mockGlobal(t, name, value) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]);
}

// Monta una instancia lógica y expone los efectos; no simula el DOM ni el planificador de React.
function hookFixture(extra = {}) {
  const slots = [];
  let next, effects, layouts;
  return {
    react: { ...React, ...extra, useState(initial) {
      const index = next++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], (value) => {
        slots[index] = typeof value === "function" ? value(slots[index]) : value;
      }];
    }, useRef(initial) {
      const index = next++;
      return slots[index] ??= { current: initial };
    }, useEffect: (effect) => effects.push(effect), useLayoutEffect: (effect) => layouts.push(effect) },
    draw(Component, props) {
      next = 0;
      effects = [];
      layouts = [];
      return Component(props);
    },
    commit: () => [...layouts, ...effects].map((effect) => effect()).filter(Boolean),
  };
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

test("tabla se conserva al limpiar, paginar y seguir enlaces de detalle y mutación", async () => {
  const { render, panels } = fixture();
  const html = await render({ ...rawFilters, vista: "tabla", detalle: id });
  const times = [...html.matchAll(/<time\b[^>]*dateTime="([^"]+)"[^>]*>([^<]+)<\/time>/g)];
  assert.ok(times.length >= 3, "La tabla y el detalle muestran los instantes");
  for (const [, iso, etiqueta] of times) {
    assert.equal(etiqueta, iso === "2026-07-15T14:30:00.000Z" ? "15/07/2026 10:30" : "15/07/2026 09:30");
  }
  const { estado, ...active } = rawFilters;
  const base = { ...active, vista: "tabla" };
  expectHref(links(html, "Limpiar filtros")[0], { vista: "tabla" });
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
    assert.match(html, /<p[^>]*role="status"[^>]*aria-live="polite"[^>]*aria-atomic="true"[^>]*><\/p>/,
      "Existe una región de aviso inicialmente vacía");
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
  const daily = fixture({ missingDetail: true, total: 1 });
  await daily.render({ ...raw, dia: "2026-11-29", estado: "finalizado" });
  expectHref(daily.panels.at(-1).deleteReturnHref,
    { vista: "tabla", pisciculturaId: site, estado: "finalizado", dia: "2026-11-29", pageSize: "2" });

  for (const invalid of [{ ...raw, accion: ["eliminar", "eliminar"] }, { ...raw, detalle: "no-uuid" }]) {
    const rejected = fixture();
    assert.match(await rejected.render(invalid), /La acción o el identificador del evento no es válido/);
    assert.deepEqual(rejected.panels, []);
    assert.ok(!rejected.reads.some((read) => Array.isArray(read) && (read[0] === "detail" || read[0] === "catalogs")));
  }
});

test("la proyección del listado incluye observación textual y nula sin cambiar filtro, orden o paginación", async () => {
  const where = { pisciculturaId: site, OR: [{ fin: null }, { fin: { gt: filters.desde } }] };
  const db = {
    eventoOperacional: {
      count: async (args) => { assert.deepEqual(args, { where }); return 5; },
      findMany: async ({ select, ...args }) => {
        assert.equal(select.observacion, true);
        assert.deepEqual(args, { where, orderBy: [{ inicio: "desc" }, { id: "desc" }], skip: 2, take: 2 });
        const fila = {
          pisciculturaId: site, tipo: event.tipo, ocurrencias: event.ocurrencias, personal: null, valor: null,
          categoriaId: null, condicionId: null, areaId: null, motivoId: null, submotivoId: null, parametroId: null,
        };
        return [
          { ...fila, id, inicio: event.inicio, fin: null, observacion: "Línea 1\nLínea 2" },
          { ...fila, id: closedId, inicio: new Date("2026-07-15T13:00:00Z"), fin: new Date("2026-07-15T14:30:00Z"), observacion: null },
        ];
      },
    },
    piscicultura: { findMany: async () => [event.piscicultura] },
    eventoEstanque: { findMany: async () => [] },
  };
  const { rows, ...result } = await queryEventos(db, parseEventoSearch({ ...rawFilters, vista: "tabla" }).data);
  assert.deepEqual(rows.map(({ observacion }) => observacion), ["Línea 1\nLínea 2", null]);
  assert.deepEqual(result, { page: 2, pageSize: 2, total: 5, hasNext: true });
});

const diasSantiago = [
  ["2026-11-28", "2026-11-28T03:00:00Z", "2026-11-29T03:00:00Z", 24],
  ["2026-11-29", "2026-11-29T03:00:00Z", "2026-11-30T03:00:00Z", 24],
  ["2026-11-30", "2026-11-30T03:00:00Z", "2026-12-01T03:00:00Z", 24],
  ["2026-12-01", "2026-12-01T03:00:00Z", "2026-12-02T03:00:00Z", 24],
  ["2026-12-02", "2026-12-02T03:00:00Z", "2026-12-03T03:00:00Z", 24],
  ["2026-12-31", "2026-12-31T03:00:00Z", "2027-01-01T03:00:00Z", 24],
  ["2026-04-04", "2026-04-04T03:00:00Z", "2026-04-05T04:00:00Z", 25],
  ["2026-09-06", "2026-09-06T04:00:00Z", "2026-09-07T03:00:00Z", 23],
];

test("día civil de Santiago: límites UTC exactos, cambio de mes/año y DST de 25/23 h", () => {
  for (const [dia, desde, hasta, horas] of diasSantiago) {
    const search = parseEventoSearch({ dia, pisciculturaId: site, estado: "abierto", vista: "tabla",
      desde: ["inválida", "duplicada"], hasta: "no es una fecha", page: "2", pageSize: "2" });
    assert.deepEqual(search.errors, {}, dia);
    assert.deepEqual(search.data, {
      ...filters, estado: "abierto", desde: new Date(desde), hasta: new Date(hasta),
    }, dia);
    assert.equal((search.data.hasta - search.data.desde) / 3_600_000, horas, dia);
    assert.deepEqual([search.values.dia, search.values.desde, search.values.hasta, search.values.vista],
      [dia, "", "", "tabla"], dia);
  }
});

test("día inválido o repetido no consulta el listado; sin día se conserva el rango manual", async () => {
  const raw = { ...rawFilters, hasta: "2026-07-16T08:00-04:00", vista: "tabla" };
  for (const dia of ["2026-02-29", "2026-11-28T00:00", "0000-01-01", ["2026-11-28", "2026-11-28"]]) {
    const search = parseEventoSearch({ ...raw, dia });
    assert.equal(search.data, undefined);
    const error = Array.isArray(dia) ? "Indica un solo día." : "Ingresa una fecha válida (AAAA-MM-DD).";
    assert.equal(search.errors.dia, error);
    assert.equal(search.values.dia, "");
    const { render, reads } = fixture();
    const html = await render({ ...raw, dia });
    assert.match(html, /<input\b(?=[^>]*\bname="dia")(?=[^>]*aria-invalid="true")[^>]*aria-describedby="evento-filtro-dia-error"/);
    assert.ok(html.includes(error));
    assert.ok(!reads.some((entry) => Array.isArray(entry) && entry[0] === "list"));
  }
  for (const dia of [undefined, ""]) {
    const search = parseEventoSearch({ ...raw, dia });
    assert.deepEqual(search.errors, {});
    assert.deepEqual(search.data, { ...filters, hasta: new Date("2026-07-16T12:00:00Z") });
    assert.deepEqual([search.values.desde, search.values.hasta], [raw.desde, raw.hasta]);
  }
  const html = await fixture().render(raw);
  const [, rango] = html.match(/<details\b[^>]*open=""[^>]*>([\s\S]*?)<\/details>/);
  assert.match(rango, /<input\b(?=[^>]*name="desde")[^>]*value="2026-07-15T08:00"/);
  assert.match(rango, /<input\b(?=[^>]*name="hasta")[^>]*value="2026-07-16T08:00"/);
  assert.doesNotMatch(rango, /name="dia"/);
  const invalidRange = await fixture().render({ ...raw, desde: "2026-09-06T00:30" });
  assert.match(invalidRange, /<details\b[^>]*open=""/);
  assert.match(invalidRange, /Esa hora no existe en el horario chileno\. Elige otra hora\./);
});

test("selector diario inmediato, rango manual plegado, vista, paginación y panel conservan su contexto", async (t) => {
  // En UTC ya es 2 de diciembre; en Santiago Hoy aún es 1 de diciembre.
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-02T02:30:00Z") });
  const contexto = { pisciculturaId: site, estado: "finalizado", vista: "tabla", pageSize: "2" };
  const raw = { ...contexto, dia: "2026-11-30", desde: rawFilters.desde, page: "2", detalle: id };
  const { render } = fixture();
  const html = await render(raw);
  for (const [label, dia] of [
    ["Día anterior", "2026-11-29"], ["Hoy", "2026-12-01"], ["Día siguiente", "2026-12-01"], ["Todos los días"],
  ]) expectHref(links(html, label)[0], dia ? { ...contexto, dia } : contexto);
  const sinDia = await render(contexto);
  expectHref(links(sinDia, "Día anterior")[0], { ...contexto, dia: "2026-11-30" });
  expectHref(links(sinDia, "Día siguiente")[0], { ...contexto, dia: "2026-12-02" });
  const finAnio = await render({ ...contexto, dia: "2026-12-31" });
  expectHref(links(finAnio, "Día siguiente")[0], { ...contexto, dia: "2027-01-01" });
  const base = { ...contexto, dia: raw.dia, page: raw.page };
  expectHref(links(html, "Tarjetas")[0], { ...base, vista: "tarjetas", detalle: id }, "#evento-detalle");
  expectHref(links(html, "Siguiente")[0], { ...base, page: "3", detalle: id }, "#evento-detalle");
  expectHref(links(html, "Ver detalle")[0], { ...base, detalle: id }, "#evento-detalle");
  const forms = [...html.matchAll(/<form\b(?=[^>]*method="get")(?=[^>]*action="\/eventos")[^>]*>([\s\S]*?)<\/form>/g)];
  assert.equal(forms.length, 1);
  const [details] = html.match(/<details\b[^>]*>[\s\S]*?<\/details>/);
  assert.doesNotMatch(details, /<details\b[^>]*open=""/);
  assert.match(details, /<summary\b[^>]*>Rango manual<\/summary>/);
  assert.ok(details.includes(forms[0][0]));
  assert.match(details, /Aplicar rango/);
  for (const [key, value] of Object.entries(contexto)) {
    assert.ok(details.includes(`type="hidden" name="${key}" value="${value}"`), key);
  }
  assert.doesNotMatch(details, /\bname="(?:dia|page|detalle|accion)"/);
  const controles = html.replace(details, "");
  assert.match(controles, /<h3\b[^>]*>Fecha · horario chileno<\/h3>/);
  assert.ok(controles.includes(`<option value="${site}" selected="">`));
  assert.match(controles, /<option value="finalizado" selected="">/);
  assert.match(controles, /<input\b(?=[^>]*type="date")(?=[^>]*\bname="dia")[^>]*value="2026-11-30"/);
  assert.doesNotMatch(controles, /Aplicar filtros|Aplicar día|Aplicar fecha|Día en Santiago/);
});

test("consulta de solapamiento simulada: ambos eventos cruzan medianoche sin recortar el inicio ni perder el badge", async () => {
  const fila = {
    pisciculturaId: site, tipo: event.tipo, ocurrencias: event.ocurrencias, observacion: event.observacion, personal: null, valor: null,
    categoriaId: null, condicionId: null, areaId: null, motivoId: null, submotivoId: null, parametroId: null,
  };
  const cruces = [
    { ...fila, id, inicio: new Date("2026-11-29T02:30:00.007Z"), fin: new Date("2026-11-29T04:00:00Z") },
    { ...fila, id: closedId, inicio: new Date("2026-12-02T02:45:00.009Z"), fin: null },
  ];
  const { EventoList } = moduleLoader({
    "next/link": ({ prefetch, ...props }) => createElement("a", props),
  })("src/components/eventos/evento-list.tsx");
  for (const [dia, from, to] of diasSantiago.slice(0, 5)) {
    const desde = new Date(from);
    const hasta = new Date(to);
    const fixtures = [...cruces,
      { ...fila, id: "termina-en-desde", inicio: new Date(desde - 1), fin: desde },
      { ...fila, id: "empieza-en-hasta", inicio: hasta, fin: null },
    ];
    const buscar = ({ where }) => {
      assert.deepEqual(where, { pisciculturaId: site, inicio: { lt: hasta }, OR: [{ fin: null }, { fin: { gt: desde } }] });
      return fixtures.filter(({ inicio, fin }) => inicio < where.inicio.lt && (fin === null || fin > where.OR[1].fin.gt));
    };
    const esperado = dia <= "2026-11-29" ? cruces[0] : dia >= "2026-12-01" ? cruces[1] : null;
    const db = {
      eventoOperacional: { count: async (args) => buscar(args).length, findMany: async (args) => buscar(args) },
      piscicultura: { findMany: async () => [event.piscicultura] },
      eventoEstanque: { findMany: async () => [] },
    };
    for (const vista of ["tarjetas", "tabla"]) {
      const { data, values } = parseEventoSearch({ dia, vista, pisciculturaId: site });
      const result = await queryEventos(db, data);
      assert.deepEqual(result.rows.map(({ id }) => id), esperado ? [esperado.id] : [], `${dia} ${vista}`);
      assert.equal(result.total, esperado ? 1 : 0);
      const html = renderToStaticMarkup(createElement(EventoList, { result, values, asOf: hasta.getTime() }));
      if (!esperado) {
        assert.match(html, /No hay eventos para los filtros seleccionados/);
      } else {
        const inicio = esperado.fin ? "28/11/2026 23:30" : "01/12/2026 23:45";
        assert.ok(html.includes(`<time dateTime="${esperado.inicio.toISOString()}">${inicio}</time>`), `${dia} ${vista}`);
        assert.match(html, esperado.fin ? /<span[^>]*rounded-full[^>]*>Finalizado<\/span>/
          : /<span[^>]*rounded-full[^>]*>En curso<\/span>/);
      }
    }
  }
});

test("handlers de filtros: cambios inmediatos preservan ventana, rango reemplaza día y transición ocupada bloquea otro envío", (t) => {
  const pushes = [];
  let pending = false;
  const hooks = hookFixture({ useTransition: () => [pending, (run) => run()] });
  const { EventoFilters } = moduleLoader({
    react: hooks.react,
    "next/navigation": { useRouter: () => ({ push: (...args) => pushes.push(args) }) },
  })("src/components/eventos/evento-filters.tsx");
  const contexto = { pisciculturaId: site, estado: "finalizado", vista: "tabla", pageSize: "2" };
  const dia = "2026-11-29";
  const render = (query) => hooks.draw(EventoFilters, { ...parseEventoSearch(query), pisciculturas: [], today: "2026-12-01" });
  const control = (node, name) => findNode(node, ({ props }) => props.name === name).props;
  const link = (node, label) => findNode(node, ({ props }) => props.children === label && props.href).props;
  const verify = (expected) => {
    assert.equal(pushes.length, 1);
    const [[href, options]] = pushes.splice(0);
    expectHref(href, expected);
    assert.deepEqual(options, { scroll: false });
  };
  const tree = render({ ...contexto, dia, page: "2", detalle: id });
  control(tree, "pisciculturaId").onChange({ target: { value: closedId } });
  verify({ ...contexto, dia, pisciculturaId: closedId });
  control(tree, "estado").onChange({ target: { value: "abierto" } });
  verify({ ...contexto, dia, estado: "abierto" });
  const dateChange = (node, value, valid = true) => control(node, "dia").onChange({ currentTarget: { value, validity: { valid } } });
  dateChange(tree, "2026-12-01", false);
  assert.deepEqual(pushes, []);
  dateChange(tree, "2026-12-01");
  verify({ ...contexto, dia: "2026-12-01" });
  let prevented = 0;
  const preventDefault = () => { prevented++; };
  link(tree, "Limpiar filtros").onNavigate({ preventDefault });
  assert.equal(prevented, 1);
  verify({ vista: "tabla" });

  const desde = "2026-11-29T11:00:00Z";
  const manual = render({ ...contexto, desde });
  control(manual, "estado").onChange({ target: { value: "abierto" } });
  verify({ ...contexto, desde, estado: "abierto" });
  assert.equal(control(manual, "desde").defaultValue, "2026-11-29T08:00");
  const form = new FormData();
  form.set("desde", "2026-11-29T08:00");
  form.set("hasta", "2026-11-29T09:00");
  mockGlobal(t, "FormData", function (node) { assert.equal(node, form); return node; });
  const submit = (node) => findNode(node, ({ type }) => type === "form").props.onSubmit({ currentTarget: form, preventDefault });
  submit(manual);
  verify({ ...contexto, desde: "2026-11-29T11:00:00.000Z", hasta: "2026-11-29T09:00" });
  submit(tree);
  verify({ ...contexto, desde: "2026-11-29T08:00", hasta: "2026-11-29T09:00" });
  assert.equal(prevented, 3);

  pending = true;
  const busy = render({ ...contexto, dia });
  assert.equal(control(busy, "dia").disabled, true);
  assert.equal(link(busy, "Hoy")["aria-disabled"], true);
  assert.equal(findNode(busy, ({ props }) => props.role === "status").props.children, "Actualizando eventos…");
  assert.equal(findNode(busy, ({ type }) => type === "fieldset").props.disabled, true);
  dateChange(busy, "2026-12-02");
  link(busy, "Hoy").onNavigate({ preventDefault });
  submit(busy);
  assert.deepEqual(pushes, []);
});

test("toast: destino y foco, caducidad de 1,5 s y callback antiguo sin efecto sobre el aviso nuevo", (t) => {
  const hooks = hookFixture();
  const { EventoMutationFeedback } = moduleLoader({ react: hooks.react })("src/components/eventos/evento-mutation-panel.feedback.tsx");
  const timers = [];
  const clear = [];
  const focuses = [];
  mockGlobal(t, "window", {
    setTimeout(run, delay) { return timers.push({ run, delay }); },
    clearTimeout: (id) => clear.push(id),
  });
  mockGlobal(t, "document", { getElementById: (id) => ({
    hasAttribute: (name) => id === "eventos-listado" && name === "tabindex",
    focus: (options) => focuses.push([id, options]),
  }) });
  const list = "/eventos?vista=tabla&dia=2026-11-29";
  const detail = `${list}&detalle=${id}#evento-detalle`;
  const draw = (routeHref) => hooks.draw(EventoMutationFeedback, { routeHref });
  const text = (tree) => findNode(tree, ({ props }) => props.role === "status").props.children;
  const announce = draw(detail).props.value;
  announce({ href: list, message: "Evento eliminado.", focusId: "eventos-listado" });
  assert.equal(text(draw(detail)), undefined);
  assert.deepEqual(hooks.commit(), []);
  assert.equal(text(draw(list)), "Evento eliminado.");
  const [cleanupOld] = hooks.commit();
  assert.deepEqual(focuses, [["eventos-listado", { preventScroll: true }]]);
  assert.equal(timers[0].delay, 1500);
  announce({ href: list, message: "Aviso más reciente.", focusId: "evento-detalle" });
  cleanupOld();
  assert.deepEqual(clear, [1]);
  assert.equal(text(draw(list)), "Aviso más reciente.");
  const [cleanupNew] = hooks.commit();
  assert.deepEqual(focuses[1], ["eventos-listado", { preventScroll: true }]);
  assert.equal(timers[1].delay, 1500);
  timers[0].run();
  assert.equal(text(draw(list)), "Aviso más reciente.");
  timers[1].run();
  assert.equal(text(draw(list)), undefined);
  cleanupNew();
  assert.deepEqual(clear, [1, 2]);
  announce({ href: list, message: "No debe reaparecer", focusId: "eventos-listado" });
  assert.equal(text(draw(detail)), undefined);
  assert.equal(text(draw(list)), undefined);
});

test("éxito del panel: eliminación espera el read-back ajustado y edición lleva al detalle una sola vez", (t) => {
  mockGlobal(t, "document", { body: {}, getElementById: () => null });
  const raw = { ...rawFilters, dia: "2026-11-29", estado: "finalizado", vista: "tabla", detalle: closedId };
  const base = { vista: "tabla", dia: raw.dia, estado: raw.estado, pisciculturaId: site, pageSize: "2" };
  for (const mode of ["eliminar", "editar"]) {
    const calls = [];
    const router = { refresh: () => calls.push(["refresh"]), replace: (...args) => calls.push(["replace", ...args]) };
    const announce = (notice) => calls.push(["announce", notice]);
    let state = { ok: false, code: "CONFLICT", errors: {}, message: "Revisión obsoleta." };
    let refreshing = false;
    const hooks = hookFixture({
      useTransition: () => [refreshing, (run) => run()],
      useActionState: () => [state, () => {}, false],
      useContext: () => announce,
    });
    const { EventoMutationPanel } = moduleLoader({
      react: hooks.react, "next/navigation": { useRouter: () => router }, "@/app/(app)/eventos/actions": {},
    })("src/components/eventos/evento-mutation-panel.tsx");
    const [listHref, detailHref, deleteReturnHref] = [
      `/eventos?${new URLSearchParams({ ...base, page: "2" })}`,
      `/eventos?${new URLSearchParams({ ...base, page: "2", detalle: closedId })}#evento-detalle`,
      `/eventos?${new URLSearchParams(base)}`,
    ];
    const latest = { mode, event: {
      id: closedId, piscicultura: event.piscicultura.nombre, inicio: eventoDateValue(event.inicio), fin: null,
    } };
    const render = (override = {}) => hooks.draw(EventoMutationPanel, {
      mode, latest, values: parseEventoSearch(raw).values, page: 2, asOf: event.inicio.getTime(),
      listHref, detailHref, readFailed: false, ...override,
    });
    const initial = render();
    assert.notEqual(initial.props.hidden, true);
    const header = renderToStaticMarkup(findNode(initial, ({ type }) => type === "header"));
    assert.match(header, /<time dateTime="2026-07-15T13:30:00.007Z">15\/07\/2026 09:30<\/time>/);
    assert.doesNotMatch(header.replace(/<[^>]+>/g, ""), /Santiago|UTC[+-]|desfase|offset/i);
    hooks.commit();
    assert.deepEqual(calls, []);
    state = { ok: true, id: closedId, errors: {}, message: "Operación completada." };
    assert.equal(render().props.hidden, true);
    hooks.commit();
    if (mode === "eliminar") {
      assert.deepEqual(calls.splice(0), [["refresh"]]);
      refreshing = true;
      render();
      hooks.commit();
      assert.deepEqual(calls, []);
      refreshing = false;
      render({ latest: null, deleteReturnHref });
      hooks.commit();
    }
    const deleting = mode === "eliminar";
    const expected = deleting ? deleteReturnHref : detailHref;
    assert.deepEqual(calls, [
      ["announce", { href: expected, message: state.message, focusId: deleting ? "eventos-listado" : "evento-detalle" }],
      ["replace", expected, { scroll: !deleting }],
    ]);
    render({ latest: null, deleteReturnHref });
    hooks.commit();
    assert.equal(calls.length, 2, "no repite aviso ni navegación al volver a ejecutar efectos");
  }
});

test("controles temporales del cierre: horario chileno visible sin control de offset y duración en curso", () => {
  const { EventoCloseFields } = load("src/components/eventos/evento-form.tsx");
  const html = renderToStaticMarkup(createElement(EventoCloseFields, {
    inicio: eventoDateValue(event.inicio), errors: {}, asOf: event.inicio.getTime() + 61000, onDirty: () => {},
  }));
  assert.match(html, /<input\b(?=[^>]*type="datetime-local")(?=[^>]*id="evento-form-fin")[^>]*>/);
  assert.match(html, /Horario chileno \(Santiago\)/);
  assert.match(html, /En curso · 1 min 1 s/);
  assert.doesNotMatch(html.replace(/<[^>]+>/g, ""), /UTC[+-]|nombre de zona|desfase|offset/i);
  assert.doesNotMatch(html, /<details|<(?:input|select)\b[^>]*(?:name|id)="[^"]*(?:offset|desfase)/i);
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
