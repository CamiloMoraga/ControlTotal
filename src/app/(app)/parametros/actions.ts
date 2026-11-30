"use server";

import { revalidatePath } from "next/cache";
import { requireAuthorizedUser } from "@/lib/auth";
import { failure, validateJornadaMeta, validateMuestra } from "@/lib/parametros-rutina/validation";
import { saveMuestraParametros, upsertJornadaMetaAndConfig, type ParametrosWriteResult } from "@/lib/parametros-rutina/writes";

async function prismaParaAccion() {
  try {
    return (await import("@/lib/prisma")).prisma;
  } catch {
    return null;
  }
}

const rutas = ["/parametros", "/parametros/ficha-crianza"] as const;
export type ParametrosActionResult = Extract<ParametrosWriteResult, { ok: false }> | (
  Extract<ParametrosWriteResult, { ok: true }> & {
    advertencia?: { code: "REVALIDATION_FAILED"; rutas: (typeof rutas[number])[]; message: string };
  }
);

async function responder(result: ParametrosWriteResult): Promise<ParametrosActionResult> {
  if (!result.ok) return result;
  const fallidas: (typeof rutas[number])[] = [];
  for (const ruta of rutas) {
    try {
      await revalidatePath(ruta);
    } catch {
      fallidas.push(ruta);
    }
  }
  return fallidas.length ? { ...result, advertencia: {
    code: "REVALIDATION_FAILED", rutas: fallidas, message: "La jornada se guardó, pero no se pudieron refrescar todas las vistas.",
  } } : result;
}

export async function upsertJornadaMetaAndConfigAction(input: unknown): Promise<ParametrosActionResult> {
  await requireAuthorizedUser();
  const parsed = validateJornadaMeta(input);
  if (!parsed.ok) return parsed;
  const prisma = await prismaParaAccion();
  if (!prisma) return failure("UNAVAILABLE", "No se pudo guardar la jornada. Inténtalo nuevamente.");
  return responder(await upsertJornadaMetaAndConfig(prisma, parsed.data));
}

export async function saveMuestraParametrosAction(input: unknown): Promise<ParametrosActionResult> {
  await requireAuthorizedUser();
  const parsed = validateMuestra(input);
  if (!parsed.ok) return parsed;
  const prisma = await prismaParaAccion();
  if (!prisma) return failure("UNAVAILABLE", "No se pudo guardar la jornada. Inténtalo nuevamente.");
  return responder(await saveMuestraParametros(prisma, parsed.data));
}
