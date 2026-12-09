const { test } = require("node:test");
const assert = require("node:assert/strict");
const { NextRequest } = require("next/server");
// Next 16.4 still exports this testing utility under its former name.
const { unstable_doesMiddlewareMatch } = require("next/experimental/testing/server");
const { moduleLoader } = require("./load-module.cjs");

const allowedEmail = "operator@example.test";
const eventoId = "96b516de-4cf6-454b-b558-241844258d84";
const motivoHistoricoId = "945997b0-0cf0-4133-9773-d16b4a166a65";
const pages = ["", "parametros", "camaras", "reportes", "reportes/diario", "reportes/unificado",
  "bitacora", "eventos", "historico", "estadisticas", "configuracion", "auditoria"];

function environment(t) {
  const values = {
    CONTROL_USER_EMAIL: allowedEmail,
    NEXT_PUBLIC_SUPABASE_URL: "https://test.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_fixture",
  };
  const keys = [...Object.keys(values), ...Object.keys(process.env).filter((key) =>
    key === "VERCEL" || key.startsWith("VERCEL_") || key === "CONTROL_AUTH_LOCAL_HTTP")];
  const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

function fixture(t, { camaras = false } = {}) {
  environment(t);
  const state = {
    user: { id: "user-id", email: allowedEmail, extraPrivateField: "not returned" },
    userError: null, signInError: null, claims: { sub: "user-id" }, claimsError: null,
    signOutError: null, refresh: [], claimsThrows: false, userThrows: false,
    cleared: 0, userCalls: 0, signInCalls: [], signOutCalls: [], revalidated: [], catalogReads: [],
    eventoReads: [], waitUser: null,
  };
  const tx = {};
  const camarasDb = {};
  const camarasReads = [];
  const centrosCamaras = [{ id: "centro-qa", nombre: "Centro QA", activa: true }];
  const filasCamaras = [{ id: "camara-qa", tieneIncidenciaAbierta: true }];
  const snapshotCamaras = { pisciculturas: [], totales: {} };
  const client = { auth: {
    getUser: async () => {
      state.userCalls++;
      if (state.userThrows) throw new Error("Auth unavailable");
      if (state.waitUser) await state.waitUser();
      (camaras ? camarasReads : state.eventoReads).push(["authResolved"]);
      return { data: { user: state.user }, error: state.userError };
    },
    signInWithPassword: async (input) => {
      state.signInCalls.push(input);
      return { error: state.signInError };
    },
    signOut: async (options) => {
      state.signOutCalls.push(options);
      return { error: state.signOutError };
    },
  } };
  const redirect = (destination) => { throw Object.assign(new Error("redirect"), { destination }); };
  const load = moduleLoader({
    "next/navigation": { redirect },
    "next/cache": { revalidatePath: (...args) => state.revalidated.push(args) },
    "@/lib/pisciculturas/data": { listPisciculturas: async () => {
      if (!camaras) return [];
      camarasReads.push(["centros"]);
      return centrosCamaras;
    } },
    "@/components/configuracion/piscicultura-list": { PisciculturaList: () => null },
    "@/lib/parametros/data": { listParametros: async () => [] },
    "@/components/configuracion/parametro-list": { ParametroList: () => null },
    "@/lib/event-catalogs/data": {
      listCatalog: async (kind) => { state.catalogReads.push(kind); return []; },
      listMotivosForCatalog: async () => { state.catalogReads.push("motivos"); return []; },
    },
    "@/components/configuracion/event-catalog-list": { EventCatalogList: () => null },
    "@/components/configuracion/camara-list": { CamaraList: () => null },
    "@/components/camaras/monitor-camaras": { MonitorCamaras: () => null },
    "@/components/bitacora/bitacora-editor": { BitacoraEditor: () => null },
    "@/lib/bitacora/queries": {
      getBitacoraDia: async () => ({ fecha: "2026-07-15", hoySantiago: "2026-07-15", esHoy: true, centros: [] }),
    },
    "@/lib/camaras/queries": {
      listCamarasConfiguracion: async (db) => { camarasReads.push(["catalogoCamaras", db]); return filasCamaras; },
      getMonitorCamaras: async (db) => { camarasReads.push(["monitorCamaras", db]); return snapshotCamaras; },
    },
    "@/lib/auditoria/data": { listAuditRecords: async () => ({ rows: [], total: 0, totalPages: 1, outOfRange: false }), getAuditDetail: async () => null },
    "@/components/auditoria/audit-filters": { AuditFiltersForm: () => null },
    "@/components/auditoria/audit-table": { AuditTable: () => null },
    "@/components/auditoria/audit-detail": { AuditDetailPanel: () => null },
    get ["@/lib/prisma"]() {
      if (camaras) {
        camarasReads.push(["importPrisma"]);
        return { prisma: camarasDb };
      }
      state.eventoReads.push(["importPrisma"]);
      return { prisma: { $transaction: async (callback, options) => {
        state.eventoReads.push(["transaction", options]);
        return callback(tx);
      } } };
    },
    "@/lib/eventos/queries": {
      queryPisciculturasFiltroEvento: async (db) => { state.eventoReads.push(["pisciculturas", db]); return []; },
      queryEventos: async (db, filters) => {
        state.eventoReads.push(["list", db, filters]);
        return { rows: [], page: filters.page, pageSize: filters.pageSize, hasNext: false, total: 0 };
      },
      queryEventoDetalle: async (db, id) => {
        state.eventoReads.push(["detail", db, id]);
        return {
          id, inicio: new Date("2026-04-05T03:30:00.007Z"), fin: null, tipo: "Falla", ocurrencias: 1,
          updatedAt: new Date("2026-07-15T13:30:00.007Z"), piscicultura: { id: eventoId, nombre: "Centro de prueba" },
          motivo: { id: motivoHistoricoId, nombre: "Motivo histórico", activo: false },
          personal: null, observacion: null, valor: null, estanques: [],
          parametro: null, categoria: null, condicion: null, area: null, submotivo: null,
        };
      },
      queryCatalogosActivosEvento: async (db, ...motivo) => {
        state.eventoReads.push(["catalogs", db, ...motivo]);
        return { pisciculturas: [], parametros: [], categorias: [], condiciones: [], areas: [], motivos: [], submotivos: [] };
      },
    },
    "@/components/eventos/evento-mutation-panel": { EventoMutationPanel: () => null },
    "@/lib/supabase/server": {
      createClient: async () => client,
      clearAuthCookies: async () => { state.cleared++; },
    },
    "@supabase/ssr": { createServerClient: (_url, _key, options) => ({ auth: {
      getClaims: async () => {
        for (const cookies of state.refresh) {
          options.cookies.setAll(cookies, { "Cache-Control": "private, no-store", Expires: "0", Pragma: "no-cache" });
        }
        if (state.claimsThrows) throw new Error("Auth unavailable");
        return { data: { claims: state.claims }, error: state.claimsError };
      },
    } }) },
  });
  return { state, client, load, tx, camarasDb, camarasReads, centrosCamaras, filasCamaras, snapshotCamaras };
}

function form(email = allowedEmail, password = "test-only-password") {
  const data = new FormData();
  data.set("email", email);
  data.set("password", password);
  return data;
}

const redirectedTo = (destination) => (error) => error.destination === destination;

test("visitante sin sesión: autorización denegada", async (t) => {
  const { state, load } = fixture(t);
  state.user = null;
  state.userError = { name: "AuthSessionMissingError" };
  assert.deepEqual(await load("src/lib/auth.ts").getAuthorization(), { status: "session" });
});

test("cuenta autorizada: sólo devuelve id y correo verificados", async (t) => {
  const { state, load } = fixture(t);
  assert.deepEqual(await load("src/lib/auth.ts").requireAuthorizedUser(), {
    id: "user-id", email: allowedEmail,
  });
  assert.equal(state.userCalls, 1);
});

test("correo y configuración se normalizan sin distinguir mayúsculas", async (t) => {
  const { state, load } = fixture(t);
  state.user.email = " OPERATOR@EXAMPLE.TEST ";
  process.env.CONTROL_USER_EMAIL = " Operator@Example.Test ";
  assert.equal((await load("src/lib/auth.ts").getAuthorization()).status, "authorized");
});

for (const email of ["other@example.test", "operator+alias@example.test", undefined, "invalid", "operator@example.test.evil"]) {
  test(`rechaza identidad no autorizada: ${email}`, async (t) => {
    const { state, load } = fixture(t);
    state.user.email = email;
    assert.deepEqual(await load("src/lib/auth.ts").getAuthorization(), { status: "denied" });
  });
}

for (const configured of [undefined, "", "   ", "invalid"]) {
  test(`CONTROL_USER_EMAIL inválida falla de forma cerrada: ${JSON.stringify(configured)}`, async (t) => {
    const { state, load } = fixture(t);
    if (configured === undefined) delete process.env.CONTROL_USER_EMAIL;
    else process.env.CONTROL_USER_EMAIL = configured;
    assert.deepEqual(await load("src/lib/auth.ts").getAuthorization(), { status: "configuration" });
    assert.equal(state.userCalls, 0);
  });
}

test("cuenta revocada con claims vigentes no supera getUser", async (t) => {
  const { state, load } = fixture(t);
  state.userError = { status: 403 };
  await assert.rejects(load("src/lib/auth.ts").requireAuthorizedUser(), redirectedTo("/login?reason=session"));
});

test("fallos de red y Auth 503 no conceden acceso", async (t) => {
  const { state, load } = fixture(t);
  const { getAuthorization } = load("src/lib/auth.ts");
  state.userError = { status: 503 };
  assert.equal((await getAuthorization()).status, "unavailable");
  state.userThrows = true;
  assert.equal((await getAuthorization()).status, "unavailable");
});

test("login incorrecto muestra mensaje genérico sin revelar detalles de Supabase", async (t) => {
  const { state, load } = fixture(t);
  state.signInError = { status: 400, message: "User does not exist: private detail" };
  const result = await load("src/app/(auth)/login/actions.ts").signIn({ error: "" }, form());
  assert.equal(result.error, "No se pudo iniciar sesión. Revisa tu correo y contraseña.");
  assert.equal(state.userCalls, 0);
  assert.deepEqual(state.revalidated, []);
});

test("login rechaza campos ausentes antes de contactar Auth", async (t) => {
  const { state, load } = fixture(t);
  const result = await load("src/app/(auth)/login/actions.ts").signIn({ error: "" }, form("", ""));
  assert.ok(result.error);
  assert.equal(state.signInCalls.length, 0);
});

test("login autorizado verifica getUser, invalida caché y redirige a /", async (t) => {
  const { state, load } = fixture(t);
  const password = "  test-only-password  ";
  await assert.rejects(load("src/app/(auth)/login/actions.ts").signIn({ error: "" }, form(allowedEmail, password)), redirectedTo("/"));
  assert.equal(state.userCalls, 1);
  assert.equal(state.signInCalls[0].password, password);
  assert.deepEqual(state.revalidated, [["/", "layout"]]);
});

test("login nunca autoriza por el correo del formulario y elimina la sesión rechazada", async (t) => {
  const { state, load } = fixture(t);
  state.user.email = "other@example.test";
  const result = await load("src/app/(auth)/login/actions.ts").signIn({ error: "" }, form(allowedEmail));
  assert.match(result.error, /no tiene acceso/);
  assert.deepEqual(state.signOutCalls, [{ scope: "local" }]);
  assert.equal(state.cleared, 1);
  assert.deepEqual(state.revalidated, []);
});

test("login elimina la sesión nueva si falla su verificación actual", async (t) => {
  const { state, load } = fixture(t);
  state.userError = { status: 503 };
  const result = await load("src/app/(auth)/login/actions.ts").signIn({ error: "" }, form());
  assert.ok(result.error);
  assert.equal(state.cleared, 1);
  assert.equal(state.signOutCalls.length, 1);
});

test("logout usa alcance local, limpia cookies, invalida caché y redirige", async (t) => {
  const { state, load } = fixture(t);
  await assert.rejects(load("src/app/(auth)/login/actions.ts").signOut(), redirectedTo("/login"));
  assert.deepEqual(state.signOutCalls, [{ scope: "local" }]);
  assert.equal(state.cleared, 1);
  assert.deepEqual(state.revalidated, [["/", "layout"]]);
});

test("logout limpia cookies aunque falle Supabase e informa cierre sólo local", async (t) => {
  const { state, load } = fixture(t);
  state.signOutError = { status: 503 };
  await assert.rejects(load("src/app/(auth)/login/actions.ts").signOut(), redirectedTo("/login?reason=logout-local"));
  assert.equal(state.cleared, 1);
});

for (const page of pages) {
  test(`página /${page}: requiere autorización propia además del layout`, async (t) => {
    const { state, load } = fixture(t);
    const Page = load(`src/app/(app)/${page ? `${page}/` : ""}page.tsx`).default;
    const props = { searchParams: Promise.resolve({}) };
    if (page === "reportes") {
      await assert.rejects(Page(props), (error) => /^\/reportes\?fecha=\d{4}-\d{2}-\d{2}$/.test(error.destination));
    } else if (page === "reportes/diario" || page === "reportes/unificado") {
      await assert.rejects(Page(props), redirectedTo("/reportes"));
    } else {
      assert.ok(await Page(props));
    }
    state.user.email = "other@example.test";
    await assert.rejects(Page(props), redirectedTo("/login?reason=denied"));
    state.user = null;
    await assert.rejects(Page(props), redirectedTo("/login?reason=session"));
  });
}

test("/eventos autoriza antes de resolver filtros o importar y consultar Prisma", { timeout: 5000 }, async (t) => {
  const { state, load, tx } = fixture(t);
  const Page = load("src/app/(app)/eventos/page.tsx").default;
  const raw = { detalle: eventoId, accion: "editar", estado: "abierto", page: "2" };

  const started = Promise.withResolvers();
  const gate = Promise.withResolvers();
  state.waitUser = () => { started.resolve(); return gate.promise; };
  const pending = Page({ searchParams: Promise.resolve(raw) });
  try {
    const premature = await Promise.race([pending.then(() => true), started.promise.then(() => false)]);
    assert.equal(premature, false, "No se puede renderizar antes de verificar la sesión");
    assert.deepEqual(state.eventoReads, [], "No se importa ni consulta Prisma mientras Auth siga pendiente");
  } finally {
    gate.resolve();
  }
  assert.ok(await pending);
  state.waitUser = null;
  assert.deepEqual(state.eventoReads, [
    ["authResolved"], ["importPrisma"], ["transaction", { isolationLevel: "RepeatableRead" }],
    ["pisciculturas", tx],
    ["list", tx, { desde: undefined, hasta: undefined, pisciculturaId: undefined, estado: "abierto", page: 2, pageSize: 25 }],
    ["detail", tx, eventoId], ["catalogs", tx, motivoHistoricoId],
  ]);

  const deniedProps = { searchParams: { get then() {
    state.eventoReads.push(["searchParams"]);
    return (resolve) => resolve(raw);
  } } };
  for (const [user, userError, reason] of [
    [{ email: "other@example.test" }, null, "denied"],
    [null, { name: "AuthSessionMissingError" }, "session"],
    [null, { status: 503 }, "unavailable"],
  ]) {
    state.eventoReads.length = 0;
    state.user = user;
    state.userError = userError;
    await assert.rejects(Page(deniedProps), redirectedTo(`/login?reason=${reason}`));
    assert.deepEqual(state.eventoReads, [["authResolved"]]);
  }
});

test("/eventos limita las lecturas al panel y evita consultas con filtros inválidos", async (t) => {
  const { state, load, tx } = fixture(t);
  const Page = load("src/app/(app)/eventos/page.tsx").default;
  const list = ["list", tx, { desde: undefined, hasta: undefined, pisciculturaId: undefined, estado: "todos", page: 1, pageSize: 25 }];
  for (const [raw, reads] of [
    [{}, [list]],
    [{ detalle: eventoId }, [list, ["detail", tx, eventoId]]],
    [{ detalle: eventoId, accion: "cerrar" }, [list, ["detail", tx, eventoId]]],
    [{ accion: "nuevo" }, [list, ["catalogs", tx]]],
    [{ detalle: ["duplicado", eventoId], accion: "editar" }, [list]],
    [{ detalle: eventoId, accion: "editar", page: "10001" }, []],
  ]) {
    state.eventoReads.length = 0;
    assert.ok(await Page({ searchParams: Promise.resolve(raw) }));
    assert.deepEqual(state.eventoReads, [
      ["authResolved"], ["importPrisma"], ["transaction", { isolationLevel: "RepeatableRead" }], ["pisciculturas", tx], ...reads,
    ], JSON.stringify(raw));
  }
});

test("/configuracion autoriza antes de consultar catálogos de eventos", async (t) => {
  const { state, load } = fixture(t);
  const Page = load("src/app/(app)/configuracion/page.tsx").default;
  const props = { searchParams: Promise.resolve({ seccion: "eventos", catalogo: "submotivos" }) };
  assert.ok(await Page(props));
  assert.deepEqual(state.catalogReads, ["submotivos", "motivos"]);
  state.user.email = "other@example.test";
  await assert.rejects(Page(props), redirectedTo("/login?reason=denied"));
  assert.deepEqual(state.catalogReads, ["submotivos", "motivos"]);
});

for (const page of ["camaras", "configuracion"]) {
  const esCatalogo = page === "configuracion";
  const ruta = esCatalogo ? "/configuracion?seccion=camaras" : "/camaras";
  test(`${ruta}: verifica Auth antes de resolver parámetros, cargar Prisma o leer Cámaras`, { timeout: 5000 }, async (t) => {
    const { state, load, camarasDb, camarasReads, centrosCamaras, filasCamaras, snapshotCamaras } =
      fixture(t, { camaras: true });
    const Page = load(`src/app/(app)/${page}/page.tsx`).default;
    assert.deepEqual(camarasReads, [], "Cargar la página no debe cargar Prisma");
    const props = { searchParams: { get then() {
      camarasReads.push(["searchParams"]);
      return (resolve) => resolve({ seccion: "camaras", catalogo: "submotivos" });
    } } };
    const started = Promise.withResolvers();
    const gate = Promise.withResolvers();
    state.waitUser = () => { started.resolve(); return gate.promise; };
    const pending = Page(props);
    try {
      assert.equal(await Promise.race([pending.then(() => true), started.promise.then(() => false)]), false);
      assert.deepEqual(camarasReads, [], "No debe haber lecturas con Auth pendiente");
    } finally {
      gate.resolve();
    }
    const vista = await pending;
    state.waitUser = null;
    assert.deepEqual(camarasReads, esCatalogo
      ? [["authResolved"], ["searchParams"], ["importPrisma"], ["catalogoCamaras", camarasDb], ["centros"]]
      : [["authResolved"], ["importPrisma"], ["monitorCamaras", camarasDb]]);
    if (esCatalogo) {
      const catalogo = vista.props.children.flat(Infinity).find((child) => child?.type?.name === "CamaraList");
      assert.ok(catalogo);
      assert.equal(catalogo.props.rows, filasCamaras);
      assert.equal(catalogo.props.centros, centrosCamaras);
    } else {
      assert.equal(vista.type.name, "MonitorCamaras");
      assert.equal(vista.props.snapshot, snapshotCamaras);
    }

    for (const [user, userError, reason] of [
      [{ email: "other@example.test" }, null, "denied"],
      [null, { name: "AuthSessionMissingError" }, "session"],
      [null, { status: 503 }, "unavailable"],
    ]) {
      camarasReads.length = 0;
      state.user = user;
      state.userError = userError;
      await assert.rejects(Page(props), redirectedTo(`/login?reason=${reason}`));
      assert.deepEqual(camarasReads, [["authResolved"]]);
    }
    assert.deepEqual(state.catalogReads, []);
    assert.deepEqual(state.eventoReads, []);
  });
}

test("/configuracion no carga ni consulta Cámaras al abrir otras secciones", async (t) => {
  const { load, state, camarasReads } = fixture(t, { camaras: true });
  const Page = load("src/app/(app)/configuracion/page.tsx").default;
  for (const [params, lecturas] of [
    [{}, [["centros"]]],
    [{ seccion: "parametros" }, []],
    [{ seccion: "eventos", catalogo: "submotivos" }, []],
  ]) {
    assert.ok(await Page({ searchParams: Promise.resolve(params) }));
    assert.deepEqual(camarasReads.splice(0), [["authResolved"], ...lecturas]);
  }
  assert.deepEqual(state.catalogReads, ["submotivos", "motivos"]);
});

test("layout verifica autorización antes de devolver el encabezado privado", async (t) => {
  const { state, load } = fixture(t);
  const Layout = load("src/app/(app)/layout.tsx").default;
  assert.ok(await Layout({ children: "private content" }));
  state.user = null;
  await assert.rejects(Layout({ children: "private content" }), redirectedTo("/login?reason=session"));
});

test("/login redirige sólo la cuenta actualmente autorizada; las demás ven el formulario", async (t) => {
  const { state, load } = fixture(t);
  const Page = load("src/app/(auth)/login/page.tsx").default;
  const props = { searchParams: Promise.resolve({}) };
  await assert.rejects(Page(props), redirectedTo("/"));
  state.user.email = "other@example.test";
  assert.ok(await Page(props));
  state.user = null;
  assert.ok(await Page(props));
  state.userError = { status: 503 };
  assert.ok(await Page(props));
});

test("proxy renueva cookies en request/response y conserva opciones del SDK", async (t) => {
  const { state, load } = fixture(t);
  const options = { path: "/", sameSite: "lax", secure: true, httpOnly: true, maxAge: 120 };
  state.refresh = [[{ name: "sb-test-auth-token.0", value: "refreshed-fixture", options }]];
  const request = new NextRequest("http://localhost:3000/parametros");
  const response = await load("src/lib/supabase/proxy.ts").updateSession(request);
  assert.equal(request.cookies.get("sb-test-auth-token.0").value, "refreshed-fixture");
  const cookie = response.cookies.get("sb-test-auth-token.0");
  assert.equal(cookie.value, "refreshed-fixture");
  for (const [key, value] of Object.entries(options)) assert.equal(cookie[key], value);
  assert.match(response.headers.get("cache-control"), /private.*no-store/);
  assert.equal(response.headers.get("pragma"), "no-cache");
  assert.equal(response.headers.get("expires"), "0");
  assert.equal(response.headers.get("location"), null);
});

test("proxy conserva todas las cookies incluso con múltiples setAll y redirección", async (t) => {
  const { state, load } = fixture(t);
  state.claims = null;
  state.refresh = [
    [{ name: "sb-test-auth-token.0", value: "", options: { maxAge: 0, path: "/" } }],
    [{ name: "sb-test-auth-token.1", value: "", options: { maxAge: 0, path: "/" } }],
  ];
  const response = await load("src/lib/supabase/proxy.ts").updateSession(new NextRequest("http://localhost:3000/eventos"));
  assert.equal(response.status, 307);
  assert.equal(response.cookies.getAll().length, 2);
  for (const cookie of response.cookies.getAll()) assert.equal(cookie.maxAge, 0);
  assert.match(response.headers.get("cache-control"), /no-store/);
});

test("sesión expirada sin renovación: rutas privadas van a login y login no redirige", async (t) => {
  const { state, load } = fixture(t);
  state.claims = null;
  state.claimsError = { status: 400 };
  const { updateSession } = load("src/lib/supabase/proxy.ts");
  for (const page of pages) {
    const response = await updateSession(new NextRequest(`http://localhost:3000/${page}?ignored=value`));
    assert.equal(response.headers.get("location"), "http://localhost:3000/login?reason=session");
  }
  const login = await updateSession(new NextRequest("http://localhost:3000/login?reason=session"));
  assert.equal(login.headers.get("location"), null);
});

test("claims vigentes en /login no provocan bucle aunque getUser rechace la cuenta", async (t) => {
  const { state, load } = fixture(t);
  state.userError = { status: 403 };
  const response = await load("src/lib/supabase/proxy.ts").updateSession(new NextRequest("http://localhost:3000/login"));
  assert.equal(response.headers.get("location"), null);
  assert.ok(await load("src/app/(auth)/login/page.tsx").default({ searchParams: Promise.resolve({}) }));
});

test("proxy falla cerrado si Auth lanza excepción o falta configuración", async (t) => {
  const { state, load } = fixture(t);
  const { updateSession } = load("src/lib/supabase/proxy.ts");
  state.claimsThrows = true;
  assert.match((await updateSession(new NextRequest("http://localhost:3000/"))).headers.get("location"), /reason=unavailable$/);
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  assert.match((await updateSession(new NextRequest("http://localhost:3000/"))).headers.get("location"), /reason=unavailable$/);
});

test("fallo parcial de Auth: login no vuelve a / si Proxy no pudo verificar el token", async (t) => {
  const { state, load } = fixture(t);
  state.claimsThrows = true;
  const response = await load("src/lib/supabase/proxy.ts").updateSession(new NextRequest("http://localhost:3000/"));
  const loginUrl = new URL(response.headers.get("location"));
  assert.equal(loginUrl.searchParams.get("reason"), "unavailable");
  // getUser succeeds, while verification in Proxy still fails.
  assert.ok(await load("src/app/(auth)/login/page.tsx").default({
    searchParams: Promise.resolve(Object.fromEntries(loginUrl.searchParams)),
  }));
});

test("matcher incluye páginas y acciones en /login, excluye recursos estáticos", (t) => {
  const { load } = fixture(t);
  const { config } = load("src/proxy.ts");
  for (const url of ["/login", "/api/private", ...pages.map((page) => `/${page}`)]) {
    assert.equal(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url }), true, url);
  }
  for (const url of ["/_next/static/app.js", "/_next/image?url=logo.png", "/favicon.ico", "/logo.svg", "/robots.txt"]) {
    assert.equal(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url }), false, url);
  }
});

function cookieAdapter(t) {
  environment(t);
  const jar = new Map([["sb-test-auth-token.0", "fixture"], ["sb-other-auth-token", "unrelated"], ["preference", "dark"]]);
  const written = [];
  let adapter;
  let failWrite = false;
  const cookieStore = {
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name, value, options) => {
      if (failWrite) throw new Error("write failed");
      written.push({ name, value, options });
      jar.set(name, value);
    },
  };
  const ssr = require("@supabase/ssr");
  const load = moduleLoader({
    "next/headers": { cookies: async () => cookieStore },
    "@supabase/ssr": { ...ssr, createServerClient: (_url, _key, options) => {
      adapter = options.cookies;
      return { auth: {} };
    } },
  });
  return { server: load("src/lib/supabase/server.ts"), written,
    get adapter() { return adapter; }, set failWrite(value) { failWrite = value; } };
}

test("cliente servidor usa cookies async: getAll y setAll sólo escriben en contextos permitidos", async (t) => {
  const fixture = cookieAdapter(t);
  const cookie = { name: "sb-test-auth-token.0", value: "refreshed", options: { path: "/", sameSite: "lax", secure: true, httpOnly: true } };
  await fixture.server.createClient();
  assert.equal(fixture.adapter.getAll().length, 3);
  fixture.adapter.setAll([cookie], {});
  assert.equal(fixture.written.length, 0);
  await fixture.server.createClient({ canWriteCookies: true });
  fixture.adapter.setAll([cookie], {});
  assert.deepEqual(fixture.written, [cookie]);
  fixture.failWrite = true;
  assert.throws(() => fixture.adapter.setAll([cookie], {}), /write failed/);
});

test("limpieza local expira sólo cookies del proyecto, conserva otras cookies", async (t) => {
  const fixture = cookieAdapter(t);
  await fixture.server.clearAuthCookies();
  assert.equal(fixture.written.length, 1);
  assert.equal(fixture.written[0].name, "sb-test-auth-token.0");
  assert.equal(fixture.written[0].value, "");
  assert.equal(fixture.written[0].options.maxAge, 0);
  assert.equal(fixture.written[0].options.path, "/");
});
