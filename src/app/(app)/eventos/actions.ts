"use server";

import { revalidatePath } from "next/cache";
import { requireAuthorizedUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  parseEventoId, validateCierreEvento, validateEliminacionEvento, validateEvento, validateExpectedUpdatedAt, type EventoFieldErrors,
} from "@/lib/eventos/validation";
import {
  closeEvento, createEvento, deleteEvento, reopenEvento, updateEvento, type EventoWriteErrorCode, type EventoWriteResult,
} from "@/lib/eventos/writes";

export type EventoActionState = {
  ok: boolean | null;
  message: string;
  errors: EventoFieldErrors;
  id?: string;
  code?: EventoWriteErrorCode;
  updatedAt?: string;
};

function respondFailure(result: Extract<EventoWriteResult, { ok: false }>): EventoActionState {
  return {
    ok: false, code: result.code, message: result.message, errors: result.field ? { [result.field]: result.message } : {},
  };
}

function respond(result: EventoWriteResult): EventoActionState {
  if (!result.ok) return respondFailure(result);
  if (result.changed) {
    revalidatePath("/eventos");
    // Cada cambio confirmado agrega una fila visible en Auditoría.
    revalidatePath("/auditoria");
  }
  return { ok: true, id: result.id, updatedAt: result.updatedAt.toISOString(), message: result.message, errors: {} };
}

function invalid(errors: EventoFieldErrors): EventoActionState {
  return { ok: false, message: "Revisa los campos indicados.", errors };
}

export async function createEventoAction(_state: EventoActionState, form: FormData): Promise<EventoActionState> {
  const user = await requireAuthorizedUser();
  const parsed = validateEvento(form);
  if (!parsed.data) return invalid(parsed.errors);
  return respond(await createEvento(prisma, user.email, parsed.data));
}

export async function updateEventoAction(id: unknown, _state: EventoActionState, form: FormData): Promise<EventoActionState> {
  const user = await requireAuthorizedUser();
  const eventoId = parseEventoId(id);
  if (!eventoId) return invalid({ id: "Identificador de evento inválido." });
  const parsed = validateEvento(form);
  const revision = validateExpectedUpdatedAt(form);
  if (!parsed.data || !revision.data) return invalid({ ...parsed.errors, ...revision.errors });
  return respond(await updateEvento(prisma, user.email, eventoId, parsed.data, revision.data.expectedUpdatedAt));
}

export async function closeEventoAction(id: unknown, _state: EventoActionState, form: FormData): Promise<EventoActionState> {
  const user = await requireAuthorizedUser();
  const eventoId = parseEventoId(id);
  if (!eventoId) return invalid({ id: "Identificador de evento inválido." });
  const parsed = validateCierreEvento(form);
  const revision = validateExpectedUpdatedAt(form);
  if (!parsed.data || !revision.data) return invalid({ ...parsed.errors, ...revision.errors });
  return respond(await closeEvento(prisma, user.email, eventoId, parsed.data.fin, revision.data.expectedUpdatedAt));
}

export async function reopenEventoAction(id: unknown, _state: EventoActionState, form: FormData): Promise<EventoActionState> {
  const user = await requireAuthorizedUser();
  const eventoId = parseEventoId(id);
  if (!eventoId) return invalid({ id: "Identificador de evento inválido." });
  const revision = validateExpectedUpdatedAt(form);
  if (!revision.data) return invalid(revision.errors);
  return respond(await reopenEvento(prisma, user.email, eventoId, revision.data.expectedUpdatedAt));
}

export async function deleteEventoAction(id: unknown, _state: EventoActionState, form: FormData): Promise<EventoActionState> {
  const user = await requireAuthorizedUser();
  const parsed = validateEliminacionEvento(id, form);
  if (!parsed.data) return invalid(parsed.errors);
  const result = await deleteEvento(prisma, user.email, parsed.data.id, parsed.data.expectedUpdatedAt);
  if (!result.ok) return respondFailure(result);
  revalidatePath("/eventos");
  return { ok: true, id: result.id, message: result.message, errors: {} };
}
