"use server";

import { revalidatePath } from "next/cache";
import { requireAuthorizedUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseEventoId, validateCierreEvento, validateEvento, type EventoFieldErrors } from "@/lib/eventos/validation";
import { closeEvento, createEvento, reopenEvento, updateEvento, type EventoWriteResult } from "@/lib/eventos/writes";

export type EventoActionState = { ok: boolean | null; message: string; errors: EventoFieldErrors; id?: string };

function respond(result: EventoWriteResult): EventoActionState {
  if (!result.ok) {
    return { ok: false, message: result.message, errors: result.field ? { [result.field]: result.message } : {} };
  }
  if (result.changed) {
    revalidatePath("/eventos");
    // Cada cambio confirmado agrega una fila visible en Auditoría.
    revalidatePath("/auditoria");
  }
  return { ok: true, id: result.id, message: result.message, errors: {} };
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
  if (!parsed.data) return invalid(parsed.errors);
  return respond(await updateEvento(prisma, user.email, eventoId, parsed.data));
}

export async function closeEventoAction(id: unknown, _state: EventoActionState, form: FormData): Promise<EventoActionState> {
  const user = await requireAuthorizedUser();
  const eventoId = parseEventoId(id);
  if (!eventoId) return invalid({ id: "Identificador de evento inválido." });
  const parsed = validateCierreEvento(form);
  if (!parsed.data) return invalid(parsed.errors);
  return respond(await closeEvento(prisma, user.email, eventoId, parsed.data.fin));
}

export async function reopenEventoAction(id: unknown): Promise<EventoActionState> {
  const user = await requireAuthorizedUser();
  const eventoId = parseEventoId(id);
  if (!eventoId) return invalid({ id: "Identificador de evento inválido." });
  return respond(await reopenEvento(prisma, user.email, eventoId));
}
