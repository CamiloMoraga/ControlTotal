"use server";

import { revalidatePath } from "next/cache";
import { requireAuthorizedUser } from "@/lib/auth";
import { bitacoraUnavailable, validarSaveBitacoraInput, type BitacoraFailure } from "@/lib/bitacora/validation";
import type { BitacoraWriteResult } from "@/lib/bitacora/writes";

export type BitacoraActionResult = BitacoraFailure | (Extract<BitacoraWriteResult, { ok: true }> & {
  advertencia?: { code: "REVALIDATION_FAILED"; rutas: ["/bitacora"]; message: string };
});

export async function guardarBitacoraCentroAction(input: unknown): Promise<BitacoraActionResult> {
  const user = await requireAuthorizedUser();
  const parsed = validarSaveBitacoraInput(input);
  if (!parsed.ok) return parsed;

  let result: BitacoraWriteResult;
  try {
    const [{ prisma }, { upsertBitacoraCentro }] = await Promise.all([
      import("@/lib/prisma"), import("@/lib/bitacora/writes"),
    ]);
    result = await upsertBitacoraCentro(prisma, parsed.data, user.email);
  } catch {
    return bitacoraUnavailable();
  }

  if (!result.ok || !result.changed) return result;
  try {
    await revalidatePath("/bitacora");
    return result;
  } catch {
    return { ...result, advertencia: {
      code: "REVALIDATION_FAILED", rutas: ["/bitacora"], message: "La bitácora se guardó, pero no se pudo refrescar la vista.",
    } };
  }
}
