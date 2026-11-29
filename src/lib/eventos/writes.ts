import { Prisma } from "@/generated/prisma/client";
import type { prisma } from "@/lib/prisma";
import {
  compareEstanques, estanqueKey, EVENTO_REFERENCIAS, normalizeEstanque,
  type EventoFieldErrors, type EventoInput, type EventoReferencia,
} from "./validation";

export type EventoDatabase = Pick<typeof prisma, "$transaction">;
type Tx = Prisma.TransactionClient;
type Action = "CREATE" | "UPDATE" | "CLOSE" | "REOPEN";
type WriteErrorCode = "NOT_FOUND" | "INVALID_REFERENCE" | "INVALID_VALUE" | "INVALID_INTERVAL"
  | "INVALID_STATE" | "CONFLICT" | "UNAVAILABLE";
type WriteFailure = { ok: false; code: WriteErrorCode; message: string; field?: keyof EventoFieldErrors };
export type EventoWriteResult = { ok: true; changed: boolean; id: string; message: string } | WriteFailure;

const snapshotSelect = {
  id: true, pisciculturaId: true, inicio: true, fin: true, tipo: true, ocurrencias: true,
  personal: true, observacion: true, valor: true, parametroId: true, categoriaId: true, condicionId: true,
  areaId: true, motivoId: true, submotivoId: true, estanques: { select: { estanque: true } },
} satisfies Prisma.EventoOperacionalSelect;
type EventoRow = Prisma.EventoOperacionalGetPayload<{ select: typeof snapshotSelect }>;
type EventoFields = Omit<EventoRow, "id" | "estanques">;
type ReferenceRow = { activo: boolean; motivoId?: string };

function failure(code: WriteErrorCode, message: string, field?: keyof EventoFieldErrors): WriteFailure {
  return { ok: false, code, message, ...(field ? { field } : {}) };
}

async function transact(db: EventoDatabase, callback: (tx: Tx) => Promise<EventoWriteResult>): Promise<EventoWriteResult> {
  try {
    return await db.$transaction(callback, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  } catch (error) {
    // Un fallo de SQL o auditoría sale de la transacción para revertir la operación completa.
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2003") return failure("INVALID_REFERENCE", "La referencia seleccionada ya no es válida.");
      if (error.code === "P2034") return failure("CONFLICT", "Hubo un cambio concurrente. Recarga e inténtalo nuevamente.");
    }
    return failure("UNAVAILABLE", "No se pudo guardar el evento. Inténtalo nuevamente.");
  }
}

async function lockEvento(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM evento_operacional WHERE id = ${id}::uuid FOR UPDATE`;
  return rows.length ? tx.eventoOperacional.findUnique({ where: { id }, select: snapshotSelect }) : null;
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

async function audit(tx: Tx, actorEmail: string, accion: Action, before: EventoRow | null, after: EventoRow) {
  await tx.auditoria.create({ data: {
    actorEmail, modulo: "eventos", entidad: "evento_operacional", entidadId: after.id, accion,
    ...(before ? { antes: snapshot(before) } : {}), despues: snapshot(after),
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
  return transact(db, async (tx) => {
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
    await audit(tx, actorEmail, "CREATE", null, row);
    return { ok: true, changed: true, id: row.id, message: "Evento creado." };
  });
}

export function updateEvento(db: EventoDatabase, actorEmail: string, id: string, input: EventoInput): Promise<EventoWriteResult> {
  return transact(db, async (tx) => {
    const before = await lockEvento(tx, id);
    if (!before) return failure("NOT_FOUND", "El evento ya no existe.");
    const invalid = validateInterval(input.inicio, input.fin) ?? await validateReferences(tx, input, before);
    if (invalid) return invalid;
    const fields = eventFields(input);
    const { remove, add } = estanqueChanges(before, input.estanques);
    const scalarChanged = !compareEventData(before, fields);
    if (!scalarChanged && !remove.length && !add.length) {
      return { ok: true, changed: false, id, message: "Sin cambios para guardar." };
    }
    const after = await tx.eventoOperacional.update({
      where: { id },
      data: {
        ...(scalarChanged ? fields : {}),
        ...(remove.length || add.length ? { estanques: {
          ...(remove.length ? { deleteMany: { estanque: { in: remove } } } : {}),
          ...(add.length ? { create: add.map((estanque) => ({ estanque })) } : {}),
        } } : {}),
      },
      select: snapshotSelect,
    });
    await audit(tx, actorEmail, "UPDATE", before, after);
    return { ok: true, changed: true, id, message: "Evento actualizado." };
  });
}

function changeFin(db: EventoDatabase, actorEmail: string, id: string, fin: Date | null): Promise<EventoWriteResult> {
  return transact(db, async (tx) => {
    const before = await lockEvento(tx, id);
    if (!before) return failure("NOT_FOUND", "El evento ya no existe.");
    if (fin && before.fin) return failure("INVALID_STATE", "El evento ya está cerrado.");
    if (!fin && !before.fin) return failure("INVALID_STATE", "El evento ya está abierto.");
    const invalid = validateInterval(before.inicio, fin);
    if (invalid) return invalid;
    const after = await tx.eventoOperacional.update({ where: { id }, data: { fin }, select: snapshotSelect });
    await audit(tx, actorEmail, fin ? "CLOSE" : "REOPEN", before, after);
    return { ok: true, changed: true, id, message: fin ? "Evento cerrado." : "Evento reabierto." };
  });
}

export function closeEvento(db: EventoDatabase, actorEmail: string, id: string, fin: Date): Promise<EventoWriteResult> {
  return changeFin(db, actorEmail, id, fin);
}

export function reopenEvento(db: EventoDatabase, actorEmail: string, id: string): Promise<EventoWriteResult> {
  return changeFin(db, actorEmail, id, null);
}
