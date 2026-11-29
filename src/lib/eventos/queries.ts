import type { Prisma } from "@/generated/prisma/client";
import { compareEstanques, type EventoFilters } from "./validation";

type EventoReader = Pick<Prisma.TransactionClient, "eventoOperacional">;
type CatalogReader = Pick<Prisma.TransactionClient,
  "piscicultura" | "parametro" | "categoriaEvento" | "condicionEvento" | "areaOperacional" | "motivoEvento" | "submotivoEvento">;

const nombre = { select: { id: true, nombre: true } } as const;
const eventoListSelect = {
  id: true, inicio: true, fin: true, tipo: true, ocurrencias: true, personal: true, valor: true,
  piscicultura: nombre, categoria: nombre, condicion: nombre, area: nombre, motivo: nombre, submotivo: nombre,
  parametro: { select: { ...nombre.select, unidad: true } },
} satisfies Prisma.EventoOperacionalSelect;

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
export async function queryEventos(db: EventoReader, filters: EventoFilters) {
  const { page, pageSize } = filters;
  const rows = await db.eventoOperacional.findMany({
    where: eventoWhere(filters),
    select: eventoListSelect,
    orderBy: [{ inicio: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize + 1,
  });
  return { rows: rows.slice(0, pageSize), page, pageSize, hasNext: rows.length > pageSize };
}

export async function queryEventoDetalle(db: EventoReader, id: string) {
  const event = await db.eventoOperacional.findUnique({
    where: { id },
    select: { ...eventoListSelect, observacion: true, estanques: { select: { estanque: true } } },
  });
  if (!event) return null;
  return { ...event, estanques: event.estanques.map(({ estanque }) => estanque).sort(compareEstanques) };
}

export async function queryCatalogosActivosEvento(db: CatalogReader) {
  const orderBy = [{ orden: "asc" as const }, { nombre: "asc" as const }, { id: "asc" as const }];
  const [pisciculturas, parametros, categorias, condiciones, areas, motivos, submotivos] = await Promise.all([
    db.piscicultura.findMany({ where: { activa: true }, orderBy, select: nombre.select }),
    db.parametro.findMany({ where: { activo: true }, orderBy, select: { ...nombre.select, codigo: true, unidad: true } }),
    db.categoriaEvento.findMany({ where: { activa: true }, orderBy, select: nombre.select }),
    db.condicionEvento.findMany({ where: { activa: true }, orderBy, select: nombre.select }),
    db.areaOperacional.findMany({ where: { activa: true }, orderBy, select: nombre.select }),
    db.motivoEvento.findMany({ where: { activo: true }, orderBy, select: nombre.select }),
    db.submotivoEvento.findMany({
      where: { activo: true, motivo: { activo: true } }, orderBy, select: { ...nombre.select, motivoId: true },
    }),
  ]);
  return { pisciculturas, parametros, categorias, condiciones, areas, motivos, submotivos };
}
