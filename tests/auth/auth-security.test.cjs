const { test } = require("node:test");
const assert = require("node:assert/strict");
const { inspect } = require("node:util");
const { NextRequest } = require("next/server");
const { logRequests } = require("next/dist/server/dev/log-requests");
const { addRequestMeta } = require("next/dist/server/request-meta");
const { sqltag, join, raw } = require("@prisma/client/runtime/client");
const { moduleLoader } = require("./load-module.cjs");

const email = "operator@example.test";
const project = "https://qa-project.supabase.co";
const key = "publishable-qa-only";
const origin = "https://controltotal.example.test";
const endpoint = "/api/parametros/ficha-crianza/csv";
const cookieName = "sb-qa-project-auth-token";
const noStore = "private, no-store, max-age=0, must-revalidate";
const secure = { httpOnly: true, sameSite: "lax", path: "/", secure: true };
const marker = "QA_BENIGN_SECRET_SENTINEL";

function fixture(t, override = {}, { allowPrismaModule = false } = {}) {
  const env = { CONTROL_USER_EMAIL: email, NEXT_PUBLIC_SUPABASE_URL: project,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key, NODE_ENV: "test",
    CONTROL_AUTH_LOCAL_HTTP: undefined, ...override };
  const keys = new Set([...Object.keys(env), ...Object.keys(process.env).filter((name) =>
    name === "VERCEL" || name.startsWith("VERCEL_"))]);
  const previous = Object.fromEntries([...keys].map((name) => [name, process.env[name]]));
  function setEnv(name, value) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  for (const name of keys) setEnv(name, env[name]);
  t.after(() => { for (const name of keys) setEnv(name, previous[name]); });

  const state = {
    clients: [], cookieReads: 0, writes: [], failWrite: false, signOut: [], revalidations: [],
    signIn: [], userCalls: 0, claimsCalls: 0, prismaImports: 0, jar: new Map(),
    claim: () => ({ data: { claims: { sub: "opaque-id" } }, error: null }),
    user: () => ({ data: { user: { id: "opaque-id", email, private: marker } }, error: null }),
    login: () => ({ error: null }), logout: () => ({ error: null }),
  };
  const cookieStore = {
    getAll: () => [...state.jar].map(([name, value]) => ({ name, value })),
    set(name, value, options) {
      if (state.failWrite) throw new Error(marker);
      state.writes.push({ name, value, options });
      state.jar.set(name, value);
    },
  };
  const load = moduleLoader({
    "next/headers": { cookies: async () => { state.cookieReads++; return cookieStore; } },
    "next/navigation": { redirect: (destination) => { throw Object.assign(new Error("redirect"), { destination }); } },
    "next/cache": { revalidatePath: (...args) => state.revalidations.push(args) },
    "@/components/auth/login-form": { LoginForm: () => null },
    "@/components/auth/logout-form": { LogoutForm: () => null },
    // El loader CommonJS no ejecuta import.meta del cliente generado ESM.
    "@/generated/prisma/client": { Prisma: { sql: sqltag, join, raw,
      TransactionIsolationLevel: { RepeatableRead: "RepeatableRead" } } },
    get ["@/lib/prisma"]() {
      state.prismaImports++;
      if (!allowPrismaModule) assert.fail("No se permite cargar Prisma");
      return { prisma: new Proxy({}, { get() { assert.fail("No se permite usar Prisma"); } }) };
    },
    "@supabase/ssr": {
      createServerClient(url, publishableKey, options) {
        assert.equal(url, project);
        assert.equal(publishableKey, key);
        state.clients.push(options);
        return { auth: {
          getClaims: async () => { state.claimsCalls++; return state.claim(options.cookies); },
          getUser: async () => { state.userCalls++; return state.user(); },
          signInWithPassword: async (input) => { state.signIn.push(input); return state.login(); },
          signOut: async (input) => { state.signOut.push(input); return state.logout(); },
        } };
      },
    },
  });
  return {
    state, load, proxy: load("src/proxy.ts").proxy, server: load("src/lib/supabase/server.ts"),
    auth: load("src/lib/auth.ts"), csv: load("src/app/api/parametros/ficha-crianza/csv/route.ts").GET,
    actions: load("src/app/(auth)/login/actions.ts"), page: load("src/app/(auth)/login/page.tsx").default,
  };
}

const input = (path, init) => new NextRequest(origin + path, init);
const destination = (target) => (error) => error.destination === target;
const query = (reason) => ({ searchParams: Promise.resolve({ reason }) });
const login = () => {
  const form = new FormData();
  form.set("email", email);
  form.set("password", marker);
  return form;
};
function assertNoCache(headers) {
  assert.equal(headers.get("cache-control"), noStore);
  assert.equal(headers.get("expires"), "0");
  assert.equal(headers.get("pragma"), "no-cache");
}

for (const [name, env] of [
  ["Preview con credenciales residuales", { VERCEL_ENV: "preview", VERCEL: "1" }],
  ["correo ausente", { CONTROL_USER_EMAIL: undefined }],
  ["correo inválido", { CONTROL_USER_EMAIL: "not-an-email" }],
]) {
  test(`${name}: Proxy/SSR/Auth central/CSV cierran antes del SDK`, async (t) => {
    const { proxy, server, auth, csv, actions, state } = fixture(t, env);
    const result = await proxy(input(`/eventos?reason=${marker}`, { headers: { cookie: `${cookieName}.0=qa-stale` } }));
    assert.equal(result.status, 307);
    assert.equal(result.headers.get("location"), `${origin}/login?reason=configuration`);
    assertNoCache(result.headers);
    assert.equal(result.headers.get("set-cookie"), null);
    await assert.rejects(server.createClient({ canWriteCookies: true }), /acceso no está configurado/);
    assert.deepEqual(await auth.getAuthorization(), { status: "configuration" });
    assert.deepEqual(await auth.getAuthorization({ get auth() { assert.fail("No consultar Auth inyectado"); } }),
      { status: "configuration" });
    await assert.rejects(auth.requireAuthorizedUser(), destination("/login?reason=configuration"));
    assert.ok((await actions.signIn({ error: "" }, login())).error);
    for (const method of ["GET", "HEAD"]) {
      const routed = await proxy(input(`${endpoint}?fecha=no`, { method }));
      assert.equal(routed.headers.get("location"), null);
      assert.equal(routed.headers.get("x-middleware-next"), "1");
      assert.equal(routed.headers.get("cache-control"), null);
    }
    let urlReads = 0;
    const exported = await csv({ get nextUrl() { urlReads++; return input(endpoint).nextUrl; } });
    assert.equal(exported.status, 503);
    assert.equal(exported.headers.get("cache-control"), "no-store");
    assert.equal(exported.headers.get("location"), null);
    assert.deepEqual(await exported.json(), { error: "La exportación no está disponible." });
    assert.equal(urlReads, 0);
    assert.equal(state.prismaImports, 0);
    assert.deepEqual(state.clients, []);
  });
}

test("Auth y login admiten ID opaco y solo exponen ID/correo verificado", async (t) => {
  const { auth, actions, state } = fixture(t);
  assert.deepEqual(await auth.requireAuthorizedUser(), { id: "opaque-id", email });
  await assert.rejects(actions.signIn({ error: "" }, login()), destination("/"));
  assert.equal(state.userCalls, 2);
  assert.deepEqual(state.revalidations, [["/", "layout"]]);
});

test("cada Server Action privada verifica Auth directamente sin validar ni usar Prisma", async (t) => {
  const { state, load } = fixture(t, {}, { allowPrismaModule: true });
  const modules = [
    "bitacora/actions", "camaras/actions", "configuracion/actions", "configuracion/camaras-actions",
    "configuracion/event-catalog-actions", "configuracion/parametro-actions", "eventos/actions",
    "parametros/actions", "reportes/actions",
  ];
  const endpoints = modules.flatMap((name) => Object.entries(load(`src/app/(app)/${name}.ts`))
    .filter(([, value]) => typeof value === "function")
    .map(([action, invoke]) => [`${name}#${action}`, invoke]));
  assert.equal(endpoints.length, 22);
  // Algunos módulos importan el cliente estáticamente: medimos su uso y las cargas
  // diferidas desde la invocación, no confundimos un import con acceso a datos.
  const importsAtLoad = state.prismaImports;
  const forbiddenInput = new Proxy({}, { get() { assert.fail("No acceder a datos antes de Auth"); } });
  for (const [authUser, reason] of [[null, "session"], [{ id: "opaque-id", email: "other@example.test" }, "denied"]]) {
    state.user = () => ({ data: { user: authUser }, error: null });
    for (const [name, invoke] of endpoints) {
      await assert.rejects(invoke(forbiddenInput, forbiddenInput, forbiddenInput, forbiddenInput),
        destination(`/login?reason=${reason}`), name);
    }
  }
  assert.equal(state.userCalls, endpoints.length * 2);
  assert.equal(state.prismaImports, importsAtLoad);
  assert.deepEqual(state.revalidations, []);
});

for (const [name, env, expectedSecure] of [
  ["dev sin opt-in", { NODE_ENV: "development" }, true],
  ["dev opt-in local", { NODE_ENV: "development", CONTROL_AUTH_LOCAL_HTTP: "1" }, false],
  ["dev opt-in con VERCEL presente vacío", { NODE_ENV: "development", CONTROL_AUTH_LOCAL_HTTP: "1", VERCEL: "" }, true],
  ["dev opt-in con metadata Vercel", { NODE_ENV: "development", CONTROL_AUTH_LOCAL_HTTP: "1", VERCEL_ENV: "development" }, true],
  ["producción con opt-in residual", { NODE_ENV: "production", CONTROL_AUTH_LOCAL_HTTP: "1" }, true],
]) {
  test(`${name}: Proxy y adaptador SSR imponen atributos host-only`, async (t) => {
    const { proxy, server, state } = fixture(t, env);
    const expiration = new Date("2030-01-01T00:00:00Z");
    const options = { domain: ".example.test", path: "/auth", sameSite: "none", httpOnly: false,
      secure: !expectedSecure, maxAge: 42, priority: "high" };
    const chunk = { name: `${cookieName}.0`, value: "qa-renewed", options };
    const headers = { "Cache-Control": "private, no-store", Expires: "0", Pragma: "no-cache" };
    state.claim = (cookies) => {
      assert.deepEqual(cookies.getAll(), [{ name: "preference", value: "dark" }]);
      cookies.setAll([chunk], headers);
      return { data: { claims: { sub: "opaque-id" } }, error: null };
    };
    const request = input("/eventos", { headers: { cookie: "preference=dark" } });
    const response = await proxy(request);
    const expected = { ...secure, secure: expectedSecure };
    assert.equal(request.cookies.get(chunk.name).value, chunk.value);
    assert.equal(request.cookies.get("preference").value, "dark");
    assert.match(response.headers.get("x-middleware-request-cookie"), /qa-renewed/);
    const wire = response.headers.get("set-cookie");
    assert.match(wire, /\bHttpOnly\b/);
    assert.match(wire, /\bSameSite=lax\b/i);
    assert.match(wire, /\bPath=\/(?:;|$)/);
    assert.equal(/;\s*Secure\b/i.test(wire), expectedSecure);
    assert.doesNotMatch(wire, /\bDomain=/i);
    assert.equal(response.cookies.get(chunk.name).maxAge, 42);
    assert.equal(response.cookies.get(chunk.name).priority, "high");
    assertNoCache(response.headers);

    await server.createClient({ canWriteCookies: true });
    state.clients[1].cookies.setAll([{ ...chunk, options: { ...options, expires: expiration } }], headers);
    assert.deepEqual(state.clients.map((client) => client.cookieOptions), [expected, expected]);
    assert.deepEqual(state.writes, [{ name: chunk.name, value: chunk.value,
      options: { ...expected, maxAge: 42, priority: "high", expires: expiration } }]);
  });
}

test("Proxy: escrituras SSR múltiples preservan chunks/cabeceras y redirigen sin query ajena", async (t) => {
  const { state, proxy } = fixture(t);
  state.claim = (cookies) => {
    cookies.setAll([{ name: `${cookieName}.0`, value: "qa-new", options: { maxAge: 120 } }],
      { "Cache-Control": "private, no-store", Expires: "0", Pragma: "no-cache", "X-QA-First": "first" });
    cookies.setAll([{ name: `${cookieName}.1`, value: "", options: { maxAge: 0 } }],
      { "X-QA-Second": "second" });
    return { data: { claims: null }, error: { status: 401, message: marker } };
  };
  const req = input(`/eventos?reason=${marker}&next=https://elsewhere.example.test`,
    { headers: { cookie: `${cookieName}.0=qa-old; ${cookieName}.1=qa-old2; preference=dark` } });
  const response = await proxy(req);
  assert.deepEqual(req.cookies.getAll().map(({ name, value }) => [name, value]),
    [[`${cookieName}.0`, "qa-new"], [`${cookieName}.1`, ""], ["preference", "dark"]]);
  assert.equal(response.status, 307);
  assert.equal(response.headers.get("location"), `${origin}/login?reason=session`);
  assertNoCache(response.headers);
  assert.deepEqual(response.cookies.getAll().map(({ name, value, maxAge, httpOnly, secure: flag }) =>
    [name, value, maxAge, httpOnly, flag]), [[`${cookieName}.0`, "qa-new", 120, true, true],
    [`${cookieName}.1`, "", 0, true, true]]);
  const routed = await proxy(input(endpoint));
  assert.equal(routed.headers.get("location"), null);
  assert.equal(routed.headers.get("x-qa-first"), "first");
  assert.equal(routed.headers.get("x-qa-second"), "second");
  assert.equal(routed.headers.get("cache-control"), null);
  assert.equal(routed.headers.get("expires"), "0");
  assert.equal(routed.headers.get("pragma"), "no-cache");
});

test("Proxy aísla dos renovaciones concurrentes; los claims no dan acceso al CSV", async (t) => {
  const { state, proxy, csv } = fixture(t);
  let unblock;
  const gate = new Promise((resolve) => { unblock = resolve; });
  state.claim = async (cookies) => {
    const [{ value }] = cookies.getAll();
    if (value === "qa-a") await gate;
    else unblock();
    cookies.setAll([{ name: cookieName, value, options: { maxAge: 60 } }], { "Cache-Control": "private, no-store" });
    return { data: { claims: { sub: value } }, error: null };
  };
  const [a, b] = await Promise.all(["qa-a", "qa-b"].map((value) => proxy(input(endpoint,
    { headers: { cookie: `${cookieName}=${value}` } }))));
  assert.deepEqual([a, b].map((res) => res.cookies.get(cookieName).value), ["qa-a", "qa-b"]);
  state.user = () => ({ data: { user: null }, error: { name: "AuthSessionMissingError" } });
  const response = await csv({ get nextUrl() { assert.fail("No leer fecha antes de Auth"); } });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("logout local expira solo cookie base y chunks numéricos con opciones de escritura equivalentes", async (t) => {
  const { actions, state } = fixture(t);
  const names = [cookieName, `${cookieName}.0`, `${cookieName}.12`];
  for (const name of [...names, `${cookieName}.other`, `${cookieName}-code-verifier`, "sb-other-auth-token", "preference"]) {
    state.jar.set(name, "qa-fixture");
  }
  state.logout = () => ({ error: { status: 503, message: marker } });
  await assert.rejects(actions.signOut(), destination("/login?reason=logout-local"));
  assert.deepEqual(state.signOut, [{ scope: "local" }]);
  assert.deepEqual(state.writes, names.map((name) => ({ name, value: "", options: { ...secure, maxAge: 0 } })));
  assert.deepEqual(state.revalidations, [["/", "layout"]]);
});

test("fallo de limpieza local no afirma cierre ni permite completar el login", async (t) => {
  const { actions, state, page } = fixture(t);
  state.jar.set(cookieName, "qa-fixture");
  state.failWrite = true;
  state.logout = () => { throw new Error(marker); };
  await assert.rejects(actions.signOut(), destination("/login?reason=logout-failed"));
  assert.deepEqual(state.revalidations, [["/", "layout"]]);
  const retry = inspect(await page(query("logout-failed")), { depth: null });
  assert.match(retry, /No se pudo confirmar la limpieza/);
  assert.match(retry, /LogoutForm/);
  state.user = () => ({ data: { user: { id: "opaque-id", email: "other@example.test" } }, error: null });
  const result = await actions.signIn({ error: "" }, login());
  assert.deepEqual(result, { error: "No se pudo completar el inicio de sesión ni limpiar la sesión local." });
  assert.deepEqual(state.signOut, [{ scope: "local" }, { scope: "local" }]);
  assert.deepEqual(state.revalidations, [["/", "layout"]]);
});

test("/login interpreta únicamente reasons permitidas, nunca eco ni propiedades heredadas", async (t) => {
  const { page, state } = fixture(t);
  state.user = () => ({ data: { user: null }, error: null });
  for (const unknown of [marker, ["session", "unavailable"], "__proto__", "constructor", "toString"]) {
    const tree = inspect(await page(query(unknown)), { depth: null });
    assert.doesNotMatch(tree, /role: 'status'|QA_BENIGN_SECRET_SENTINEL/);
  }
  for (const [reason, text] of Object.entries({
    session: /Inicia sesión para continuar/,
    denied: /Esta cuenta no tiene acceso/,
    configuration: /El acceso no está configurado/,
    unavailable: /No se pudo verificar la sesión/,
    "logout-local": /No se pudo confirmar el cierre remoto/,
    "logout-failed": /No se pudo confirmar la limpieza/,
  })) assert.match(inspect(await page(query(reason)), { depth: null }), text);
});

test("errores de Auth no propagan marcador a logs, respuestas ni redirecciones", async (t) => {
  const { proxy, actions, auth, csv, state } = fixture(t);
  const logs = [];
  for (const name of ["log", "info", "warn", "error", "debug"]) {
    t.mock.method(console, name, (...args) => logs.push(args));
  }
  const fault = () => { throw new Error(marker); };
  state.user = state.claim = state.login = state.logout = fault;
  const response = await proxy(input(`/eventos?secret=${marker}`));
  assert.equal(response.headers.get("location"), `${origin}/login?reason=unavailable`);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.deepEqual(await auth.getAuthorization(), { status: "unavailable" });
  assert.doesNotMatch(JSON.stringify(await actions.signIn({ error: "" }, login())), new RegExp(marker));
  await assert.rejects(actions.signOut(), destination("/login?reason=logout-local"));
  const exported = await csv(input(endpoint));
  assert.equal(exported.status, 503);
  assert.equal(exported.headers.get("cache-control"), "no-store");
  assert.doesNotMatch(await exported.text(), new RegExp(marker));
  assert.doesNotMatch(inspect(logs, { depth: null }), new RegExp(marker));
});

test("config real desactiva los canales Next; su logger omite URL y argumentos con marcador", (t) => {
  const { logging } = moduleLoader()("next.config.ts").default;
  assert.equal(logging.serverFunctions, false);
  assert.equal(logging.incomingRequests, false);
  assert.equal(logging.browserToTerminal, false);
  const request = { method: "POST", url: `/login?sample=${marker}` };
  addRequestMeta(request, "devServerActionLog", {
    args: [marker], functionName: "signIn", duration: 1, location: "fixture",
  });
  const emitted = [];
  const sink = t.mock.method(process.stdout, "write", (chunk) => { emitted.push(String(chunk)); return true; });
  try {
    logRequests(request, { statusCode: 200 }, logging, 0n, 1n);
    assert.deepEqual(emitted, []);
    // Control positivo: el logger instalado habría emitido ambos marcadores.
    logRequests(request, { statusCode: 200 }, { ...logging, incomingRequests: true }, 0n, 1n);
    assert.equal(emitted.filter((line) => line.includes(marker)).length, 2);
  } finally {
    sink.mock.restore();
  }
});
