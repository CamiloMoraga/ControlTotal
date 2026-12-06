"use server";

import { revalidatePath } from "next/cache";
import type { ZodType } from "zod";
import { requireAuthorizedUser } from "@/lib/auth";
import type { CamarasDatabase } from "@/lib/camaras/queries";
import {
  actualizarNotaCamaraSchema, actualizarNotaCentroCamarasSchema, camaraUnavailable,
  cambiarEstadoCamaraSchema, validarEntradaCamara,
} from "@/lib/camaras/validation";
import type { CamaraActor, CamaraWriteResult } from "@/lib/camaras/writes";

type Ruta = "/camaras" | "/configuracion";
type Writes = typeof import("@/lib/camaras/writes");
type Writer<T> = (db: CamarasDatabase, input: T, actor: CamaraActor) => Promise<CamaraWriteResult>;

async function guardar<T>(
  schema: ZodType<T>, input: unknown, actor: CamaraActor, select: (writes: Writes) => Writer<T>, rutas: readonly Ruta[],
) {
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
  const fallidas: Ruta[] = [];
  for (const ruta of rutas) {
    try {
      await revalidatePath(ruta);
    } catch {
      fallidas.push(ruta);
    }
  }
  return fallidas.length
    ? { ...result, advertencia: { code: "REVALIDATION_FAILED" as const, rutas: fallidas } }
    : result;
}

export async function cambiarEstadoCamaraAction(input: unknown) {
  const actor = await requireAuthorizedUser();
  return guardar(cambiarEstadoCamaraSchema, input, actor, (writes) => writes.cambiarEstadoCamara, ["/camaras", "/configuracion"]);
}

export async function actualizarNotaCamaraAction(input: unknown) {
  const actor = await requireAuthorizedUser();
  return guardar(actualizarNotaCamaraSchema, input, actor, (writes) => writes.actualizarNotaCamara, ["/camaras", "/configuracion"]);
}

export async function actualizarNotaCentroCamarasAction(input: unknown) {
  const actor = await requireAuthorizedUser();
  return guardar(actualizarNotaCentroCamarasSchema, input, actor, (writes) => writes.actualizarNotaCentroCamaras, ["/camaras", "/configuracion"]);
}
