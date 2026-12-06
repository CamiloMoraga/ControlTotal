import { Prisma } from "@/generated/prisma/client";
import { BITACORA_CAMPOS, esCodigoBitacora } from "./constants";
import { fechaCivilToPrisma } from "./dates";
import {
  bitacoraSelect, serializarBitacoraCentro, type BitacoraCentro, type BitacoraDatabase, type BitacoraRow,
} from "./queries";
import { bitacoraFailure, bitacoraUnavailable, validarSaveBitacoraInput, type BitacoraFailure, type SaveBitacoraInput } from "./validation";

export type BitacoraWriteResult =
  | { ok: true; changed: boolean; updatedAt: string | null; registro: BitacoraCentro }
  | BitacoraFailure;

class AltaConcurrente extends Error {}

function conflicto() {
  return bitacoraFailure("CONFLICT", "La bitácora cambió. Recárgala antes de volver a guardar.", "expectedUpdatedAt");
}

function snapshot(row: BitacoraRow, fecha: string): Prisma.InputJsonObject {
  const { id, pisciculturaId, cabana, tarde, noche, contenido, updatedAt } = row;
  return { id, pisciculturaId, fecha, cabana, tarde, noche, contenido, updatedAt: updatedAt.toISOString() };
}

async function crearFila(
  tx: Prisma.TransactionClient, data: Prisma.BitacoraDiariaUncheckedCreateInput,
): Promise<BitacoraRow> {
  try {
    return await tx.bitacoraDiaria.create({ data, select: bitacoraSelect });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new AltaConcurrente();
    throw error;
  }
}

export async function upsertBitacoraCentro(
  db: BitacoraDatabase, input: unknown, actorEmail: string,
): Promise<BitacoraWriteResult> {
  const parsed = validarSaveBitacoraInput(input);
  if (!parsed.ok) return parsed;
  const { pisciculturaId, fecha, expectedUpdatedAt, patch } = parsed.data;
  try {
    const fechaDb = fechaCivilToPrisma(fecha);
    return await db.$transaction<BitacoraWriteResult>(async (tx) => {
      const [centro] = await tx.$queryRaw<{ id: string; codigo: string | null; nombre: string; activa: boolean }[]>`
        SELECT id, codigo, nombre, activa FROM piscicultura WHERE id = ${pisciculturaId}::uuid FOR SHARE`;
      if (!centro) return bitacoraFailure("NOT_FOUND", "La piscicultura no existe.", "pisciculturaId");
      if (!esCodigoBitacora(centro.codigo)) {
        return bitacoraFailure("FORBIDDEN_SCOPE", "La piscicultura no pertenece a la bitácora.", "pisciculturaId");
      }
      if (!centro.activa) {
        return bitacoraFailure("INACTIVE_CENTER", "No se puede editar la bitácora de una piscicultura inactiva.", "pisciculturaId");
      }
      const centroPermitido = { ...centro, codigo: centro.codigo };
      const [actual] = await tx.$queryRaw<BitacoraRow[]>`
        SELECT id, piscicultura_id AS "pisciculturaId", cabana, tarde, noche, contenido, updated_at AS "updatedAt"
        FROM bitacora_diaria WHERE piscicultura_id = ${pisciculturaId}::uuid AND fecha = ${fecha}::date FOR UPDATE`;
      const revision = actual?.updatedAt.toISOString() ?? null;
      if (revision !== expectedUpdatedAt) return conflicto();

      const cambios: SaveBitacoraInput["patch"] = {};
      for (const campo of BITACORA_CAMPOS) {
        const valor = patch[campo];
        if (valor !== undefined && valor !== (actual?.[campo] ?? null)) cambios[campo] = valor;
      }
      if (!Object.keys(cambios).length) {
        return { ok: true, changed: false, updatedAt: revision, registro: serializarBitacoraCentro(centroPermitido, actual) };
      }

      const updatedAt = actual ? new Date(Math.max(Date.now(), actual.updatedAt.getTime() + 1)) : new Date();
      const row = actual
        ? await tx.bitacoraDiaria.update({ where: { id: actual.id }, data: { ...cambios, updatedAt }, select: bitacoraSelect })
        : await crearFila(tx, { ...cambios, pisciculturaId, fecha: fechaDb, updatedAt });
      // Dejar que cualquier fallo de auditoría salga del callback: ambos cambios deben revertirse.
      await tx.auditoria.create({
        data: {
          actorEmail, modulo: "bitacora", entidad: "bitacora_diaria", entidadId: row.id,
          accion: actual ? "UPDATE" : "CREATE", antes: actual ? snapshot(actual, fecha) : Prisma.DbNull,
          despues: snapshot(row, fecha),
        },
        select: { id: true },
      });
      const registro = serializarBitacoraCentro(centroPermitido, row);
      return { ok: true, changed: true, updatedAt: registro.updatedAt, registro };
    }, { isolationLevel: "ReadCommitted" });
  } catch (error) {
    // La restricción UNIQUE resuelve las altas simultáneas de una fila aún no bloqueable.
    if (error instanceof AltaConcurrente ||
        (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034")) return conflicto();
    return bitacoraUnavailable();
  }
}
