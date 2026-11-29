const { test } = require("node:test");
const assert = require("node:assert/strict");
const { moduleLoader } = require("./load-module.cjs");

const path = "src/app/(app)/eventos/actions.ts";
const id = "96b516de-4cf6-454b-b558-241844258d84";
const email = "operator@example.test";
const initial = { ok: null, message: "", errors: {} };
const actions = {
  createEventoAction: (api, identifier, form, state = initial) => api.createEventoAction(state, form),
  updateEventoAction: (api, identifier, form, state = initial) => api.updateEventoAction(identifier, state, form),
  closeEventoAction: (api, identifier, form, state = initial) => api.closeEventoAction(identifier, state, form),
  reopenEventoAction: (api, identifier) => api.reopenEventoAction(identifier),
};

function validForm() {
  const form = new FormData();
  form.set("pisciculturaId", id);
  form.set("tipo", "Alarma");
  form.set("inicio", "2026-07-15T09:30");
  form.set("fin", "2026-07-15T10:30");
  form.set("actorEmail", "not-the-session@example.test");
  return form;
}

for (const [name, invoke] of Object.entries(actions)) {
  test(`${name}: rechaza antes de inspeccionar entrada, consultar Prisma o revalidar`, async () => {
    const denied = new Error("AUTH_REQUIRED");
    const calls = [];
    const forbidden = (step) => () => { calls.push(step); throw new Error(step); };
    const input = new Proxy({}, { get: forbidden("entrada"), getPrototypeOf: forbidden("entrada") });
    const api = moduleLoader({
      "@/lib/auth": { requireAuthorizedUser: async () => { calls.push("auth"); throw denied; } },
      "@/lib/prisma": { prisma: new Proxy({}, { get: forbidden("Prisma") }) },
      "@/lib/eventos/validation": {
        parseEventoId: forbidden("id"), validateEvento: forbidden("formulario"), validateCierreEvento: forbidden("fin"),
      },
      "@/lib/eventos/writes": {
        createEvento: forbidden("crear"), updateEvento: forbidden("editar"),
        closeEvento: forbidden("cerrar"), reopenEvento: forbidden("reabrir"),
      },
      "next/cache": { revalidatePath: forbidden("revalidar") },
    })(path);
    await assert.rejects(invoke(api, input, input, input), (error) => error === denied);
    assert.deepEqual(calls, ["auth"]);
  });
}

function authorized() {
  const calls = [];
  const db = {};
  let result = { ok: true, changed: true, id, message: "Guardado." };
  const writes = Object.fromEntries(["createEvento", "updateEvento", "closeEvento", "reopenEvento"].map((name) => [
    name, async (...args) => { calls.push([name, ...args]); return result; },
  ]));
  const api = moduleLoader({
    "@/lib/auth": { requireAuthorizedUser: async () => { calls.push(["auth"]); return { id: "auth-id", email }; } },
    "@/lib/prisma": { prisma: db },
    "@/lib/eventos/writes": writes,
    "next/cache": { revalidatePath: (...args) => calls.push(["cache", ...args]) },
  })(path);
  return { api, db, calls, setResult(value) { result = value; } };
}

test("las cuatro acciones validadas usan el actor de sesión y revalidan solo tras el servicio", async () => {
  const { api, db, calls } = authorized();
  for (const [name, invoke] of Object.entries(actions)) {
    calls.length = 0;
    const form = validForm();
    const result = await invoke(api, ` ${id.toUpperCase()} `, form);
    assert.deepEqual(result, { ok: true, id, message: "Guardado.", errors: {} });
    const [method, client, actor, ...payload] = calls[1];
    assert.equal(method, name.replace(/Action$/, ""));
    assert.equal(client, db);
    assert.equal(actor, email);
    assert.deepEqual([calls[0], ...calls.slice(2)], [["auth"], ["cache", "/eventos"], ["cache", "/auditoria"]]);
    if (name !== "createEventoAction") assert.equal(payload.shift(), id);
    if (name === "createEventoAction" || name === "updateEventoAction") {
      assert.equal(payload[0].inicio.toISOString(), "2026-07-15T13:30:00.000Z");
      assert.equal(payload[0].pisciculturaId, id);
      assert.equal(Object.hasOwn(payload[0], "actorEmail"), false);
    } else if (name === "closeEventoAction") {
      assert.deepEqual(payload, [new Date("2026-07-15T14:30:00.000Z")]);
    } else assert.deepEqual(payload, []);
  }
});

test("entrada inválida no llega a escritura y no-op o error de negocio no revalidan", async () => {
  const { api, calls, setResult } = authorized();
  for (const [invoke, field] of [
    [() => api.createEventoAction(initial, new FormData()), "inicio"],
    [() => api.updateEventoAction("bad-id", initial, validForm()), "id"],
    [() => api.updateEventoAction(id, initial, new FormData()), "inicio"],
    [() => api.closeEventoAction(id, initial, new FormData()), "fin"],
    [() => api.closeEventoAction(null, initial, validForm()), "id"],
    [() => api.reopenEventoAction({ id }), "id"],
  ]) {
    calls.length = 0;
    const result = await invoke();
    assert.equal(result.ok, false);
    assert.ok(result.errors[field]);
    assert.deepEqual(calls, [["auth"]]);
  }
  calls.length = 0;
  setResult({ ok: true, changed: false, id, message: "Sin cambios." });
  assert.equal((await api.updateEventoAction(id, initial, validForm())).ok, true);
  assert.deepEqual(calls.map(([name]) => name), ["auth", "updateEvento"]);
  calls.length = 0;
  setResult({ ok: false, code: "INVALID_INTERVAL", field: "fin", message: "Intervalo inválido." });
  assert.deepEqual(await api.closeEventoAction(id, initial, validForm()), {
    ok: false, message: "Intervalo inválido.", errors: { fin: "Intervalo inválido." },
  });
  assert.deepEqual(calls.map(([name]) => name), ["auth", "closeEvento"]);
});
