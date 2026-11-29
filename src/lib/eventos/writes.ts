import { Prisma } from "@/generated/prisma/client";
import type { prisma } from "@/lib/prisma";
import {
  compareEstanques, estanqueKey, EVENTO_REFERENCIAS, normalizeEstanque,
  type EventoFieldErrors, type EventoInput, type EventoReferencia,
} from "./validation";

export type EventoDatabase = Pick<typeof prisma, "$transaction">;
type Tx = Prisma.TransactionClient;
export type EventoWriteErrorCode = "NOT_FOUND" | "INVALID_REFERENCE" | "INVALID_VALUE" | "INVALID_INTERVAL"
  | "INVALID_STATE" | "CONFLICT" | "UNAVAILABLE";
type WriteFailure = { ok: false; code: EventoWriteErrorCode; message: string; field?: keyof EventoFieldErrors };
type WriteSuccess = { ok: true; changed: boolean; id: string; message: string; updatedAt: Date };
type DeleteSuccess = { ok: true; changed: true; id: string; message: string };
export type EventoWriteResult = WriteSuccess | WriteFailure;
export type EventoDeleteResult = DeleteSuccess | WriteFailure;

const snapshotSelect = {
  id: true, pisciculturaId: true, inicio: true, fin: true, tipo: true, ocurrencias: true,
  personal: true, observacion: true, valor: true, parametroId: true, categoriaId: true, condicionId: true,
  areaId: true, motivoId: true, submotivoId: true, updatedAt: true, estanques: { select: { estanque: true } },
} satisfies Prisma.EventoOperacionalSelect;
type EventoRow = Prisma.EventoOperacionalGetPayload<{ select: typeof snapshotSelect }>;
type EventoFields = Omit<EventoRow, "id" | "updatedAt" | "estanques">;
type ReferenceRow = { activo: boolean; motivoId?: string };

function failure(code: EventoWriteErrorCode, message: string, field?: keyof EventoFieldErrors): WriteFailure {
  return { ok: false, code, message, ...(field ? { field } : {}) };
}

async function transact<Success>(
  db: EventoDatabase, callback: (tx: Tx) => Promise<Success | WriteFailure>, operation: "save" | "delete" = "save",
): Promise<Success | WriteFailure> {
  try {
    return await db.$transaction(callback, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  } catch (error) {
    // Un fallo de SQL o auditoría sale de la transacción para revertir la operación completa.
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (operation === "save" && error.code === "P2003") {
        return failure("INVALID_REFERENCE", "La referencia seleccionada ya no es válida.");
      }
      if (error.code === "P2034") return failure("CONFLICT", "Hubo un cambio concurrente. Recarga e inténtalo nuevamente.");
    }
    return failure("UNAVAILABLE", operation === "delete"
      ? "No se pudo eliminar el evento. Inténtalo nuevamente."
      : "No se pudo guardar el evento. Inténtalo nuevamente.");
  }
}

async function lockEvento(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM evento_operacional WHERE id = ${id}::uuid FOR UPDATE`;
  return rows.length ? tx.eventoOperacional.findUnique({ where: { id }, select: snapshotSelect }) : null;
}

function revisionConflict(before: EventoRow, expectedUpdatedAt: Date) {
  return before.updatedAt.getTime() !== expectedUpdatedAt.getTime()
    ? failure("CONFLICT", "El evento cambió desde que lo abriste. Recarga para revisar la versión actual.") : null;
}

// Calcular bajo el lock: el reloj puede repetirse o retroceder.
function nextRevision(updatedAt: Date) {
  return new Date(Math.max(Date.now(), updatedAt.getTime() + 1));
}

// Los identificadores SQL son constantes del módulo; sólo se enlaza el UUID.
// FOR SHARE bloquea también los cambios de actividad que no modifican la clave.
const referenceQueries = {
  pisciculturaId: Prisma.sql`SELECT activa AS activo FROM piscicultura`,
  parametroId: Prisma.sql`SELECT activo FROM parametro`,
  categoriaId: Prisma.sql`SELECT activa AS activo FROM categoria_evento`,
  condicionId: Prisma.sql`SELECT activa AS activo FROM condicion_evento`,
  areaId: Prisma.sql`SELECT activa AS activo FROM area_operacional`,
  motivoId: Prisma.sql`SELECT activo FROM motivo_evento`,
  submotivoId: Prisma.sql`SELECT activo, motivo_id AS "motivoId" FROM submotivo_evento`,
} satisfies Record<EventoReferencia, Prisma.Sql>;

async function validateReferences(tx: Tx, data: EventoInput, before: EventoRow | null) {
  if (data.valor !== null && !data.parametroId) {
    return failure("INVALID_VALUE", "Selecciona un parámetro para indicar un valor.", "valor");
  }
  if (data.submotivoId && !data.motivoId) {
    return failure("INVALID_REFERENCE", "Selecciona un motivo para indicar un submotivo.", "submotivoId");
  }

  const pairChanged = !!data.submotivoId && (data.motivoId !== before?.motivoId || data.submotivoId !== before?.submotivoId);
  for (const field of EVENTO_REFERENCIAS) {
    const id = data[field];
    const changed = id !== before?.[field];
    const checkPair = pairChanged && (field === "motivoId" || field === "submotivoId");
    if (!id || (!changed && !checkPair)) continue;
    const [row] = await tx.$queryRaw<ReferenceRow[]>(Prisma.sql`${referenceQueries[field]} WHERE id = ${id}::uuid FOR SHARE`);
    if (!row) return failure("INVALID_REFERENCE", "La referencia seleccionada no existe.", field);
    if (changed && !row.activo) return failure("INVALID_REFERENCE", "La referencia seleccionada está inactiva.", field);
    if (field === "submotivoId" && row.motivoId !== data.motivoId) {
      return failure("INVALID_REFERENCE", "El submotivo no pertenece al motivo seleccionado.", field);
    }
  }
  return null;
}

function eventFields(row: EventoFields): EventoFields {
  return {
    pisciculturaId: row.pisciculturaId, inicio: row.inicio, fin: row.fin,
    tipo: row.tipo, ocurrencias: row.ocurrencias, personal: row.personal, observacion: row.observacion,
    valor: row.valor, parametroId: row.parametroId, categoriaId: row.categoriaId, condicionId: row.condicionId,
    areaId: row.areaId, motivoId: row.motivoId, submotivoId: row.submotivoId,
  };
}

function snapshot(row: EventoRow) {
  return {
    ...eventFields(row), inicio: row.inicio.toISOString(), fin: row.fin?.toISOString() ?? null,
    estanques: row.estanques.map(({ estanque }) => estanque).sort(compareEstanques),
  };
}

type Snapshot = ReturnType<typeof snapshot>;
type AuditChange =
  | { accion: "CREATE"; despues: Snapshot }
  | { accion: "UPDATE" | "CLOSE" | "REOPEN"; antes: Snapshot; despues: Snapshot }
  | { accion: "DELETE"; antes: Snapshot };

async function audit(tx: Tx, actorEmail: string, entidadId: string, change: AuditChange) {
  await tx.auditoria.create({ data: {
    actorEmail, modulo: "eventos", entidad: "evento_operacional", entidadId, ...change,
  } });
}

function validateInterval(inicio: Date, fin: Date | null) {
  return fin !== null && !(fin > inicio)
    ? failure("INVALID_INTERVAL", "El fin debe ser posterior al inicio.", "fin") : null;
}

function compareEventData(before: EventoRow, data: EventoFields) {
  return before.inicio.getTime() === data.inicio.getTime() && before.fin?.getTime() === data.fin?.getTime()
    && before.tipo === data.tipo && before.ocurrencias === data.ocurrencias && before.personal === data.personal
    && before.observacion === data.observacion && before.valor === data.valor
    && EVENTO_REFERENCIAS.every((field) => before[field] === data[field]);
}

function estanqueChanges(before: EventoRow, labels: string[]) {
  const existing = before.estanques.map(({ estanque }) => estanque);
  const currentKeys = new Set(existing.map(estanqueKey));
  const desiredKeys = new Set<string>();
  const add: string[] = [];
  for (const label of labels) {
    const key = estanqueKey(label);
    if (!currentKeys.has(key) && !desiredKeys.has(key)) add.push(normalizeEstanque(label));
    desiredKeys.add(key);
  }
  // Las filas históricas que siguen seleccionadas conservan su texto exacto.
  return { remove: existing.filter((label) => !desiredKeys.has(estanqueKey(label))), add };
}

export function createEvento(db: EventoDatabase, actorEmail: string, input: EventoInput): Promise<EventoWriteResult> {
  return transact<WriteSuccess>(db, async (tx) => {
    const invalid = validateInterval(input.inicio, input.fin) ?? await validateReferences(tx, input, null);
    if (invalid) return invalid;
    const { estanques } = input;
    const row = await tx.eventoOperacional.create({
      data: {
        ...eventFields(input),
        ...(estanques.length ? { estanques: { create: estanques.map((estanque) => ({ estanque })) } } : {}),
      },
      select: snapshotSelect,
    });
    await audit(tx, actorEmail, row.id, { accion: "CREATE", despues: snapshot(row) });
    return { ok: true, changed: true, id: row.id, message: "Evento creado.", updatedAt: row.updatedAt };
  });
}

export function updateEvento(
  db: EventoDatabase, actorEmail: string, id: string, input: EventoInput, expectedUpdatedAt: Date,
): Promise<EventoWriteResult> {
  return transact<WriteSuccess>(db, async (tx) => {
    const before = await lockEvento(tx, id);
    if (!before) return failure("NOT_FOUND", "El evento ya no existe.");
    const conflict = revisionConflict(before, expectedUpdatedAt);
    if (conflict) return conflict;
    const invalid = validateInterval(input.inicio, input.fin) ?? await validateReferences(tx, input, before);
    if (invalid) return invalid;
    const fields = eventFields(input);
    const { remove, add } = estanqueChanges(before, input.estanques);
    const scalarChanged = !compareEventData(before, fields);
    if (!scalarChanged && !remove.length && !add.length) {
      return { ok: true, changed: false, id, message: "Sin cambios para guardar.", updatedAt: before.updatedAt };
    }
    const after = await tx.eventoOperacional.update({
      where: { id },
      data: {
        updatedAt: nextRevision(before.updatedAt),
        ...(scalarChanged ? fields : {}),
        ...(remove.length || add.length ? { estanques: {
          ...(remove.length ? { deleteMany: { estanque: { in: remove } } } : {}),
          ...(add.length ? { create: add.map((estanque) => ({ estanque })) } : {}),
        } } : {}),
      },
      select: snapshotSelect,
    });
    await audit(tx, actorEmail, after.id, { accion: "UPDATE", antes: snapshot(before), despues: snapshot(after) });
    return { ok: true, changed: true, id, message: "Evento actualizado.", updatedAt: after.updatedAt };
  });
}

function changeFin(
  db: EventoDatabase, actorEmail: string, id: string, fin: Date | null, expectedUpdatedAt: Date,
): Promise<EventoWriteResult> {
  return transact<WriteSuccess>(db, async (tx) => {
    const before = await lockEvento(tx, id);
    if (!before) return failure("NOT_FOUND", "El evento ya no existe.");
    const conflict = revisionConflict(before, expectedUpdatedAt);
    if (conflict) return conflict;
    if (fin && before.fin) return failure("INVALID_STATE", "El evento ya está cerrado.");
    if (!fin && !before.fin) return failure("INVALID_STATE", "El evento ya está abierto.");
    const invalid = validateInterval(before.inicio, fin);
    if (invalid) return invalid;
    const after = await tx.eventoOperacional.update({
      where: { id }, data: { fin, updatedAt: nextRevision(before.updatedAt) }, select: snapshotSelect,
    });
    await audit(tx, actorEmail, after.id, {
      accion: fin ? "CLOSE" : "REOPEN", antes: snapshot(before), despues: snapshot(after),
    });
    return { ok: true, changed: true, id, message: fin ? "Evento cerrado." : "Evento reabierto.", updatedAt: after.updatedAt };
  });
}

export function closeEvento(
  db: EventoDatabase, actorEmail: string, id: string, fin: Date, expectedUpdatedAt: Date,
): Promise<EventoWriteResult> {
  return changeFin(db, actorEmail, id, fin, expectedUpdatedAt);
}

export function reopenEvento(
  db: EventoDatabase, actorEmail: string, id: string, expectedUpdatedAt: Date,
): Promise<EventoWriteResult> {
  return changeFin(db, actorEmail, id, null, expectedUpdatedAt);
}

export function deleteEvento(
  db: EventoDatabase, actorEmail: string, id: string, expectedUpdatedAt: Date,
): Promise<EventoDeleteResult> {
  return transact<DeleteSuccess>(db, async (tx) => {
    const before = await lockEvento(tx, id);
    if (!before) return failure("NOT_FOUND", "El evento ya no existe.");
    const conflict = revisionConflict(before, expectedUpdatedAt);
    if (conflict) return conflict;

    const antes = snapshot(before);
    // La FK elimina únicamente los estanques del evento en la misma transacción.
    await tx.eventoOperacional.delete({ where: { id }, select: { id: true } });
    await audit(tx, actorEmail, before.id, { accion: "DELETE", antes });
    return { ok: true, changed: true, id: before.id, message: "Evento eliminado." };
  }, "delete");
}
