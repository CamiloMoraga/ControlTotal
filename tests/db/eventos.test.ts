import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import type { Prisma } from "../../src/generated/prisma/client";
import {
  queryCatalogosActivosEvento, queryEventoDetalle, queryEventos, queryPisciculturasFiltroEvento,
} from "../../src/lib/eventos/queries";
import { EVENTO_LIMITS, validateEvento, type EventoInput } from "../../src/lib/eventos/validation";
import {
  closeEvento, createEvento, deleteEvento, reopenEvento, updateEvento, type EventoDatabase,
} from "../../src/lib/eventos/writes";
import { snapshot, testClient, withRollback } from "./helpers";

const actor = "operadora@example.test";
const start = new Date("2026-10-10T02:00:00.000Z");
const end = new Date("2026-10-10T05:00:00.000Z");

// Las transacciones del servicio se aíslan con savepoints reales dentro de una
// transacción de test que nunca se confirma. No se simula la escritura de los datos.
type ServiceFault = {
  onAudit: () => Promise<never>;
  onRollback: (error: unknown) => void;
};

function serviceDatabase(tx: Prisma.TransactionClient, fault?: ServiceFault, deletableId?: string): EventoDatabase {
  // El borrado de estos escenarios solo puede llegar a PostgreSQL con el ID del fixture creado en la tx.
  const eventoOperacional = deletableId ? {
    findUnique: tx.eventoOperacional.findUnique.bind(tx.eventoOperacional),
    delete: (args: Prisma.EventoOperacionalDeleteArgs) => {
      assert.deepEqual(args.where, { id: deletableId }, "El DELETE solo puede apuntar al fixture de esta transacción");
      return tx.eventoOperacional.delete(args);
    },
  } : tx.eventoOperacional;
  const scoped = fault || deletableId ? {
    $queryRaw: tx.$queryRaw.bind(tx),
    eventoOperacional,
    auditoria: fault ? { create: fault.onAudit } : tx.auditoria,
  } as Prisma.TransactionClient : tx;
  const transact = async <T>(run: (client: Prisma.TransactionClient) => Promise<T>) => {
    await tx.$executeRaw`SAVEPOINT evento_service`;
    try {
      return await run(scoped);
    } catch (error) {
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT evento_service`;
      fault?.onRollback(error);
      throw error;
    } finally {
      await tx.$executeRaw`RELEASE SAVEPOINT evento_service`;
    }
  };
  return { $transaction: transact as EventoDatabase["$transaction"] };
}

function input(pisciculturaId: string, changes: Partial<EventoInput> = {}): EventoInput {
  return {
    pisciculturaId, inicio: start, fin: null, tipo: "Alarma", ocurrencias: 1,
    personal: null, observacion: null, valor: null, parametroId: null,
    categoriaId: null, condicionId: null, areaId: null, motivoId: null, submotivoId: null,
    estanques: [], ...changes,
  };
}

async function references(tx: Prisma.TransactionClient) {
  const marker = randomUUID();
  const piscicultura = await tx.piscicultura.create({ data: { nombre: `Centro ${marker}` } });
  const parametro = await tx.parametro.create({
    data: { codigo: `DB_TEST_${marker.replaceAll("-", "").toUpperCase()}`, nombre: `Oxígeno ${marker}`, unidad: "mg/L" },
  });
  const categoria = await tx.categoriaEvento.create({ data: { nombre: `Categoría ${marker}` } });
  const condicion = await tx.condicionEvento.create({ data: { nombre: `Condición ${marker}` } });
  const area = await tx.areaOperacional.create({ data: { nombre: `Área ${marker}` } });
  const motivo = await tx.motivoEvento.create({ data: { nombre: `Motivo ${marker}` } });
  const submotivo = await tx.submotivoEvento.create({ data: { motivoId: motivo.id, nombre: `Submotivo ${marker}` } });
  return {
    names: { piscicultura, parametro, categoria, condicion, area, motivo, submotivo },
    ids: {
      pisciculturaId: piscicultura.id, parametroId: parametro.id, categoriaId: categoria.id,
      condicionId: condicion.id, areaId: area.id, motivoId: motivo.id, submotivoId: submotivo.id,
    },
  };
}

async function audits(tx: Prisma.TransactionClient, entidadId: string) {
  return tx.auditoria.findMany({ where: { entidadId }, orderBy: { id: "asc" } });
}

async function routineCounts(tx: Prisma.TransactionClient) {
  return [await tx.jornadaParametros.count(), await tx.muestraParametro.count(), await tx.medicionParametro.count()];
}

function expectedSnapshot(data: EventoInput) {
  return { ...data, inicio: data.inicio.toISOString(), fin: data.fin?.toISOString() ?? null };
}

async function fixtureState(tx: Prisma.TransactionClient, id: string) {
  return {
    row: await tx.eventoOperacional.findUnique({ where: { id } }),
    estanques: await tx.eventoEstanque.findMany({ where: { eventoId: id }, orderBy: { estanque: "asc" } }),
    audit: await audits(tx, id),
  };
}

test("Eventos operacionales en PostgreSQL: servicios, consultas e integridad de fixtures", async (t) => {
  const db = testClient();
  // pg emite esta deprecación una sola vez por proceso: escuchar antes de la primera consulta.
  const pgWarnings: string[] = [];
  const onWarning = (warning: Error) => {
    if (warning.name === "DeprecationWarning" &&
        warning.message.startsWith("Calling client.query() when the client is already executing a query")) {
      pgWarnings.push(warning.message);
    }
  };
  process.on("warning", onWarning);
  try {
    const before = await snapshot(db);
    assert.equal(Object.keys(before).length, 20);
    t.diagnostic(`Eventos antes: ${JSON.stringify(before)}`);

    await t.test("alta, edición, no-op, cierre y reapertura: auditoría y ninguna medición rutinaria", () =>
      withRollback(db, async (tx) => {
        const service = serviceDatabase(tx);
        const { ids } = await references(tx);
        const original = input(ids.pisciculturaId, {
          ...ids, tipo: "Falla", ocurrencias: 2, personal: "Operadora",
          observacion: "Pérdida de señal\nRevisar sensor", valor: "Lectura no disponible",
          estanques: ["A 1", "B 2"],
        });
        const baseline = await routineCounts(tx);
        const created = await createEvento(service, actor, original);
        assert.ok(created.ok && created.changed, JSON.stringify(created));
        const id = created.id;
        const initial = await queryEventoDetalle(tx, id);
        assert.ok(initial);
        assert.equal(initial.fin, null);
        assert.equal(initial.observacion, original.observacion);
        assert.equal(initial.valor, original.valor);
        assert.deepEqual(initial.estanques, ["A 1", "B 2"]);
        const initialRow = await tx.eventoOperacional.findUniqueOrThrow({ where: { id } });
        assert.equal(initialRow.reporteOrigenId, null);
        assert.equal(initial.updatedAt.toISOString(), initialRow.updatedAt.toISOString());
        assert.deepEqual(created.updatedAt, initial.updatedAt);
        const [creation] = await audits(tx, id);
        assert.equal(creation.antes, null);
        assert.deepEqual(creation.despues, expectedSnapshot(original));

        const edited = { ...original, tipo: "Incidencia" as const, ocurrencias: 3, estanques: ["A 1", "C 3"] };
        const updated = await updateEvento(service, actor, id, edited, initial.updatedAt);
        assert.ok(updated.ok && updated.changed, JSON.stringify(updated));
        assert.deepEqual((await queryEventoDetalle(tx, id))?.estanques, ["A 1", "C 3"]);
        const stable = await tx.eventoOperacional.findUniqueOrThrow({ where: { id } });
        assert.ok(stable.updatedAt > initial.updatedAt);
        assert.deepEqual(updated.updatedAt, stable.updatedAt);
        const same = await updateEvento(service, actor, id, { ...edited, estanques: ["c   3", "a 1"] }, stable.updatedAt);
        assert.ok(same.ok && !same.changed, JSON.stringify(same));
        assert.deepEqual(same.updatedAt, stable.updatedAt);
        assert.deepEqual(await tx.eventoOperacional.findUniqueOrThrow({ where: { id } }), stable);
        assert.equal((await audits(tx, id)).length, 2);

        for (const [attempt, code] of [
          [() => reopenEvento(service, actor, id, stable.updatedAt), "INVALID_STATE"],
          [() => closeEvento(service, actor, id, start, stable.updatedAt), "INVALID_INTERVAL"],
          [() => closeEvento(service, actor, id, new Date(start.getTime() - 1), stable.updatedAt), "INVALID_INTERVAL"],
        ] as const) {
          const result = await attempt();
          assert.ok(!result.ok && result.code === code, JSON.stringify(result));
        }
        const closed = await closeEvento(service, actor, id, end, stable.updatedAt);
        assert.ok(closed.ok && closed.changed, JSON.stringify(closed));
        const closedDetail = await queryEventoDetalle(tx, id);
        assert.deepEqual(closedDetail?.fin, end);
        assert.deepEqual(closedDetail?.updatedAt, closed.updatedAt);
        assert.ok(closed.updatedAt > stable.updatedAt);
        const duplicateClose = await closeEvento(service, actor, id, new Date(end.getTime() + 1), closed.updatedAt);
        assert.ok(!duplicateClose.ok && duplicateClose.code === "INVALID_STATE");
        const reopened = await reopenEvento(service, actor, id, closed.updatedAt);
        assert.ok(reopened.ok && reopened.changed, JSON.stringify(reopened));
        const reopenedDetail = await queryEventoDetalle(tx, id);
        assert.equal(reopenedDetail?.fin, null);
        assert.deepEqual(reopenedDetail?.updatedAt, reopened.updatedAt);
        assert.ok(reopened.updatedAt > closed.updatedAt);
        const missing = await updateEvento(service, actor, randomUUID(), edited, reopened.updatedAt);
        assert.ok(!missing.ok && missing.code === "NOT_FOUND");

        const saved = await audits(tx, id);
        assert.deepEqual(saved.map((row) => row.accion).sort(), ["CLOSE", "CREATE", "REOPEN", "UPDATE"]);
        for (const row of saved) {
          assert.equal(row.actorEmail, actor);
          assert.equal(row.modulo, "eventos");
          assert.equal(row.entidad, "evento_operacional");
          assert.equal(row.entidadId, id);
        }
        const byAction = new Map(saved.map((row) => [row.accion, row]));
        const closedSnapshot = expectedSnapshot({ ...edited, fin: end });
        assert.deepEqual(byAction.get("UPDATE")?.antes, expectedSnapshot(original));
        assert.deepEqual(byAction.get("UPDATE")?.despues, expectedSnapshot(edited));
        assert.deepEqual(byAction.get("CLOSE")?.antes, expectedSnapshot(edited));
        assert.deepEqual(byAction.get("CLOSE")?.despues, closedSnapshot);
        assert.deepEqual(byAction.get("REOPEN")?.antes, closedSnapshot);
        assert.deepEqual(byAction.get("REOPEN")?.despues, expectedSnapshot(edited));
        assert.deepEqual(await routineCounts(tx), baseline,
          "No se crean jornadas, muestras ni mediciones dentro de la transacción del evento");
      }));

    await t.test("revisiones obsoletas rechazan edición, cierre y reapertura aun si el evento vuelve al mismo estado", () =>
      withRollback(db, async (tx) => {
        const service = serviceDatabase(tx);
        const site = await tx.piscicultura.create({ data: { nombre: `Revisiones ${randomUUID()}` } });
        const original = input(site.id, { observacion: "Original", estanques: ["A"] });
        const created = await createEvento(service, actor, original);
        assert.ok(created.ok && created.changed, JSON.stringify(created));
        const id = created.id;
        const readState = async () => ({
          row: await tx.eventoOperacional.findUniqueOrThrow({ where: { id } }),
          estanques: (await queryEventoDetalle(tx, id))?.estanques,
          audit: await audits(tx, id),
        });
        async function expectConflict(label: string, attempt: () => ReturnType<typeof updateEvento>) {
          const before = await readState();
          const result = await attempt();
          assert.ok(!result.ok && result.code === "CONFLICT", `${label}: ${JSON.stringify(result)}`);
          assert.deepEqual(await readState(), before, label);
        }

        const edited = { ...original, observacion: "Edición reciente", estanques: ["B"] };
        const updated = await updateEvento(service, actor, id, edited, created.updatedAt);
        assert.ok(updated.ok && updated.changed, JSON.stringify(updated));
        await expectConflict("edición no sobrescribe datos recientes", () =>
          updateEvento(service, actor, id, original, created.updatedAt));
        await expectConflict("edición obsoleta incluso si sería no-op", () =>
          updateEvento(service, actor, id, edited, created.updatedAt));
        await expectConflict("cierre obsoleto aunque sigue abierto", () =>
          closeEvento(service, actor, id, end, created.updatedAt));

        const closed = await closeEvento(service, actor, id, end, updated.updatedAt);
        assert.ok(closed.ok && closed.changed, JSON.stringify(closed));
        await expectConflict("reapertura obsoleta aunque ya está cerrado", () =>
          reopenEvento(service, actor, id, updated.updatedAt));
        await expectConflict("cierre obsoleto precede a INVALID_STATE", () =>
          closeEvento(service, actor, id, end, updated.updatedAt));

        const reopened = await reopenEvento(service, actor, id, closed.updatedAt);
        assert.ok(reopened.ok && reopened.changed, JSON.stringify(reopened));
        const afterReopen = await queryEventoDetalle(tx, id);
        assert.equal(afterReopen?.fin, null);
        await expectConflict("cierre abierto → cerrado → abierto no revive la revisión", () =>
          closeEvento(service, actor, id, end, updated.updatedAt));
        await expectConflict("reapertura obsoleta precede a INVALID_STATE", () =>
          reopenEvento(service, actor, id, closed.updatedAt));

        const closedAgain = await closeEvento(service, actor, id, end, reopened.updatedAt);
        assert.ok(closedAgain.ok && closedAgain.changed, JSON.stringify(closedAgain));
        const afterSecondClose = await queryEventoDetalle(tx, id);
        assert.deepEqual(afterSecondClose?.fin, end);
        await expectConflict("reapertura cerrado → abierto → cerrado no revive la revisión", () =>
          reopenEvento(service, actor, id, closed.updatedAt));
        assert.deepEqual((await audits(tx, id)).map(({ accion }) => accion).sort(),
          ["CLOSE", "CLOSE", "CREATE", "REOPEN", "UPDATE"]);
      }));

    await t.test("cambiar solo estanques incrementa la revisión si el reloj quedó atrás; no-op la conserva", () =>
      withRollback(db, async (tx) => {
        const service = serviceDatabase(tx);
        const site = await tx.piscicultura.create({ data: { nombre: `Reloj ${randomUUID()}` } });
        const original = input(site.id, { estanques: ["A"] });
        const created = await createEvento(service, actor, original);
        assert.ok(created.ok && created.changed, JSON.stringify(created));
        const id = created.id;
        const future = new Date("2090-01-01T00:00:00.007Z");
        assert.ok(future.getTime() > Date.now(), "El escenario requiere una revisión posterior al reloj");
        const before = await tx.eventoOperacional.update({ where: { id }, data: { updatedAt: future } });
        const afterInput = { ...original, estanques: ["B"] };
        const result = await updateEvento(service, actor, id, afterInput, before.updatedAt);
        assert.ok(result.ok && result.changed, JSON.stringify(result));
        const next = new Date(future.getTime() + 1);
        assert.deepEqual(result.updatedAt, next);
        assert.deepEqual(await tx.eventoOperacional.findUniqueOrThrow({ where: { id } }), { ...before, updatedAt: next });
        const after = await queryEventoDetalle(tx, id);
        assert.deepEqual(after?.updatedAt, next);
        assert.deepEqual(after?.estanques, ["B"]);
        const audit = await audits(tx, id);
        const update = audit.find(({ accion }) => accion === "UPDATE");
        assert.equal(audit.length, 2);
        assert.deepEqual(update?.antes, expectedSnapshot(original));
        assert.deepEqual(update?.despues, expectedSnapshot(afterInput));

        const same = await updateEvento(service, actor, id, { ...afterInput, estanques: [" b "] }, next);
        assert.ok(same.ok && !same.changed, JSON.stringify(same));
        assert.deepEqual(same.updatedAt, next);
        assert.deepEqual(await queryEventoDetalle(tx, id), after);
        assert.deepEqual(await audits(tx, id), audit);
      }));

    await t.test("catálogos activos, referencias nuevas e histórico con referencias inactivas conservadas", () =>
      withRollback(db, async (tx) => {
        const service = serviceDatabase(tx);
        const old = await references(tx);
        const next = await references(tx);
        const activeChildOfOld = await tx.submotivoEvento.create({
          data: { nombre: "Otro submotivo activo", motivoId: old.ids.motivoId },
        });
        const inactiveChild = await tx.submotivoEvento.create({
          data: { nombre: "Submotivo inactivo", motivoId: next.ids.motivoId, activo: false },
        });
        const otherMotivo = await tx.motivoEvento.create({ data: { nombre: `Otro motivo ${randomUUID()}` } });
        const historical = input(old.ids.pisciculturaId, { ...old.ids, valor: "Fuera de rango" });
        const current = input(next.ids.pisciculturaId, next.ids);
        const created = await createEvento(service, actor, historical);
        assert.ok(created.ok, JSON.stringify(created));
        const fresh = await createEvento(service, actor, current);
        assert.ok(fresh.ok, JSON.stringify(fresh));

        await tx.piscicultura.update({ where: { id: old.ids.pisciculturaId }, data: { activa: false } });
        await tx.parametro.update({ where: { id: old.ids.parametroId }, data: { activo: false } });
        await tx.categoriaEvento.update({ where: { id: old.ids.categoriaId }, data: { activa: false } });
        await tx.condicionEvento.update({ where: { id: old.ids.condicionId }, data: { activa: false } });
        await tx.areaOperacional.update({ where: { id: old.ids.areaId }, data: { activa: false } });
        await tx.motivoEvento.update({ where: { id: old.ids.motivoId }, data: { activo: false } });
        await tx.submotivoEvento.update({ where: { id: old.ids.submotivoId }, data: { activo: false } });

        const catalogs = await queryCatalogosActivosEvento(tx);
        for (const [catalog, field] of [
          ["pisciculturas", "pisciculturaId"], ["parametros", "parametroId"], ["categorias", "categoriaId"],
          ["condiciones", "condicionId"], ["areas", "areaId"], ["motivos", "motivoId"], ["submotivos", "submotivoId"],
        ] as const) {
          assert.ok(catalogs[catalog].some(({ id }) => id === next.ids[field]), catalog);
          assert.ok(!catalogs[catalog].some(({ id }) => id === old.ids[field]), catalog);
        }
        assert.ok(catalogs.submotivos.every(({ id }) => id !== activeChildOfOld.id && id !== inactiveChild.id));
        assert.equal(catalogs.submotivos.find(({ id }) => id === next.ids.submotivoId)?.motivoId, next.ids.motivoId);
        const editorCatalogs = await queryCatalogosActivosEvento(tx, old.ids.motivoId);
        assert.ok(editorCatalogs.submotivos.some(({ id }) => id === activeChildOfOld.id));
        assert.ok(editorCatalogs.submotivos.every(({ id }) => id !== old.ids.submotivoId && id !== inactiveChild.id));
        assert.ok(editorCatalogs.motivos.every(({ id }) => id !== old.ids.motivoId));
        const filterSites = await queryPisciculturasFiltroEvento(tx);
        assert.equal(filterSites.find(({ id }) => id === old.ids.pisciculturaId)?.activo, false);
        assert.equal(filterSites.find(({ id }) => id === next.ids.pisciculturaId)?.activo, true);

        const detail = await queryEventoDetalle(tx, created.id);
        assert.ok(detail);
        const list = await queryEventos(tx, { page: 1, pageSize: 25, pisciculturaId: old.ids.pisciculturaId });
        assert.deepEqual(list.rows.map(({ id }) => id), [created.id]);
        assert.equal(list.total, 1);
        for (const field of Object.keys(old.names) as (keyof typeof old.names)[]) {
          assert.equal(detail[field]?.nombre, old.names[field].nombre, field);
          assert.equal(detail[field]?.activo, false, field);
          assert.equal(list.rows[0][field]?.nombre, old.names[field].nombre, field);
        }
        assert.equal(detail.parametro?.unidad, "mg/L");

        for (const [field, changes] of [
          ["pisciculturaId", { pisciculturaId: old.ids.pisciculturaId }],
          ["parametroId", { parametroId: old.ids.parametroId }],
          ["categoriaId", { categoriaId: old.ids.categoriaId }],
          ["condicionId", { condicionId: old.ids.condicionId }],
          ["areaId", { areaId: old.ids.areaId }],
          ["motivoId", { motivoId: old.ids.motivoId, submotivoId: activeChildOfOld.id }],
          ["submotivoId", { submotivoId: inactiveChild.id }],
          ["submotivoId", { motivoId: otherMotivo.id }],
          ["parametroId", { parametroId: randomUUID() }],
        ] as const) {
          const badInput = { ...current, ...changes };
          for (const result of [
            await createEvento(service, actor, badInput),
            await updateEvento(service, actor, fresh.id, badInput, fresh.updatedAt),
          ]) assert.ok(!result.ok && result.code === "INVALID_REFERENCE" && result.field === field, JSON.stringify(result));
        }
        const badValue = await createEvento(service, actor, { ...current, parametroId: null, valor: "Alto" });
        assert.ok(!badValue.ok && badValue.code === "INVALID_VALUE" && badValue.field === "valor");
        assert.equal((await audits(tx, fresh.id)).length, 1);

        const preserved = await updateEvento(service, actor, created.id, { ...historical, personal: "Histórico" }, detail.updatedAt);
        assert.ok(preserved.ok && preserved.changed, JSON.stringify(preserved));
        const changedChild = await updateEvento(service, actor, created.id, {
          ...historical, personal: "Histórico", submotivoId: activeChildOfOld.id,
        }, preserved.updatedAt);
        assert.ok(changedChild.ok && changedChild.changed, JSON.stringify(changedChild));
        const reloaded = await queryEventoDetalle(tx, created.id);
        assert.equal(reloaded?.motivo?.id, old.ids.motivoId, "El motivo inactivo conservado no se revalida");
        assert.equal(reloaded?.submotivo?.id, activeChildOfOld.id);
      }));

    await t.test("una etiqueta histórica no canónica conserva su grafía cuando el formulario no cambia su identidad", () =>
      withRollback(db, async (tx) => {
        const site = await tx.piscicultura.create({ data: { nombre: `Estanques ${randomUUID()}` } });
        const service = serviceDatabase(tx);
        const canonical = input(site.id, { estanques: ["Estanque 01"] });
        const created = await createEvento(service, actor, canonical);
        assert.ok(created.ok, JSON.stringify(created));
        const id = created.id;
        const historicalLabel = " Estanque   01 ";
        await tx.eventoEstanque.update({
          where: { eventoId_estanque: { eventoId: id, estanque: "Estanque 01" } },
          data: { estanque: historicalLabel },
        });
        const beforeAudit = await audits(tx, id);
        assert.equal(beforeAudit.length, 1);

        const form = new FormData();
        form.set("pisciculturaId", site.id);
        form.set("tipo", canonical.tipo);
        form.set("inicio", start.toISOString());
        form.set("estanques", "Estanque 01");
        const parsed = validateEvento(form);
        assert.ok(parsed.data, JSON.stringify(parsed.errors));
        const edited = await updateEvento(service, actor, id, parsed.data, created.updatedAt);
        assert.ok(edited.ok && !edited.changed, JSON.stringify(edited));
        assert.deepEqual(edited.updatedAt, created.updatedAt);
        assert.deepEqual(await tx.eventoEstanque.findMany({ where: { eventoId: id }, select: { estanque: true } }),
          [{ estanque: historicalLabel }]);
        assert.deepEqual(await audits(tx, id), beforeAudit);
      }));

    await t.test("intersección semiabierta con estado, cruce de medianoche, piscicultura y paginación", () =>
      withRollback(db, async (tx) => {
        const site = await tx.piscicultura.create({ data: { nombre: `Ventanas ${randomUUID()}` } });
        const other = await tx.piscicultura.create({ data: { nombre: `Ventanas ${randomUUID()}` } });
        const row = (inicio: Date, fin: Date | null, pisciculturaId = site.id) =>
          tx.eventoOperacional.create({ data: { inicio, fin, pisciculturaId } });
        // La primera ventana cruza medianoche de Santiago (03:00Z).
        const previous = new Date("2026-10-10T01:00:00Z");
        const next = new Date("2026-10-10T06:00:00Z");
        const crossing = await row(previous, next);
        const opened = await row(start, null);
        const tied = await row(start, null);
        const startsAtEnd = await row(end, null);
        const endsAtStart = await row(previous, start);
        await row(start, null, other.id);
        const openIds = [opened.id, tied.id].sort().reverse();
        const defaults = { page: 1, pageSize: 25, pisciculturaId: site.id };
        const first = { ...defaults, desde: start, hasta: end };
        async function expectList(filters: Parameters<typeof queryEventos>[1], ids: string[], ordered = true) {
          const result = await queryEventos(tx, filters);
          const actual = result.rows.map(({ id }) => id);
          assert.deepEqual(ordered ? actual : actual.sort(), ordered ? ids : ids.toSorted());
          assert.equal(result.total, ids.length, JSON.stringify(filters));
        }

        await expectList(first, [...openIds, crossing.id]);
        await expectList({ ...first, estado: "todos" }, [...openIds, crossing.id]);
        await expectList({ ...first, estado: "abierto" }, openIds);
        await expectList({ ...first, estado: "finalizado" }, [crossing.id]);
        await expectList({ ...defaults, desde: end, hasta: next, estado: "finalizado" }, [crossing.id]);
        await expectList({ ...defaults, desde: end, hasta: next, estado: "abierto" },
          [startsAtEnd.id, ...openIds]);
        await expectList({ ...defaults, desde: next, estado: "finalizado" }, []);
        await expectList({ ...defaults, hasta: end, estado: "finalizado" }, [crossing.id, endsAtStart.id], false);
        assert.equal(await tx.eventoOperacional.count({ where: { id: crossing.id } }), 1);
        assert.equal((await queryEventoDetalle(tx, crossing.id))?.tipo, null, "Los históricos sin tipo son legibles");
        assert.equal(await queryEventoDetalle(tx, randomUUID()), null);

        const p1 = await queryEventos(tx, { ...first, page: 1, pageSize: 1 });
        const p2 = await queryEventos(tx, { ...first, page: 2, pageSize: 1 });
        const p3 = await queryEventos(tx, { ...first, page: 3, pageSize: 1 });
        const p4 = await queryEventos(tx, { ...first, page: 4, pageSize: 1 });
        const max = await queryEventos(tx, { ...first, page: EVENTO_LIMITS.page, pageSize: EVENTO_LIMITS.pageSize });
        assert.deepEqual([...p1.rows, ...p2.rows, ...p3.rows].map(({ id }) => id), [...openIds, crossing.id]);
        assert.deepEqual(p4.rows, []);
        assert.deepEqual([p1, p2, p3, p4].map(({ hasNext }) => hasNext), [true, true, false, false]);
        assert.deepEqual([p1, p2, p3, p4].map(({ total }) => total), [3, 3, 3, 3]);
        assert.deepEqual(max, { rows: [], page: EVENTO_LIMITS.page, pageSize: EVENTO_LIMITS.pageSize, hasNext: false, total: 3 });
      }));

    await t.test("un fallo de auditoría aborta la mutación del evento y los estanques dentro del savepoint", () =>
      withRollback(db, async (tx) => {
        const site = await tx.piscicultura.create({ data: { nombre: `Rollback ${randomUUID()}` } });
        const original = input(site.id, { observacion: "Antes", estanques: ["A"] });
        const created = await createEvento(serviceDatabase(tx), actor, original);
        assert.ok(created.ok, JSON.stringify(created));
        const id = created.id;
        const beforeDetail = await queryEventoDetalle(tx, id);
        assert.ok(beforeDetail);
        const beforeAudit = await audits(tx, id);
        const interrupted = new Error("Fallo deliberado de auditoría");
        let seen: Awaited<ReturnType<typeof queryEventoDetalle>> | undefined;
        let escaped: unknown;
        const failing = serviceDatabase(tx, {
          onAudit: async () => {
            seen = await queryEventoDetalle(tx, id);
            throw interrupted;
          },
          onRollback: (error) => { escaped = error; },
        });
        const result = await updateEvento(
          failing, actor, id, { ...original, observacion: "Después", estanques: ["B"] }, beforeDetail.updatedAt,
        );
        assert.ok(!result.ok && result.code === "UNAVAILABLE", JSON.stringify(result));
        assert.equal(escaped, interrupted, "El servicio no puede absorber el fallo dentro del callback transaccional");
        assert.equal(seen?.observacion, "Después");
        assert.deepEqual(seen?.estanques, ["B"]);
        assert.ok(seen && seen.updatedAt > beforeDetail.updatedAt);
        assert.deepEqual(await queryEventoDetalle(tx, id), beforeDetail);
        assert.deepEqual(await audits(tx, id), beforeAudit);
      }));

    await t.test("DELETE en fixture propio: cascada, snapshot exacto, SQL NULL, control intacto y NOT_FOUND al repetir", () =>
      withRollback(db, async (tx) => {
        const { ids } = await references(tx);
        const service = serviceDatabase(tx);
        const original = input(ids.pisciculturaId, {
          ...ids, fin: end, tipo: "Falla", ocurrencias: 2, personal: "Operadora",
          observacion: "Señal intermitente", valor: "Sin lectura", estanques: ["Z 9", "B 2", "A 1"],
        });
        const target = await createEvento(service, actor, original);
        const control = await createEvento(service, actor, input(ids.pisciculturaId, {
          observacion: "Control", estanques: ["A 1"],
        }));
        assert.ok(target.ok && target.changed, JSON.stringify(target));
        assert.ok(control.ok && control.changed, JSON.stringify(control));
        assert.notEqual(target.id, control.id);
        const historicalLabel = " Z   9 ";
        await tx.eventoEstanque.update({
          where: { eventoId_estanque: { eventoId: target.id, estanque: "Z 9" } },
          data: { estanque: historicalLabel },
        });
        const before = await fixtureState(tx, target.id);
        const controlBefore = await fixtureState(tx, control.id);
        assert.ok(before.row && controlBefore.row);
        assert.equal(before.estanques.length, 3);
        assert.equal(controlBefore.estanques.length, 1);
        assert.deepEqual(before.audit.map(({ accion }) => accion), ["CREATE"]);

        const deletion = serviceDatabase(tx, undefined, target.id);
        const result = await deleteEvento(deletion, actor, target.id, target.updatedAt);
        assert.deepEqual(result, { ok: true, changed: true, id: target.id, message: "Evento eliminado." });
        const after = await fixtureState(tx, target.id);
        assert.equal(after.row, null);
        assert.deepEqual(after.estanques, []);
        assert.deepEqual(after.audit.filter(({ accion }) => accion !== "DELETE"), before.audit);
        const deletions = after.audit.filter(({ accion }) => accion === "DELETE");
        assert.equal(deletions.length, 1);
        const [entry] = deletions;
        assert.deepEqual(
          { actorEmail: entry.actorEmail, modulo: entry.modulo, entidad: entry.entidad, entidadId: entry.entidadId },
          { actorEmail: actor, modulo: "eventos", entidad: "evento_operacional", entidadId: target.id },
        );
        assert.deepEqual(entry.antes, expectedSnapshot({ ...original, estanques: ["A 1", "B 2", historicalLabel] }));
        assert.deepEqual(await tx.$queryRaw<{ sqlNull: boolean }[]>`
          SELECT despues IS NULL AS "sqlNull" FROM auditoria WHERE id = ${entry.id}::uuid
        `, [{ sqlNull: true }]);

        const repeated = await deleteEvento(deletion, actor, target.id, target.updatedAt);
        assert.ok(!repeated.ok && repeated.code === "NOT_FOUND", JSON.stringify(repeated));
        assert.deepEqual(await fixtureState(tx, target.id), after);
        assert.deepEqual(await fixtureState(tx, control.id), controlBefore);
      }));

    await t.test("DELETE con revisión obsoleta tras editar no cambia ni audita el fixture", () =>
      withRollback(db, async (tx) => {
        const site = await tx.piscicultura.create({ data: { nombre: `Eliminar obsoleto ${randomUUID()}` } });
        const service = serviceDatabase(tx);
        const original = input(site.id, { observacion: "Original", estanques: ["A 1"] });
        const target = await createEvento(service, actor, original);
        assert.ok(target.ok && target.changed, JSON.stringify(target));
        const updated = await updateEvento(service, actor, target.id, {
          ...original, observacion: "Editado", estanques: ["B 2", "C 3"],
        }, target.updatedAt);
        assert.ok(updated.ok && updated.changed, JSON.stringify(updated));
        assert.ok(updated.updatedAt > target.updatedAt);
        const before = await fixtureState(tx, target.id);
        assert.equal(before.row?.observacion, "Editado");
        assert.equal(before.estanques.length, 2);
        assert.deepEqual(before.audit.map(({ accion }) => accion).sort(), ["CREATE", "UPDATE"]);

        const result = await deleteEvento(serviceDatabase(tx, undefined, target.id), actor, target.id, target.updatedAt);
        assert.ok(!result.ok && result.code === "CONFLICT", JSON.stringify(result));
        assert.deepEqual(await fixtureState(tx, target.id), before);
      }));

    await t.test("DELETE con fallo de auditoría restaura padre e hijos tras el rollback al savepoint", () =>
      withRollback(db, async (tx) => {
        const site = await tx.piscicultura.create({ data: { nombre: `Rollback DELETE ${randomUUID()}` } });
        const target = await createEvento(serviceDatabase(tx), actor, input(site.id, {
          observacion: "Debe sobrevivir", estanques: ["A 1", "B 2"],
        }));
        assert.ok(target.ok && target.changed, JSON.stringify(target));
        const before = await fixtureState(tx, target.id);
        assert.ok(before.row);
        assert.equal(before.estanques.length, 2);
        assert.deepEqual(before.audit.map(({ accion }) => accion), ["CREATE"]);
        const interrupted = new Error("Fallo deliberado de auditoría de DELETE");
        let escaped: unknown;
        const failing = serviceDatabase(tx, {
          onAudit: async () => {
            const during = await fixtureState(tx, target.id);
            assert.equal(during.row, null, "El padre ya está eliminado al intentar auditar");
            assert.deepEqual(during.estanques, [], "La cascada ya se aplicó al intentar auditar");
            assert.deepEqual(during.audit, before.audit);
            throw interrupted;
          },
          onRollback: (error) => { escaped = error; },
        }, target.id);
        const result = await deleteEvento(failing, actor, target.id, target.updatedAt);
        assert.ok(!result.ok && result.code === "UNAVAILABLE", JSON.stringify(result));
        assert.equal(escaped, interrupted, "El fallo debe salir del callback transaccional después de verificar la cascada");
        assert.deepEqual(await fixtureState(tx, target.id), before);
      }));

    const after = await snapshot(db);
    t.diagnostic(`Eventos después: ${JSON.stringify(after)}`);
    assert.deepEqual(after, before, "Los escenarios de Eventos no alteran las 20 tablas");
  } finally {
    try {
      await db.$disconnect();
    } finally {
      await setImmediate();
      process.off("warning", onWarning);
    }
  }
  await t.test("listado y detalle sin deprecación pg por consultas solapadas", () => {
    assert.deepEqual(pgWarnings, []);
  });
});
