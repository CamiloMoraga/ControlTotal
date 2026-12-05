import type { Prisma } from "@/generated/prisma/client";
import { eventoWhere } from "@/lib/eventos/queries";
import { compareEstanques } from "@/lib/eventos/validation";
import { DEFAULT_HORA_FIN, DEFAULT_HORA_INICIO, leerReporteResponsables, PISCICULTURAS_REPORTE } from "./constants";
import {
  computeVentanaReporteSantiago, reporteFechaToPrisma, reporteHoraFromPrisma, resolveDefaultFechaCierreSantiago,
} from "./window";

// Solo la sobrecarga interactiva. QA puede adaptar una transacción externa
// para revertir sus fixtures sin cambiar el aislamiento del cliente real.
export type ReporteDatabase = {
  $transaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    options: { isolationLevel: "RepeatableRead" | "ReadCommitted" },
  ): Promise<T>;
};

export const reporteCabeceraSelect = {
  id: true, fechaEmision: true, horaInicio: true, horaFin: true, responsables: true, updatedAt: true,
} satisfies Prisma.ReporteUnificadoSelect;
export type ReporteCabeceraRow = Prisma.ReporteUnificadoGetPayload<{ select: typeof reporteCabeceraSelect }>;

export const reporteDetalleSelect = {
  id: true, reporteId: true, pisciculturaId: true, cabana: true, tarde: true, noche: true, novedades: true,
} satisfies Prisma.ReporteUnificadoPisciculturaSelect;
export type ReporteDetalleRow = Prisma.ReporteUnificadoPisciculturaGetPayload<{ select: typeof reporteDetalleSelect }>;

export function reporteHoras(cabecera: ReporteCabeceraRow | null) {
  return {
    horaInicio: cabecera ? reporteHoraFromPrisma(cabecera.horaInicio) : DEFAULT_HORA_INICIO,
    horaFin: cabecera ? reporteHoraFromPrisma(cabecera.horaFin) : DEFAULT_HORA_FIN,
  };
}

export function serializarReporteCabecera(
  row: ReporteCabeceraRow | null,
  ventana: ReturnType<typeof computeVentanaReporteSantiago>,
) {
  const { fechaEmision, horaInicio, horaFin, fechaInicioStr, periodoInicio, periodoFin } = ventana;
  return {
    id: row?.id ?? null,
    fechaEmision, horaInicio, horaFin,
    ventana: { fechaInicioStr, periodoInicio: periodoInicio.toISOString(), periodoFin: periodoFin.toISOString() },
    responsables: leerReporteResponsables(row?.responsables ?? []),
    updatedAt: row?.updatedAt.toISOString() ?? null,
    existeEnBd: row !== null,
  };
}

export function serializarReporteDetalle(pisciculturaId: string, row?: ReporteDetalleRow) {
  return {
    id: row?.id ?? null, pisciculturaId,
    cabana: row?.cabana ?? null, tarde: row?.tarde ?? null, noche: row?.noche ?? null, novedades: row?.novedades ?? null,
  };
}

const nombre = { id: true, nombre: true } as const;
const codigosReporte = Object.keys(PISCICULTURAS_REPORTE);

function normalizarNombreCentro(nombre: string) {
  return nombre.normalize("NFD").replace(/[\p{M}\s]/gu, "").toLowerCase();
}

const codigosPorNombre = new Map(Object.entries(PISCICULTURAS_REPORTE)
  .map(([codigo, nombre]) => [normalizarNombreCentro(nombre), codigo]));

async function consultarCentrosReporte(tx: Prisma.TransactionClient) {
  const candidatos = await tx.piscicultura.findMany({
    where: { OR: [{ codigo: { in: codigosReporte } }, { codigo: null }] },
    select: { ...nombre, codigo: true, activa: true },
    orderBy: [{ orden: "asc" }, { nombre: "asc" }, { id: "asc" }],
  });
  // El código tiene prioridad. Sin código, no elegir entre homónimos normalizados.
  const codificados = new Set(candidatos.map(({ codigo }) => codigo));
  const respaldos = new Map<string, string | null>();
  for (const { id, codigo, nombre } of candidatos) {
    if (codigo !== null) continue;
    const respaldo = codigosPorNombre.get(normalizarNombreCentro(nombre));
    if (respaldo && !codificados.has(respaldo)) {
      respaldos.set(respaldo, respaldos.has(respaldo) ? null : id);
    }
  }
  const idsRespaldo = new Set(respaldos.values());
  return candidatos.filter(({ id, codigo }) => codigo === null ? idsRespaldo.has(id) : codigosReporte.includes(codigo));
}

const selectActiva = { ...nombre, activa: true } as const;
const selectActivo = { ...nombre, activo: true } as const;

async function consultarPorIds<T>(referencias: (string | null)[], consultar: (ids: string[]) => PromiseLike<T[]>) {
  const ids = [...new Set(referencias.filter((id) => id !== null))];
  // No depender de cómo Prisma divide consultas que exceden el límite de parámetros.
  const limite = 32_000;
  const filas: T[] = [];
  for (let offset = 0; offset < ids.length; offset += limite) {
    const lote = await consultar(ids.slice(offset, offset + limite));
    for (const fila of lote) filas.push(fila);
  }
  return filas;
}

async function consultarCatalogo<T extends { id: string }>(
  ids: (string | null)[], consultar: (ids: string[]) => PromiseLike<T[]>,
) {
  const filas = await consultarPorIds(ids, consultar);
  return new Map(filas.map((fila) => [fila.id, fila]));
}

function relacionOpcional<T>(filas: ReadonlyMap<string, T>, id: string | null) {
  return id === null ? null : filas.get(id) ?? null;
}

async function consultarEventosReporte(
  tx: Prisma.TransactionClient,
  where: Prisma.EventoOperacionalWhereInput,
  centros: Awaited<ReturnType<typeof consultarCentrosReporte>>,
) {
  // Prisma 7.10.1 puede resolver un include en paralelo sobre la misma conexión.
  // Leer solo escalares y esperar cada lote en la transacción del reporte.
  const eventos = await tx.eventoOperacional.findMany({
    where, orderBy: [{ inicio: "desc" }, { id: "desc" }],
  });
  const centrosPorId = new Map(centros.map((centro) => [centro.id, centro]));
  const categorias = await consultarCatalogo(eventos.map(({ categoriaId }) => categoriaId), (ids) =>
    tx.categoriaEvento.findMany({ where: { id: { in: ids } }, select: selectActiva }));
  const condiciones = await consultarCatalogo(eventos.map(({ condicionId }) => condicionId), (ids) =>
    tx.condicionEvento.findMany({ where: { id: { in: ids } }, select: selectActiva }));
  const areas = await consultarCatalogo(eventos.map(({ areaId }) => areaId), (ids) =>
    tx.areaOperacional.findMany({ where: { id: { in: ids } }, select: selectActiva }));
  const motivos = await consultarCatalogo(eventos.map(({ motivoId }) => motivoId), (ids) =>
    tx.motivoEvento.findMany({ where: { id: { in: ids } }, select: selectActivo }));
  const submotivos = await consultarCatalogo(eventos.map(({ submotivoId }) => submotivoId), (ids) =>
    tx.submotivoEvento.findMany({ where: { id: { in: ids } }, select: { ...selectActivo, motivoId: true } }));
  const parametros = await consultarCatalogo(eventos.map(({ parametroId }) => parametroId), (ids) =>
    tx.parametro.findMany({ where: { id: { in: ids } }, select: { ...nombre, unidad: true, activo: true } }));
  const estanques = await consultarPorIds(eventos.map(({ id }) => id), (ids) =>
    tx.eventoEstanque.findMany({ where: { eventoId: { in: ids } }, select: { eventoId: true, estanque: true } }));
  const estanquesPorEvento = new Map<string, { estanque: string }[]>();
  for (const { eventoId, estanque } of estanques) {
    const grupo = estanquesPorEvento.get(eventoId) ?? [];
    if (grupo.length === 0) estanquesPorEvento.set(eventoId, grupo);
    grupo.push({ estanque });
  }
  return eventos.map((evento) => {
    const piscicultura = centrosPorId.get(evento.pisciculturaId);
    if (!piscicultura) throw new Error("El evento no pertenece a una piscicultura del reporte.");
    const submotivo = relacionOpcional(submotivos, evento.submotivoId);
    return {
      ...evento,
      piscicultura,
      categoria: relacionOpcional(categorias, evento.categoriaId),
      condicion: relacionOpcional(condiciones, evento.condicionId),
      area: relacionOpcional(areas, evento.areaId),
      motivo: relacionOpcional(motivos, evento.motivoId),
      submotivo: submotivo && submotivo.motivoId === evento.motivoId ? submotivo : null,
      parametro: relacionOpcional(parametros, evento.parametroId),
      estanques: estanquesPorEvento.get(evento.id) ?? [],
    };
  });
}

type EventoRow = Awaited<ReturnType<typeof consultarEventosReporte>>[number];

function serializarEvento(row: EventoRow, corte: number, now: number) {
  const { inicio, fin, createdAt, updatedAt, estanques, ...rest } = row;
  const finMs = fin?.getTime();
  const tope = finMs !== undefined && finMs < corte ? finMs : Math.min(now, corte);
  return {
    ...rest,
    inicio: inicio.toISOString(),
    fin: fin?.toISOString() ?? null,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    estanques: estanques.map(({ estanque }) => estanque).sort(compareEstanques),
    duracionMinutosAlCorte: Math.max(0, Math.floor((tope - inicio.getTime()) / 60_000)),
  };
}

// Consumir desde una frontera privada del servidor. No pagina ni usa el vínculo de origen.
export async function getReporteDiarioConsolidado(db: ReporteDatabase, fechaEmision?: string) {
  const now = new Date();
  const fecha = fechaEmision ?? resolveDefaultFechaCierreSantiago(now);
  const fechaDb = reporteFechaToPrisma(fecha);
  return db.$transaction(async (tx) => {
    const row = await tx.reporteUnificado.findUnique({
      where: { fechaEmision: fechaDb }, select: reporteCabeceraSelect,
    });
    const ventana = computeVentanaReporteSantiago({ fechaEmision: fecha, ...reporteHoras(row) });
    const centros = await consultarCentrosReporte(tx);
    const centroIds = centros.map(({ id }) => id);
    const pisciculturaId = { in: centroIds };
    const where = eventoWhere({ desde: ventana.periodoInicio, hasta: ventana.periodoFin, page: 1, pageSize: 1 });
    const eventos = centroIds.length ? await consultarEventosReporte(tx, { ...where, pisciculturaId }, centros) : [];
    const detalles = row && centroIds.length ? await tx.reporteUnificadoPiscicultura.findMany({
      where: { reporteId: row.id, pisciculturaId }, select: reporteDetalleSelect,
    }) : [];
    const detallesPorCentro = new Map(detalles.map((detalle) => [detalle.pisciculturaId, detalle]));
    const eventosPorCentro = new Map<string, ReturnType<typeof serializarEvento>[]>();
    for (const evento of eventos) {
      const grupo = eventosPorCentro.get(evento.pisciculturaId) ?? [];
      if (grupo.length === 0) eventosPorCentro.set(evento.pisciculturaId, grupo);
      grupo.push(serializarEvento(evento, ventana.periodoFin.getTime(), now.getTime()));
    }
    return {
      cabecera: serializarReporteCabecera(row, ventana),
      pisciculturas: centros
        .filter(({ activa, id }) => activa || detallesPorCentro.has(id) || eventosPorCentro.has(id))
        .map(({ id, ...centro }) => ({
          ...centro, ...serializarReporteDetalle(id, detallesPorCentro.get(id)),
          eventos: eventosPorCentro.get(id) ?? [],
        })),
    };
  }, { isolationLevel: "RepeatableRead" });
}

export type ReporteDiarioConsolidado = Awaited<ReturnType<typeof getReporteDiarioConsolidado>>;
