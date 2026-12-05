"use server";

import { revalidatePath } from "next/cache";
import { requireAuthorizedUser } from "@/lib/auth";
import { reporteUnavailable, validarReporteCabecera, validarReporteDetalle, type ReporteFailure } from "@/lib/reportes/validation";
import type { ReporteCabeceraWriteResult, ReporteDetalleWriteResult } from "@/lib/reportes/writes";

type RevalidationWarning = {
  advertencia?: { code: "REVALIDATION_FAILED"; rutas: ["/reportes"]; message: string };
};
export type ReporteActionResult<T> = ReporteFailure | (Extract<T, { ok: true }> & RevalidationWarning);

async function revalidar<T extends { ok: true; changed: boolean }>(
  result: T | ReporteFailure,
): Promise<ReporteFailure | (T & RevalidationWarning)> {
  if (!result.ok || !result.changed) return result;
  try {
    await revalidatePath("/reportes");
    return result;
  } catch {
    // La escritura ya se confirmó; una invalidación fallida no es motivo para reenviarla.
    return { ...result, advertencia: {
      code: "REVALIDATION_FAILED", rutas: ["/reportes"], message: "El reporte se guardó, pero no se pudo refrescar la vista.",
    } };
  }
}

export async function guardarReporteCabeceraAction(input: unknown): Promise<ReporteActionResult<ReporteCabeceraWriteResult>> {
  const actor = await requireAuthorizedUser();
  const parsed = validarReporteCabecera(input);
  if (!parsed.ok) return parsed;
  try {
    const [{ prisma }, { upsertReporteCabecera }] = await Promise.all([
      import("@/lib/prisma"), import("@/lib/reportes/writes"),
    ]);
    return await revalidar(await upsertReporteCabecera(prisma, parsed.data, actor));
  } catch {
    return reporteUnavailable();
  }
}

export async function guardarReportePisciculturaAction(input: unknown): Promise<ReporteActionResult<ReporteDetalleWriteResult>> {
  const actor = await requireAuthorizedUser();
  const parsed = validarReporteDetalle(input);
  if (!parsed.ok) return parsed;
  try {
    const [{ prisma }, { upsertReportePiscicultura }] = await Promise.all([
      import("@/lib/prisma"), import("@/lib/reportes/writes"),
    ]);
    return await revalidar(await upsertReportePiscicultura(prisma, parsed.data, actor));
  } catch {
    return reporteUnavailable();
  }
}
