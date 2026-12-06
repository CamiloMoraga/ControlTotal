import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { getMonitorCamaras, listCamarasConfiguracion } from "../../src/lib/camaras/queries.ts";
import * as v from "../../src/lib/camaras/validation.ts";
import * as w from "../../src/lib/camaras/writes.ts";
import { expectConstraint, snapshot, testClient, withRollback } from "./helpers.ts";

const actor = { email: `camaras-${randomUUID()}@example.test` };
const run = (db, writer, schema, input) => writer(db, schema.parse(input), actor);
const create = (db, pisciculturaId, nombre, extra = {}) =>
  run(db, w.createCamara, v.crearCamaraSchema, { pisciculturaId, nombre, ...extra });
const edit = (db, camaraId, nombre, extra = {}) =>
  run(db, w.updateCamara, v.editarCamaraSchema, { camaraId, nombre, ...extra });
const active = (db, camaraId, activa) =>
  run(db, w.toggleCamaraActiva, v.cambiarEstadoActivoCamaraSchema, { camaraId, activa });
const state = (db, camaraId, estado, extra = {}) =>
  run(db, w.cambiarEstadoCamara, v.cambiarEstadoCamaraSchema, { camaraId, estado, ...extra });
const camNote = (db, camaraId, extra = {}) =>
  run(db, w.actualizarNotaCamara, v.actualizarNotaCamaraSchema, { camaraId, ...extra });
const centerNote = (db, pisciculturaId, extra = {}) =>
  run(db, w.actualizarNotaCentroCamaras, v.actualizarNotaCentroCamarasSchema, { pisciculturaId, ...extra });

const makeCenter = (tx, data = {}) => tx.piscicultura.create({
  data: { nombre: `QA cámaras ${randomUUID()}`, ...data },
});
const makeCamera = (tx, pisciculturaId, nombre, data = {}) =>
  tx.camara.create({ data: { pisciculturaId, nombre, ...data } });
const camera = (tx, id) => tx.camara.findUniqueOrThrow({ where: { id } });
const center = (tx, id) => tx.piscicultura.findUniqueOrThrow({ where: { id } });
const history = (tx, camaraId) => tx.incidenciaCamara.findMany({ where: { camaraId }, orderBy: { inicio: "asc" } });
const auditWhere = { actorEmail: actor.email };
const audits = (tx) => tx.auditoria.findMany({ where: auditWhere, orderBy: { id: "asc" } });
const auditCount = (tx) => tx.auditoria.count({ where: auditWhere });
const cameraSnapshot = ({ pisciculturaId, nombre, orden, activa, nota }) => ({ pisciculturaId, nombre, orden, activa, nota });
const incidentSnapshot = ({ camaraId, tipo, inicio, fin, observacion }) =>
  ({ camaraId, tipo, inicio: inicio.toISOString(), fin: fin?.toISOString() ?? null, observacion });

function success(result, id, changed = true) {
  assert.deepEqual(result, { ok: true, changed, id });
  return id;
}

function created(result) {
  assert.match(result.id ?? "", /^[0-9a-f-]{36}$/i, JSON.stringify(result));
  return success(result, result.id);
}

function failure(result, code, field) {
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(result.code, code);
  if (field) assert.equal(result.field, field);
}

function oneAudit(rows, modulo, entidad, entidadId, accion, antes, despues) {
  const matches = rows.filter((row) => row.modulo === modulo && row.entidad === entidad &&
    row.entidadId === entidadId && row.accion === accion);
  assert.equal(matches.length, 1, `${modulo}/${entidad}/${accion}`);
  assert.deepEqual([matches[0].antes, matches[0].despues], [antes, despues]);
}

// Los servicios nunca reciben el cliente raíz para escrituras. El savepoint
// representa su límite transaccional; withRollback revierte también los fixtures.
function scopedWriter(tx, auditFault) {
  const rolledBack = [];
  return {
    rolledBack,
    async $transaction(work, options) {
      assert.equal(options?.isolationLevel, "ReadCommitted");
      await tx.$executeRaw`SAVEPOINT camaras_service`;
      try {
        return await work(auditFault ? {
          $queryRaw: tx.$queryRaw.bind(tx),
          piscicultura: tx.piscicultura, camara: tx.camara, incidenciaCamara: tx.incidenciaCamara,
          auditoria: { create: auditFault },
        } : tx);
      } catch (error) {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT camaras_service`;
        rolledBack.push(error);
        throw error;
      } finally {
        await tx.$executeRaw`RELEASE SAVEPOINT camaras_service`;
      }
    },
  };
}

const readOrder = ["piscicultura", "camara", "incidenciaCamara"];
function trackedReads(tx) {
  const trace = [];
  let pending = false;
  const db = Object.fromEntries(readOrder.map((model) => [model, {
    async findMany(args) {
      assert.equal(pending, false, `Consulta solapada: ${model}`);
      pending = true;
      trace.push(`${model}:inicio`);
      try {
        return await tx[model].findMany(args);
      } finally {
        trace.push(`${model}:fin`);
        pending = false;
      }
    },
  }]));
  return { db, assertTrace: () => assert.deepEqual(trace, readOrder.flatMap((model) => [`${model}:inicio`, `${model}:fin`])) };
}

function scopedReader(tx) {
  return {
    async $transaction(work, options) {
      assert.equal(options?.isolationLevel, "RepeatableRead");
      const { db, assertTrace } = trackedReads(tx);
      const result = await work(db);
      assertTrace();
      return result;
    },
  };
}

test("Cámaras en PostgreSQL local: rollback incondicional y 19 conteos intactos", async (t) => {
  const db = testClient();
  try {
    const before = await snapshot(db);
    assert.equal(Object.keys(before).length, 19);
    assert.ok(Object.values(before).every(Number.isInteger));
    t.diagnostic(`Antes (19 tablas): ${JSON.stringify(before)}`);
    const pgWarnings = [];
    const onWarning = (warning) => {
      if (warning.name === "DeprecationWarning" &&
          warning.message.startsWith("Calling client.query() when the client is already executing a query is deprecated")) {
        pgWarnings.push(warning.message);
      }
    };
    process.on("warning", onWarning);
    let testError;
    try {
      await t.test("catálogo: unicidad por centro incluso inactiva, editar y no-op, activar/desactivar", () =>
        withRollback(db, async (tx) => {
          const svc = scopedWriter(tx);
          const primero = await makeCenter(tx);
          const segundo = await makeCenter(tx);
          const inactivo = await makeCenter(tx, { activa: false });
          const id = created(await create(svc, primero.id, "  Cámara\t Norte  "));
          const original = await camera(tx, id);
          assert.deepEqual(cameraSnapshot(original), {
            pisciculturaId: primero.id, nombre: "Cámara Norte", orden: 0, activa: true, nota: null,
          });
          failure(await create(svc, primero.id, "CAMARA  NORTE"), "DUPLICATE", "nombre");
          const sibling = created(await create(svc, primero.id, "Entrada", { nota: " lateral " }));
          failure(await edit(svc, sibling, "camara   norte"), "DUPLICATE", "nombre");
          const otro = created(await create(svc, segundo.id, "Cámara Norte"));
          assert.equal((await camera(tx, otro)).pisciculturaId, segundo.id);
          failure(await create(svc, inactivo.id, "Bloqueada"), "INACTIVE_CENTER", "pisciculturaId");
          failure(await create(svc, randomUUID(), "No centro"), "NOT_FOUND", "pisciculturaId");

          success(await edit(svc, id, " Muelle ", { orden: 2147483647, nota: " Verificar " }), id);
          const edited = await camera(tx, id);
          assert.deepEqual(cameraSnapshot(edited), { ...cameraSnapshot(original), nombre: "Muelle", orden: 2147483647, nota: "Verificar" });
          const count = await auditCount(tx);
          success(await edit(svc, id, " Muelle ", { orden: 2147483647 }), id, false);
          assert.deepEqual(await camera(tx, id), edited);
          assert.equal(await auditCount(tx), count);

          success(await active(svc, id, false), id);
          const desactivada = await camera(tx, id);
          assert.equal(desactivada.activa, false);
          failure(await create(svc, primero.id, "MÜELLE"), "DUPLICATE", "nombre");
          failure(await camNote(svc, id, { nota: "no" }), "INACTIVE_CAMERA", "camaraId");
          success(await active(svc, id, false), id, false);
          success(await active(svc, id, true), id);
          const restaurada = await camera(tx, id);
          assert.equal(restaurada.activa, true);
          const camaraCentroInactivo = await makeCamera(tx, inactivo.id, "Histórica", { activa: false });
          failure(await active(svc, camaraCentroInactivo.id, true), "INACTIVE_CENTER", "pisciculturaId");
          failure(await state(svc, camaraCentroInactivo.id, "OK"), "INACTIVE_CENTER", "pisciculturaId");
          const rows = await audits(tx);
          assert.equal(rows.length, 6);
          oneAudit(rows, "configuracion", "camara", id, "CREATE", null, cameraSnapshot(original));
          oneAudit(rows, "configuracion", "camara", id, "UPDATE", cameraSnapshot(original), cameraSnapshot(edited));
          oneAudit(rows, "configuracion", "camara", id, "DEACTIVATE", cameraSnapshot(edited), cameraSnapshot(desactivada));
          oneAudit(rows, "configuracion", "camara", id, "ACTIVATE", cameraSnapshot(desactivada), cameraSnapshot(restaurada));
        }));

      await t.test("monitor: transiciones, historial, observación sin reinicio, índice parcial y CHECK físicos", (st) =>
        withRollback(db, async (tx) => {
          const svc = scopedWriter(tx);
          const site = await makeCenter(tx);
          const row = await makeCamera(tx, site.id, "Monitor", { nota: "Nota de cámara" });
          const id = row.id;
          const now = Date.parse("2026-10-26T10:00:00Z");
          st.mock.method(Date, "now", () => now);
          success(await state(svc, id, "OK", { observacion: "ignorada" }), id, false);
          assert.deepEqual(await history(tx, id), []);
          success(await state(svc, id, "INTERMITENTE", { observacion: " Revisar " }), id);
          const [first] = await history(tx, id);
          assert.deepEqual(incidentSnapshot(first), {
            camaraId: id, tipo: "INTERMITENTE", inicio: new Date(now).toISOString(), fin: null, observacion: "Revisar",
          });
          const persisted = (await getMonitorCamaras(scopedReader(tx))).pisciculturas.find(({ id }) => id === site.id).camaras[0];
          assert.deepEqual(persisted, {
            id, ...cameraSnapshot(row), estado: "INTERMITENTE",
            incidenciaActiva: { id: first.id, tipo: first.tipo, inicio: first.inicio.toISOString(), observacion: first.observacion },
          });

          // Insertar directamente con Prisma evita la validación del servicio.
          let uniquenessError;
          await expectConstraint(tx, async () => {
            try {
              await tx.incidenciaCamara.create({ data: { camaraId: id, tipo: "FALLA", inicio: first.inicio } });
            } catch (error) {
              uniquenessError = error;
              throw error;
            }
          }, ["23505", "P2002"]);
          assert.equal(uniquenessError.meta?.driverAdapterError?.cause?.constraint?.index, "incidencia_camara_una_abierta");
          for (const fin of [first.inicio, new Date(now - 1)]) {
            await expectConstraint(tx, () => tx.$executeRaw`
              UPDATE incidencia_camara SET fin = ${fin} WHERE id = ${first.id}::uuid`, ["23514"]);
          }
          assert.deepEqual(await history(tx, id), [first]);
          success(await state(svc, id, "INTERMITENTE"), id, false);
          success(await state(svc, id, "INTERMITENTE", { observacion: " Revisar " }), id, false);
          assert.deepEqual(await history(tx, id), [first]);
          assert.equal(await auditCount(tx), 1);
          success(await state(svc, id, "INTERMITENTE", { observacion: " Viento " }), id);
          const [updated] = await history(tx, id);
          assert.equal(updated.id, first.id);
          assert.deepEqual(updated.inicio, first.inicio);
          assert.equal(updated.observacion, "Viento");

          success(await state(svc, id, "FALLA"), id);
          const [closed, falla] = await history(tx, id);
          assert.notEqual(falla.id, first.id);
          assert.equal(closed.id, first.id);
          assert.deepEqual(closed.fin, falla.inicio);
          assert.equal(closed.fin.getTime(), first.inicio.getTime() + 1);
          assert.equal(falla.tipo, "FALLA");
          assert.equal(falla.observacion, null);
          assert.equal(falla.fin, null);

          success(await state(svc, id, "OK", { observacion: "No se guarda" }), id);
          const rows = await history(tx, id);
          assert.equal(rows.length, 2);
          const [, final] = rows;
          assert.equal(final.fin.getTime(), final.inicio.getTime() + 1);
          assert.equal(final.observacion, null);
          assert.deepEqual(await camera(tx, id), row);
          const result = await getMonitorCamaras(scopedReader(tx));
          const [ok] = result.pisciculturas.find(({ id }) => id === site.id).camaras;
          assert.equal(ok.estado, "OK");
          assert.equal(ok.incidenciaActiva, null);
          const auditRows = await audits(tx);
          assert.equal(auditRows.length, 5);
          oneAudit(auditRows, "camaras", "incidencia_camara", first.id, "CREATE", null, incidentSnapshot(first));
          oneAudit(auditRows, "camaras", "incidencia_camara", first.id, "UPDATE", incidentSnapshot(first), incidentSnapshot(updated));
          oneAudit(auditRows, "camaras", "incidencia_camara", first.id, "CLOSE", incidentSnapshot(updated), incidentSnapshot(closed));
          oneAudit(auditRows, "camaras", "incidencia_camara", falla.id, "CREATE", null, incidentSnapshot(falla));
          oneAudit(auditRows, "camaras", "incidencia_camara", falla.id, "CLOSE", incidentSnapshot(falla), incidentSnapshot(final));
        }));

      await t.test("desactivar cierra incidencia en la misma transacción; fallo de segunda auditoría revierte todo", () =>
        withRollback(db, async (tx) => {
          const svc = scopedWriter(tx);
          const site = await makeCenter(tx);
          const row = await makeCamera(tx, site.id, "Desactivar");
          success(await state(svc, row.id, "FALLA"), row.id);
          const [open] = await history(tx, row.id);
          const originalAudits = await audits(tx);
          const error = new Error("Fallo inyectado al auditar desactivación");
          let observed;
          const fault = scopedWriter(tx, async (args) => {
            if (args.data.accion === "CLOSE") return tx.auditoria.create(args);
            assert.equal(args.data.accion, "DEACTIVATE");
            observed = { row: await camera(tx, row.id), history: await history(tx, row.id), audits: await audits(tx) };
            throw error;
          });
          failure(await active(fault, row.id, false), "UNAVAILABLE");
          assert.equal(fault.rolledBack.length, 1);
          assert.equal(fault.rolledBack[0], error);
          assert.equal(observed.row.activa, false);
          assert.ok(observed.history[0].fin > open.inicio);
          assert.equal(observed.audits.length, originalAudits.length + 1);
          oneAudit(observed.audits, "camaras", "incidencia_camara", open.id, "CLOSE",
            incidentSnapshot(open), incidentSnapshot(observed.history[0]));
          assert.deepEqual(await camera(tx, row.id), row);
          assert.deepEqual(await history(tx, row.id), [open]);
          assert.deepEqual(await audits(tx), originalAudits);

          success(await active(svc, row.id, false), row.id);
          const inactive = await camera(tx, row.id);
          const [closed] = await history(tx, row.id);
          assert.equal(inactive.activa, false);
          assert.ok(closed.fin > open.inicio);
          const persisted = await audits(tx);
          assert.equal(persisted.length, originalAudits.length + 2);
          oneAudit(persisted, "camaras", "incidencia_camara", open.id, "CLOSE", incidentSnapshot(open), incidentSnapshot(closed));
          oneAudit(persisted, "configuracion", "camara", row.id, "DEACTIVATE", cameraSnapshot(row), cameraSnapshot(inactive));
          success(await active(svc, row.id, true), row.id);
          assert.equal((await camera(tx, row.id)).activa, true);
          assert.deepEqual(await history(tx, row.id), [closed]);
        }));

      await t.test("notas independientes: auditoría y recuperación de fila/revisión ante fallo de cada auditoría", () =>
        withRollback(db, async (tx) => {
          const svc = scopedWriter(tx);
          const site = await makeCenter(tx);
          const row = await makeCamera(tx, site.id, "Notas");
          success(await state(svc, row.id, "FALLA", { observacion: "Observación independiente" }), row.id);
          const incident = await history(tx, row.id);
          success(await camNote(svc, row.id, { nota: " Nota Cámara " }), row.id);
          success(await centerNote(svc, site.id, { notaCamaras: " Nota Centro " }), site.id);
          const initial = await audits(tx);
          const cam = await camera(tx, row.id);
          const pisc = await center(tx, site.id);
          assert.deepEqual([cam.nota, pisc.notaCamaras], ["Nota Cámara", "Nota Centro"]);
          assert.equal(initial.length, 3);
          oneAudit(initial, "camaras", "camara", row.id, "UPDATE", cameraSnapshot(row), cameraSnapshot(cam));
          oneAudit(initial, "camaras", "piscicultura", site.id, "UPDATE", { notaCamaras: null }, { notaCamaras: "Nota Centro" });
          for (const [writer, fixture, field, entity, read] of [
            [camNote, cam, "nota", "camara", camera],
            [centerNote, pisc, "notaCamaras", "piscicultura", center],
          ]) {
            success(await writer(svc, fixture.id), fixture.id, false);
            success(await writer(svc, fixture.id, { [field]: ` ${fixture[field]} ` }), fixture.id, false);
            const error = new Error(`Fallo inyectado: ${entity}`);
            let seen;
            const fault = scopedWriter(tx, async ({ data }) => {
              assert.equal(data.entidad, entity);
              assert.equal(data.entidadId, fixture.id);
              seen = await read(tx, fixture.id);
              throw error;
            });
            failure(await writer(fault, fixture.id, { [field]: " \t " }), "UNAVAILABLE");
            assert.equal(fault.rolledBack.length, 1);
            assert.equal(fault.rolledBack[0], error);
            assert.equal(seen[field], null, "Debe modificarse antes de intentar auditar");
            assert.deepEqual(await read(tx, fixture.id), fixture);
            assert.deepEqual(await audits(tx), initial);
          }
          assert.deepEqual(await history(tx, row.id), incident);
        }));

      await t.test("lecturas con fixtures: estados, filtros por cámara/centro, orden y consolidación", () =>
        withRollback(db, async (tx) => {
          const scope = `QA ${randomUUID()}`;
          const z = await makeCenter(tx, { nombre: `${scope} Z`, orden: -30 });
          const b = await makeCenter(tx, { nombre: `${scope} B`, orden: -30 });
          const a = await makeCenter(tx, { nombre: `${scope} A`, orden: -20, notaCamaras: "Centro" });
          const empty = await makeCenter(tx, { nombre: `${scope} sin cámaras`, orden: -10 });
          const excluded = await makeCenter(tx, { activa: false, orden: -40 });
          const zOk = await makeCamera(tx, z.id, "Z");
          const bOk = await makeCamera(tx, b.id, "B");
          const norte = await makeCamera(tx, a.id, "Norte", { orden: 3, nota: "Cámara" });
          const sur = await makeCamera(tx, a.id, "Sur", { orden: 3 });
          const fondo = await makeCamera(tx, a.id, "Z Fondo", { orden: 1 });
          const off = await makeCamera(tx, a.id, "Inactiva", { activa: false, orden: 0 });
          const other = await makeCamera(tx, excluded.id, "Activa de centro inactivo");
          const svc = scopedReader(tx);
          await tx.incidenciaCamara.create({ data: { camaraId: norte.id, tipo: "INTERMITENTE", inicio: new Date("2026-10-25T00:00:00Z") } });
          await tx.incidenciaCamara.create({ data: { camaraId: sur.id, tipo: "FALLA", inicio: new Date("2026-10-25T00:00:00Z") } });
          const list = (filtros) => listCamarasConfiguracion(svc, filtros);
          const ids = (rows) => rows.map(({ id }) => id);
          const all = await list({ pisciculturaId: a.id });
          assert.deepEqual(ids(all), [off.id, fondo.id, norte.id, sur.id]);
          assert.deepEqual(all.map(({ tieneIncidenciaAbierta }) => tieneIncidenciaAbierta), [false, false, true, true]);
          assert.deepEqual(ids(await list({ pisciculturaId: a.id, estado: "activas" })), [fondo.id, norte.id, sur.id]);
          assert.deepEqual(ids(await list({ pisciculturaId: a.id, estado: "inactivas" })), [off.id]);
          assert.deepEqual(ids(await list({ pisciculturaId: empty.id })), []);
          const [inactivo] = await list({ pisciculturaId: excluded.id, estado: "activas" });
          assert.equal(inactivo.id, other.id);
          assert.equal(inactivo.piscicultura.activa, false);
          const idsFixtures = new Set([other, bOk, zOk, off, fondo, norte, sur].map(({ id }) => id));
          assert.deepEqual(ids((await list()).filter(({ id }) => idsFixtures.has(id))), [...idsFixtures]);

          const monitor = await getMonitorCamaras(svc);
          const centerIds = new Set([a, b, z, empty, excluded].map(({ id }) => id));
          const related = monitor.pisciculturas.filter(({ id }) => centerIds.has(id));
          assert.deepEqual(ids(related), [b.id, z.id, a.id, empty.id]);
          const [, , withCameras, withoutCameras] = related;
          assert.equal(withCameras.notaCamaras, "Centro");
          assert.deepEqual(ids(withCameras.camaras), [fondo.id, norte.id, sur.id]);
          assert.deepEqual(withCameras.camaras.map(({ estado, nota }) => [estado, nota]),
            [["OK", null], ["INTERMITENTE", "Cámara"], ["FALLA", null]]);
          assert.deepEqual(withCameras.resumen, { totalActivas: 3, ok: 1, intermitentes: 1, fallas: 1, afectadas: 2, porcentajeAfectacion: 67 });
          assert.deepEqual(withoutCameras.camaras, []);
          assert.deepEqual(withoutCameras.resumen,
            { totalActivas: 0, ok: 0, intermitentes: 0, fallas: 0, afectadas: 0, porcentajeAfectacion: 0 });
          const allStates = monitor.pisciculturas.flatMap(({ camaras }) => camaras.map(({ estado }) => estado));
          const intermitentes = allStates.filter((estado) => estado === "INTERMITENTE").length;
          const fallas = allStates.filter((estado) => estado === "FALLA").length;
          const afectadas = intermitentes + fallas;
          assert.deepEqual(monitor.totales, {
            totalActivas: allStates.length, ok: allStates.length - afectadas, intermitentes, fallas, afectadas,
            porcentajeAfectacion: Math.round(100 * afectadas / allStates.length),
          });
        }));

      await t.test("ambas lecturas solicitan RepeatableRead y se ejecutan bajo repeatable read real y secuencial", async (st) => {
        const isolations = [];
        const service = {
          $transaction(work, options) {
            assert.equal(options?.isolationLevel, "RepeatableRead");
            return db.$transaction(async (tx) => {
              const [row] = await tx.$queryRaw`SHOW transaction_isolation`;
              isolations.push(row.transaction_isolation);
              const { db: readOnly, assertTrace } = trackedReads(tx);
              const result = await work(readOnly);
              assertTrace();
              return result;
            }, options);
          },
        };
        await listCamarasConfiguracion(service);
        await getMonitorCamaras(service);
        assert.deepEqual(isolations, ["repeatable read", "repeatable read"]);
        st.diagnostic(`SHOW transaction_isolation (catálogo, monitor): ${isolations.join(", ")}`);
      });
    } catch (error) {
      testError = error;
      throw error;
    } finally {
      const finalErrors = [];
      try {
        await setImmediate(); // Node puede entregar los warnings después de la consulta.
        t.diagnostic(`DeprecationWarning de pg por consultas solapadas: ${pgWarnings.length}`);
        assert.deepEqual(pgWarnings, []);
      } catch (error) {
        finalErrors.push(error);
      } finally {
        process.off("warning", onWarning);
      }
      try {
        const after = await snapshot(db);
        t.diagnostic(`Después (19 tablas): ${JSON.stringify(after)}`);
        assert.deepEqual(after, before, "Los rollbacks deben conservar los 19 conteos");
      } catch (error) {
        finalErrors.push(error);
      }
      if (finalErrors.length) {
        if (testError) finalErrors.unshift(testError);
        throw new AggregateError(finalErrors, "Fallaron comprobaciones de cierre de la suite de cámaras");
      }
    }
  } finally {
    await db.$disconnect();
  }
});
