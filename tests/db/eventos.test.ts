import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Prisma } from "../../src/generated/prisma/client";
import { queryCatalogosActivosEvento, queryEventoDetalle, queryEventos } from "../../src/lib/eventos/queries";
import { validateEvento, type EventoInput } from "../../src/lib/eventos/validation";
import {
  closeEvento, createEvento, reopenEvento, updateEvento, type EventoDatabase,
} from "../../src/lib/eventos/writes";
import { snapshot, testClient, withRollback } from "./helpers";

const actor = "operadora@example.test";
const start = new Date("2026-10-10T02:00:00.000Z");
const end = new Date("2026-10-10T05:00:00.000Z");

// Las transacciones del servicio se aíslan con savepoints reales dentro de una
// transacción de test que nunca se confirma. No se simula la escritura de los datos.
function serviceDatabase(tx: Prisma.TransactionClient, fault?: {
  onAudit: () => Promise<never>;
  onRollback: (error: unknown) => void;
}): EventoDatabase {
  const scoped = fault ? {
    $queryRaw: tx.$queryRaw.bind(tx),
    eventoOperacional: tx.eventoOperacional,
    auditoria: { create: fault.onAudit },
  } as Prisma.TransactionClient : tx;
  const transact = async <T>(run: (client: Prisma.TransactionClient) => Promise<T>) => {
    await tx.$executeRaw`SAVEPOINT evento_service`;
    try {
      return await run(scoped);
    } catch (error) {
      fault?.onRollback(error);
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT evento_service`;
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

test("Eventos operacionales en PostgreSQL: servicios, consultas e integridad de fixtures", async (t) => {
  const db = testClient();
  try {
    const before = await snapshot(db);
    assert.equal(Object.keys(before).length, 19);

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
        assert.equal(initial?.fin, null);
        assert.equal(initial?.observacion, original.observacion);
        assert.equal(initial?.valor, original.valor);
        assert.deepEqual(initial?.estanques, ["A 1", "B 2"]);
        assert.equal((await tx.eventoOperacional.findUniqueOrThrow({ where: { id } })).reporteOrigenId, null);
        const [creation] = await audits(tx, id);
        assert.equal(creation.antes, null);
        assert.deepEqual(creation.despues, expectedSnapshot(original));

        const edited = { ...original, tipo: "Incidencia" as const, ocurrencias: 3, estanques: ["A 1", "C 3"] };
        const updated = await updateEvento(service, actor, id, edited);
        assert.ok(updated.ok && updated.changed, JSON.stringify(updated));
        assert.deepEqual((await queryEventoDetalle(tx, id))?.estanques, ["A 1", "C 3"]);
        const stable = await tx.eventoOperacional.findUniqueOrThrow({ where: { id } });
        const same = await updateEvento(service, actor, id, { ...edited, estanques: ["c   3", "a 1"] });
        assert.ok(same.ok && !same.changed, JSON.stringify(same));
        assert.deepEqual(await tx.eventoOperacional.findUniqueOrThrow({ where: { id } }), stable);
        assert.equal((await audits(tx, id)).length, 2);

        for (const [attempt, code] of [
          [() => reopenEvento(service, actor, id), "INVALID_STATE"],
          [() => closeEvento(service, actor, id, start), "INVALID_INTERVAL"],
          [() => closeEvento(service, actor, id, new Date(start.getTime() - 1)), "INVALID_INTERVAL"],
        ] as const) {
          const result = await attempt();
          assert.ok(!result.ok && result.code === code, JSON.stringify(result));
        }
        const closed = await closeEvento(service, actor, id, end);
        assert.ok(closed.ok && closed.changed, JSON.stringify(closed));
        assert.deepEqual((await queryEventoDetalle(tx, id))?.fin, end);
        const duplicateClose = await closeEvento(service, actor, id, new Date(end.getTime() + 1));
        assert.ok(!duplicateClose.ok && duplicateClose.code === "INVALID_STATE");
        const reopened = await reopenEvento(service, actor, id);
        assert.ok(reopened.ok && reopened.changed, JSON.stringify(reopened));
        assert.equal((await queryEventoDetalle(tx, id))?.fin, null);
        const missing = await updateEvento(service, actor, randomUUID(), edited);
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

        const detail = await queryEventoDetalle(tx, created.id);
        const list = await queryEventos(tx, { page: 1, pageSize: 25, pisciculturaId: old.ids.pisciculturaId });
        assert.deepEqual(list.rows.map(({ id }) => id), [created.id]);
        for (const field of Object.keys(old.names) as (keyof typeof old.names)[]) {
          assert.equal(detail?.[field]?.nombre, old.names[field].nombre, field);
          assert.equal(list.rows[0][field]?.nombre, old.names[field].nombre, field);
        }
        assert.equal(detail?.parametro?.unidad, "mg/L");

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
            await updateEvento(service, actor, fresh.id, badInput),
          ]) assert.ok(!result.ok && result.code === "INVALID_REFERENCE" && result.field === field, JSON.stringify(result));
        }
        const badValue = await createEvento(service, actor, { ...current, parametroId: null, valor: "Alto" });
        assert.ok(!badValue.ok && badValue.code === "INVALID_VALUE" && badValue.field === "valor");
        assert.equal((await audits(tx, fresh.id)).length, 1);

        const preserved = await updateEvento(service, actor, created.id, { ...historical, personal: "Histórico" });
        assert.ok(preserved.ok && preserved.changed, JSON.stringify(preserved));
        const changedChild = await updateEvento(service, actor, created.id, {
          ...historical, personal: "Histórico", submotivoId: activeChildOfOld.id,
        });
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
        const edited = await updateEvento(service, actor, id, parsed.data);
        assert.ok(edited.ok && !edited.changed, JSON.stringify(edited));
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
        const list = async (filters: Parameters<typeof queryEventos>[1]) =>
          (await queryEventos(tx, filters)).rows.map(({ id }) => id);

        assert.deepEqual(await list(first), [...openIds, crossing.id]);
        assert.deepEqual(await list({ ...first, estado: "todos" }), [...openIds, crossing.id]);
        assert.deepEqual(await list({ ...first, estado: "abierto" }), openIds);
        assert.deepEqual(await list({ ...first, estado: "finalizado" }), [crossing.id]);
        assert.deepEqual(await list({ ...defaults, desde: end, hasta: next, estado: "finalizado" }), [crossing.id]);
        assert.deepEqual(await list({ ...defaults, desde: end, hasta: next, estado: "abierto" }),
          [startsAtEnd.id, ...openIds]);
        assert.deepEqual(await list({ ...defaults, desde: next, estado: "finalizado" }), []);
        assert.deepEqual(new Set(await list({ ...defaults, hasta: end, estado: "finalizado" })),
          new Set([crossing.id, endsAtStart.id]));
        assert.equal(await tx.eventoOperacional.count({ where: { id: crossing.id } }), 1);
        assert.equal((await queryEventoDetalle(tx, crossing.id))?.tipo, null, "Los históricos sin tipo son legibles");
        assert.equal(await queryEventoDetalle(tx, randomUUID()), null);

        const p1 = await queryEventos(tx, { ...first, page: 1, pageSize: 1 });
        const p2 = await queryEventos(tx, { ...first, page: 2, pageSize: 1 });
        const p3 = await queryEventos(tx, { ...first, page: 3, pageSize: 1 });
        assert.deepEqual([...p1.rows, ...p2.rows, ...p3.rows].map(({ id }) => id), [...openIds, crossing.id]);
        assert.deepEqual([p1.hasNext, p2.hasNext, p3.hasNext], [true, true, false]);
      }));

    await t.test("un fallo de auditoría aborta la mutación del evento y los estanques dentro del savepoint", () =>
      withRollback(db, async (tx) => {
        const site = await tx.piscicultura.create({ data: { nombre: `Rollback ${randomUUID()}` } });
        const original = input(site.id, { observacion: "Antes", estanques: ["A"] });
        const created = await createEvento(serviceDatabase(tx), actor, original);
        assert.ok(created.ok, JSON.stringify(created));
        const id = created.id;
        const beforeDetail = await queryEventoDetalle(tx, id);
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
        const result = await updateEvento(failing, actor, id, { ...original, observacion: "Después", estanques: ["B"] });
        assert.ok(!result.ok && result.code === "UNAVAILABLE", JSON.stringify(result));
        assert.equal(escaped, interrupted, "El servicio no puede absorber el fallo dentro del callback transaccional");
        assert.equal(seen?.observacion, "Después");
        assert.deepEqual(seen?.estanques, ["B"]);
        assert.deepEqual(await queryEventoDetalle(tx, id), beforeDetail);
        assert.deepEqual(await audits(tx, id), beforeAudit);
      }));

    assert.deepEqual(await snapshot(db), before, "Los escenarios de Eventos no alteran las 19 tablas");
  } finally {
    await db.$disconnect();
  }
});
