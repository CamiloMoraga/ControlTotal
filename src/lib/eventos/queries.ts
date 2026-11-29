import type { Prisma } from "@/generated/prisma/client";
import { compareEstanques, EVENTO_LIMITS, type EventoFilters } from "./validation";

type EventoReader = Pick<Prisma.TransactionClient, "eventoOperacional">;
type CatalogReader = Pick<Prisma.TransactionClient,
  "piscicultura" | "parametro" | "categoriaEvento" | "condicionEvento" | "areaOperacional" | "motivoEvento" | "submotivoEvento">;

const nombre = { select: { id: true, nombre: true } } as const;
const relacionActiva = { select: { ...nombre.select, activa: true } } as const;
const relacionActivo = { select: { ...nombre.select, activo: true } } as const;
const eventoListSelect = {
  id: true, inicio: true, fin: true, tipo: true, ocurrencias: true, personal: true, observacion: true, valor: true,
  piscicultura: nombre, categoria: nombre, condicion: nombre, area: nombre, motivo: nombre, submotivo: nombre,
  parametro: { select: { ...nombre.select, unidad: true } },
  estanques: { select: { estanque: true } },
} satisfies Prisma.EventoOperacionalSelect;

const eventoDetalleSelect = {
  ...eventoListSelect, updatedAt: true,
  piscicultura: relacionActiva,
  categoria: relacionActiva,
  condicion: relacionActiva,
  area: relacionActiva,
  motivo: relacionActivo,
  submotivo: { select: { ...relacionActivo.select, motivoId: true } },
  parametro: { select: { ...relacionActivo.select, unidad: true } },
} satisfies Prisma.EventoOperacionalSelect;

const catalogOrder = [{ orden: "asc" as const }, { nombre: "asc" as const }, { id: "asc" as const }];

function actividad({ id, nombre, activa }: { id: string; nombre: string; activa: boolean }) {
  return { id, nombre, activo: activa };
}

function etiquetas(estanques: { estanque: string }[]) {
  return estanques.map(({ estanque }) => estanque).sort(compareEstanques);
}

export function eventoWhere(filters: EventoFilters): Prisma.EventoOperacionalWhereInput {
  const fin = filters.estado === "abierto" ? null : filters.estado === "finalizado" ? { not: null } : undefined;
  return {
    ...(filters.pisciculturaId ? { pisciculturaId: filters.pisciculturaId } : {}),
    ...(filters.hasta ? { inicio: { lt: filters.hasta } } : {}),
    // Prisma combina este campo y el OR de intersección mediante AND.
    ...(fin !== undefined ? { fin } : {}),
    ...(filters.desde ? { OR: [{ fin: null }, { fin: { gt: filters.desde } }] } : {}),
  };
}

// Estos lectores reciben datos validados y se invocan desde límites de servidor autorizados.
// Usar la misma transacción Repeatable Read al cargar la vista, incluidas sus relaciones.
export async function queryEventos(db: EventoReader, filters: EventoFilters) {
  const { page, pageSize } = filters;
  const where = eventoWhere(filters);
  const total = await db.eventoOperacional.count({ where });
  const rows = await db.eventoOperacional.findMany({
    where,
    select: eventoListSelect,
    orderBy: [{ inicio: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
  });
  return {
    rows: rows.map((row) => ({ ...row, estanques: etiquetas(row.estanques) })),
    page, pageSize, hasNext: page < EVENTO_LIMITS.page && page * pageSize < total, total,
  };
}

export async function queryEventoDetalle(db: EventoReader, id: string) {
  const event = await db.eventoOperacional.findUnique({
    where: { id },
    select: eventoDetalleSelect,
  });
  if (!event) return null;
  return {
    ...event,
    piscicultura: actividad(event.piscicultura),
    categoria: event.categoria && actividad(event.categoria),
    condicion: event.condicion && actividad(event.condicion),
    area: event.area && actividad(event.area),
    estanques: etiquetas(event.estanques),
  };
}

export async function queryPisciculturasFiltroEvento(db: Pick<CatalogReader, "piscicultura">) {
  const rows = await db.piscicultura.findMany({ orderBy: catalogOrder, select: relacionActiva.select });
  return rows.map(actividad);
}

// Pasar motivoHistoricoId sólo desde el detalle que se está editando, nunca desde los filtros.
export async function queryCatalogosActivosEvento(db: CatalogReader, motivoHistoricoId?: string) {
  const orderBy = catalogOrder;
  const pisciculturas = await db.piscicultura.findMany({ where: { activa: true }, orderBy, select: nombre.select });
  const parametros = await db.parametro.findMany({
    where: { activo: true }, orderBy, select: { ...nombre.select, codigo: true, unidad: true },
  });
  const categorias = await db.categoriaEvento.findMany({ where: { activa: true }, orderBy, select: nombre.select });
  const condiciones = await db.condicionEvento.findMany({ where: { activa: true }, orderBy, select: nombre.select });
  const areas = await db.areaOperacional.findMany({ where: { activa: true }, orderBy, select: nombre.select });
  const motivos = await db.motivoEvento.findMany({ where: { activo: true }, orderBy, select: nombre.select });
  const submotivos = await db.submotivoEvento.findMany({
    where: {
      activo: true,
      ...(motivoHistoricoId
        ? { OR: [{ motivo: { activo: true } }, { motivoId: motivoHistoricoId, motivo: { activo: false } }] }
        : { motivo: { activo: true } }),
    },
    orderBy, select: { ...nombre.select, motivoId: true },
  });
  return { pisciculturas, parametros, categorias, condiciones, areas, motivos, submotivos };
}
