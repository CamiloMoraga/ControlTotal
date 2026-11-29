const { test } = require("node:test");
const assert = require("node:assert/strict");
const { moduleLoader } = require("./load-module.cjs");

const path = "src/app/(app)/eventos/actions.ts";
const id = "96b516de-4cf6-454b-b558-241844258d84";
const email = "operator@example.test";
const expectedUpdatedAt = "2026-07-15T13:30:00.007Z";
const updatedAt = new Date("2026-07-15T13:30:00.008Z");
const initial = { ok: null, message: "", errors: {} };
const actions = {
  createEventoAction: (api, identifier, form, state = initial) => api.createEventoAction(state, form),
  updateEventoAction: (api, identifier, form, state = initial) => api.updateEventoAction(identifier, state, form),
  closeEventoAction: (api, identifier, form, state = initial) => api.closeEventoAction(identifier, state, form),
  reopenEventoAction: (api, identifier, form, state = initial) => api.reopenEventoAction(identifier, state, form),
};
const invokeDelete = (api, identifier, form, state = initial) => api.deleteEventoAction(identifier, state, form);

function validForm(withRevision = true) {
  const form = new FormData();
  form.set("pisciculturaId", id);
  form.set("tipo", "Alarma");
  form.set("inicio", "2026-07-15T09:30");
  form.set("fin", "2026-07-15T10:30");
  form.set("actorEmail", "not-the-session@example.test");
  if (withRevision) form.set("expectedUpdatedAt", expectedUpdatedAt);
  return form;
}

for (const [name, invoke] of Object.entries({ ...actions, deleteEventoAction: invokeDelete })) {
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
        validateExpectedUpdatedAt: forbidden("revisión"), validateEliminacionEvento: forbidden("eliminación"),
      },
      "@/lib/eventos/writes": {
        createEvento: forbidden("crear"), updateEvento: forbidden("editar"),
        closeEvento: forbidden("cerrar"), reopenEvento: forbidden("reabrir"), deleteEvento: forbidden("eliminar"),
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
  let result = { ok: true, changed: true, id, updatedAt, message: "Guardado." };
  const writes = Object.fromEntries(["createEvento", "updateEvento", "closeEvento", "reopenEvento", "deleteEvento"].map((name) => [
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
    const form = validForm(name !== "createEventoAction");
    const result = await invoke(api, ` ${id.toUpperCase()} `, form);
    assert.deepEqual(result, { ok: true, id, updatedAt: updatedAt.toISOString(), message: "Guardado.", errors: {} });
    const [method, client, actor, ...payload] = calls[1];
    assert.equal(method, name.replace(/Action$/, ""));
    assert.equal(client, db);
    assert.equal(actor, email);
    assert.deepEqual([calls[0], ...calls.slice(2)], [["auth"], ["cache", "/eventos"], ["cache", "/auditoria"]]);
    if (name !== "createEventoAction") {
      assert.equal(payload.shift(), id);
      assert.deepEqual(payload.pop(), new Date(expectedUpdatedAt));
    }
    if (name === "createEventoAction" || name === "updateEventoAction") {
      assert.equal(payload.length, 1);
      assert.equal(payload[0].inicio.toISOString(), "2026-07-15T13:30:00.000Z");
      assert.equal(payload[0].pisciculturaId, id);
      assert.equal(Object.hasOwn(payload[0], "actorEmail"), false);
      assert.equal(Object.hasOwn(payload[0], "expectedUpdatedAt"), false);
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
    [() => api.reopenEventoAction({ id }, initial, validForm()), "id"],
  ]) {
    calls.length = 0;
    const result = await invoke();
    assert.equal(result.ok, false);
    assert.ok(result.errors[field]);
    assert.deepEqual(calls, [["auth"]]);
  }
  calls.length = 0;
  setResult({ ok: true, changed: false, id, updatedAt: new Date(expectedUpdatedAt), message: "Sin cambios." });
  assert.deepEqual(await api.updateEventoAction(id, initial, validForm()), {
    ok: true, id, updatedAt: expectedUpdatedAt, message: "Sin cambios.", errors: {},
  });
  assert.deepEqual(calls.map(([name]) => name), ["auth", "updateEvento"]);
  calls.length = 0;
  setResult({ ok: false, code: "INVALID_INTERVAL", field: "fin", message: "Intervalo inválido." });
  assert.deepEqual(await api.closeEventoAction(id, initial, validForm()), {
    ok: false, code: "INVALID_INTERVAL", message: "Intervalo inválido.", errors: { fin: "Intervalo inválido." },
  });
  assert.deepEqual(calls.map(([name]) => name), ["auth", "closeEvento"]);
});

for (const [name, invoke] of Object.entries(actions).filter(([name]) => name !== "createEventoAction")) {
  test(`${name}: revisión ausente, inválida o duplicada no llega al servicio; conflicto no revalida`, async () => {
    const { api, calls, setResult } = authorized();
    for (const values of [[], ["2026-07-15T13:30:00.007+00:00"], [expectedUpdatedAt, expectedUpdatedAt]]) {
      const form = validForm(false);
      for (const value of values) form.append("expectedUpdatedAt", value);
      const result = await invoke(api, id, form);
      assert.equal(result.ok, false);
      assert.ok(result.errors.expectedUpdatedAt);
      assert.deepEqual(calls.splice(0), [["auth"]]);
    }

    setResult({ ok: false, code: "CONFLICT", message: "Recarga para revisar la versión actual." });
    assert.deepEqual(await invoke(api, id, validForm()), {
      ok: false, code: "CONFLICT", message: "Recarga para revisar la versión actual.", errors: {},
    });
    assert.deepEqual(calls.map(([step]) => step), ["auth", name.replace(/Action$/, "")]);
  });
}

test("deleteEventoAction: UUID, formulario o revisión inválidos no llaman al servicio ni invalidan", async () => {
  const { api, calls } = authorized();
  const duplicate = validForm();
  duplicate.append("expectedUpdatedAt", expectedUpdatedAt);
  const nonCanonical = validForm();
  nonCanonical.set("expectedUpdatedAt", "2026-07-15T13:30:00.007+00:00");
  for (const [identifier, form, field] of [
    ["bad-id", validForm(), "id"], [[id], validForm(), "id"],
    [id, null, "form"], [id, validForm(false), "expectedUpdatedAt"],
    [id, nonCanonical, "expectedUpdatedAt"], [id, duplicate, "expectedUpdatedAt"],
  ]) {
    const result = await invokeDelete(api, identifier, form);
    assert.equal(result.ok, false);
    assert.deepEqual(Object.keys(result.errors), [field]);
    assert.deepEqual(calls.splice(0), [["auth"]]);
  }
});

test("deleteEventoAction: usa el actor de sesión e invalida solo /eventos en éxito y sin devolver revisión", async () => {
  const { api, db, calls, setResult } = authorized();
  const form = new FormData();
  form.set("expectedUpdatedAt", expectedUpdatedAt);
  form.set("actorEmail", "not-the-session@example.test");
  setResult({ ok: true, changed: true, id, message: "Evento eliminado." });
  assert.deepEqual(await invokeDelete(api, id.toUpperCase(), form), {
    ok: true, id, message: "Evento eliminado.", errors: {},
  });
  assert.deepEqual(calls, [["auth"], ["deleteEvento", db, email, id, new Date(expectedUpdatedAt)], ["cache", "/eventos"]]);
});

test("deleteEventoAction: NOT_FOUND, CONFLICT y UNAVAILABLE se propagan sin invalidar", async () => {
  const { api, db, calls, setResult } = authorized();
  for (const [code, message] of [
    ["NOT_FOUND", "El evento ya no existe."],
    ["CONFLICT", "Recarga para revisar la versión actual."],
    ["UNAVAILABLE", "No se pudo eliminar el evento."],
  ]) {
    setResult({ ok: false, code, message });
    assert.deepEqual(await invokeDelete(api, id, validForm()), { ok: false, code, message, errors: {} });
    assert.deepEqual(calls.splice(0), [["auth"], ["deleteEvento", db, email, id, new Date(expectedUpdatedAt)]]);
  }
});
