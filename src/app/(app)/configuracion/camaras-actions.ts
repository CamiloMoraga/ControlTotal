"use server";

import { revalidatePath } from "next/cache";
import type { ZodType } from "zod";
import { requireAuthorizedUser } from "@/lib/auth";
import type { CamarasDatabase } from "@/lib/camaras/queries";
import {
  camaraUnavailable, cambiarEstadoActivoCamaraSchema, crearCamaraSchema, editarCamaraSchema, validarEntradaCamara,
} from "@/lib/camaras/validation";
import type { CamaraActor, CamaraWriteResult } from "@/lib/camaras/writes";

type Ruta = "/configuracion" | "/camaras";
type Writes = typeof import("@/lib/camaras/writes");
type Writer<T> = (db: CamarasDatabase, input: T, actor: CamaraActor) => Promise<CamaraWriteResult>;

async function guardar<T>(schema: ZodType<T>, input: unknown, actor: CamaraActor, select: (writes: Writes) => Writer<T>) {
  const parsed = validarEntradaCamara(schema, input);
  if (!parsed.ok) return parsed;
  let result: CamaraWriteResult;
  try {
    const { prisma } = await import("@/lib/prisma");
    result = await select(await import("@/lib/camaras/writes"))(prisma, parsed.data, actor);
  } catch {
    return camaraUnavailable();
  }
  if (!result.ok || !result.changed) return result;
  const rutas: Ruta[] = [];
  for (const ruta of ["/configuracion", "/camaras"] as const) {
    try {
      await revalidatePath(ruta);
    } catch {
      rutas.push(ruta);
    }
  }
  return rutas.length ? { ...result, advertencia: { code: "REVALIDATION_FAILED" as const, rutas } } : result;
}

export async function crearCamaraAction(input: unknown) {
  const actor = await requireAuthorizedUser();
  return guardar(crearCamaraSchema, input, actor, (writes) => writes.createCamara);
}

export async function editarCamaraAction(input: unknown) {
  const actor = await requireAuthorizedUser();
  return guardar(editarCamaraSchema, input, actor, (writes) => writes.updateCamara);
}

export async function cambiarEstadoActivoCamaraAction(input: unknown) {
  const actor = await requireAuthorizedUser();
  return guardar(cambiarEstadoActivoCamaraSchema, input, actor, (writes) => writes.toggleCamaraActiva);
}
