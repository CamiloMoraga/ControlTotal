import type { Prisma } from "@/generated/prisma/client";
import { BITACORA_PISCICULTURA_CODIGOS, esCodigoBitacora, type BitacoraCampo, type BitacoraPisciculturaCodigo } from "./constants";
import { fechaCivilToPrisma, getHoySantiago } from "./dates";

// Sobrecarga interactiva: QA puede adaptar savepoints sin configurar un cliente global aquí.
export type BitacoraDatabase = {
  $transaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    options: { isolationLevel: "RepeatableRead" | "ReadCommitted" },
  ): Promise<T>;
};

export const bitacoraSelect = {
  id: true, pisciculturaId: true, cabana: true, tarde: true, noche: true, contenido: true, updatedAt: true,
} satisfies Prisma.BitacoraDiariaSelect;
export type BitacoraRow = Prisma.BitacoraDiariaGetPayload<{ select: typeof bitacoraSelect }>;

type Centro = { id: string; codigo: BitacoraPisciculturaCodigo; nombre: string; activa: boolean };
export type BitacoraCentro = Omit<Centro, "id"> & Record<BitacoraCampo, string | null> & {
  pisciculturaId: string;
  id: string | null;
  updatedAt: string | null;
  existeEnBd: boolean;
};

export function serializarBitacoraCentro(centro: Centro, row?: BitacoraRow): BitacoraCentro {
  const { id: pisciculturaId, ...datosCentro } = centro;
  return {
    ...datosCentro, pisciculturaId, id: row?.id ?? null,
    cabana: row?.cabana ?? null, tarde: row?.tarde ?? null, noche: row?.noche ?? null, contenido: row?.contenido ?? null,
    updatedAt: row?.updatedAt.toISOString() ?? null, existeEnBd: row !== undefined,
  };
}

// Consumir desde una frontera privada del servidor.
export async function getBitacoraDia(db: BitacoraDatabase, fecha?: string) {
  const hoySantiago = getHoySantiago();
  const dia = fecha ?? hoySantiago;
  const fechaDb = fechaCivilToPrisma(dia);
  return db.$transaction(async (tx) => {
    const centros = await tx.piscicultura.findMany({
      where: { codigo: { in: [...BITACORA_PISCICULTURA_CODIGOS] } },
      select: { id: true, codigo: true, nombre: true, activa: true },
      orderBy: [{ orden: "asc" }, { nombre: "asc" }],
    });
    const filas = centros.length ? await tx.bitacoraDiaria.findMany({
      where: { fecha: fechaDb, pisciculturaId: { in: centros.map(({ id }) => id) } },
      select: bitacoraSelect,
    }) : [];
    const porCentro = new Map(filas.map((fila) => [fila.pisciculturaId, fila]));
    const visibles: BitacoraCentro[] = [];
    for (const centro of centros) {
      const fila = porCentro.get(centro.id);
      if (esCodigoBitacora(centro.codigo) && (centro.activa || fila)) {
        visibles.push(serializarBitacoraCentro({ ...centro, codigo: centro.codigo }, fila));
      }
    }
    return { fecha: dia, hoySantiago, esHoy: dia === hoySantiago, centros: visibles };
  }, { isolationLevel: "RepeatableRead" });
}

export type BitacoraDia = Awaited<ReturnType<typeof getBitacoraDia>>;
