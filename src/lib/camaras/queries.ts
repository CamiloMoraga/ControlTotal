import type { Prisma } from "@/generated/prisma/client";
import { resumirCamaras, resumirCamarasGlobal } from "./stats";
import { filtrosCamarasSchema, type EstadoCamara, type FiltrosCamarasInput } from "./validation";

// Solo la sobrecarga interactiva, igual que Reportes; permite aislamiento de fixtures en QA.
export type CamarasDatabase = {
  $transaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    options: { isolationLevel: "ReadCommitted" | "RepeatableRead" },
  ): Promise<T>;
};

const orden = [{ orden: "asc" }, { nombre: "asc" }, { id: "asc" }] as const;
const centroSelect = { id: true, nombre: true, orden: true, activa: true, notaCamaras: true } as const;
const camaraSelect = { id: true, pisciculturaId: true, nombre: true, orden: true, activa: true, nota: true } as const;

function agruparCamaras<T extends { pisciculturaId: string }>(camaras: T[]) {
  const grupos = new Map<string, T[]>();
  for (const camara of camaras) {
    const grupo = grupos.get(camara.pisciculturaId);
    if (grupo) grupo.push(camara);
    else grupos.set(camara.pisciculturaId, [camara]);
  }
  return grupos;
}

// Consultas internas: invocar exclusivamente desde una frontera privada autorizada.
export function listCamarasConfiguracion(db: CamarasDatabase, filtros?: FiltrosCamarasInput) {
  const { pisciculturaId, estado } = filtrosCamarasSchema.parse(filtros ?? {});
  const where = { pisciculturaId, activa: estado === "todas" ? undefined : estado === "activas" };
  return db.$transaction(async (tx) => {
    const centros = await tx.piscicultura.findMany({
      where: { id: pisciculturaId }, select: centroSelect, orderBy: [...orden],
    });
    const camaras = await tx.camara.findMany({ where, select: camaraSelect, orderBy: [...orden] });
    const abiertas = await tx.incidenciaCamara.findMany({
      where: { fin: null, camara: where }, select: { camaraId: true },
    });
    const conAbierta = new Set(abiertas.map(({ camaraId }) => camaraId));
    const porCentro = agruparCamaras(camaras);
    return centros.flatMap(({ id, nombre, activa, orden }) => (porCentro.get(id) ?? []).map((camara) => ({
      ...camara,
      piscicultura: { id, nombre, activa, orden },
      tieneIncidenciaAbierta: conAbierta.has(camara.id),
    })));
  }, { isolationLevel: "RepeatableRead" });
}

export function getMonitorCamaras(db: CamarasDatabase) {
  return db.$transaction(async (tx) => {
    const centros = await tx.piscicultura.findMany({
      where: { activa: true }, select: centroSelect, orderBy: [...orden],
    });
    const where = { activa: true, piscicultura: { activa: true } };
    const camaras = await tx.camara.findMany({ where, select: camaraSelect, orderBy: [...orden] });
    const abiertas = await tx.incidenciaCamara.findMany({
      where: { fin: null, camara: where },
      select: { id: true, camaraId: true, tipo: true, inicio: true, observacion: true },
    });
    const porCamara = new Map(abiertas.map(({ camaraId, inicio, ...incidencia }) =>
      [camaraId, { ...incidencia, inicio: inicio.toISOString() }]));
    const porCentro = agruparCamaras(camaras);
    const pisciculturas = centros.map((centro) => {
      const camaras = (porCentro.get(centro.id) ?? []).map((camara) => {
        const incidenciaActiva = porCamara.get(camara.id) ?? null;
        const estado: EstadoCamara = incidenciaActiva?.tipo ?? "OK";
        return { ...camara, estado, incidenciaActiva };
      });
      return { ...centro, camaras, resumen: resumirCamaras(camaras) };
    });
    return { pisciculturas, totales: resumirCamarasGlobal(pisciculturas.map(({ resumen }) => resumen)) };
  }, { isolationLevel: "RepeatableRead" });
}

export type CamaraConfiguracion = Awaited<ReturnType<typeof listCamarasConfiguracion>>[number];
export type MonitorCamaras = Awaited<ReturnType<typeof getMonitorCamaras>>;
