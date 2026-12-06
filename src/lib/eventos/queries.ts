import type { Prisma } from "@/generated/prisma/client";
import { compareEstanques, EVENTO_LIMITS, type EventoFilters } from "./validation";

type CatalogReader = Pick<Prisma.TransactionClient,
  "piscicultura" | "parametro" | "categoriaEvento" | "condicionEvento" | "areaOperacional" | "motivoEvento" | "submotivoEvento">;
type EventoReader = CatalogReader & Pick<Prisma.TransactionClient, "eventoOperacional" | "eventoEstanque">;

const nombre = { select: { id: true, nombre: true } } as const;
const relacionActiva = { select: { ...nombre.select, activa: true } } as const;
const relacionActivo = { select: { ...nombre.select, activo: true } } as const;
const eventoFields = {
  id: true, inicio: true, fin: true, tipo: true, ocurrencias: true, personal: true, observacion: true, valor: true,
  pisciculturaId: true, categoriaId: true, condicionId: true, areaId: true,
  motivoId: true, submotivoId: true, parametroId: true,
} satisfies Prisma.EventoOperacionalSelect;

type EventoFields = Prisma.EventoOperacionalGetPayload<{ select: typeof eventoFields }>;
type Referencia = keyof Pick<EventoFields,
  "pisciculturaId" | "categoriaId" | "condicionId" | "areaId" | "motivoId" | "submotivoId" | "parametroId">;

const catalogOrder = [{ orden: "asc" as const }, { nombre: "asc" as const }, { id: "asc" as const }];

function actividad({ id, nombre, activa }: { id: string; nombre: string; activa: boolean }) {
  return { id, nombre, activo: activa };
}

function etiquetas(estanques: { estanque: string }[]) {
  return estanques.map(({ estanque }) => estanque).sort(compareEstanques);
}

function datosEvento<T extends EventoFields>({
  pisciculturaId, categoriaId, condicionId, areaId, motivoId, submotivoId, parametroId, ...data
}: T) {
  return { data, pisciculturaId, categoriaId, condicionId, areaId, motivoId, submotivoId, parametroId };
}

async function catalogoPorId<T extends { id: string }>(
  rows: EventoFields[], referencia: Referencia, buscar: (ids: string[]) => PromiseLike<T[]>,
) {
  // A lo sumo los IDs distintos de la página validada (100 eventos).
  const ids = [...new Set(rows.map((row) => row[referencia]).filter((id) => id !== null))];
  const rowsCatalogo = ids.length ? await buscar(ids) : [];
  return new Map(rowsCatalogo.map((row) => [row.id, row]));
}

function opcional<T>(catalogo: ReadonlyMap<string, T>, id: string | null) {
  return id === null ? null : catalogo.get(id) ?? null;
}

async function estanquesPorEvento(db: EventoReader, ids: string[]) {
  const grupos = new Map<string, { estanque: string }[]>();
  if (ids.length === 0) return grupos;
  const rows = await db.eventoEstanque.findMany({
    where: { eventoId: { in: ids } }, select: { eventoId: true, estanque: true },
  });
  for (const { eventoId, estanque } of rows) {
    const grupo = grupos.get(eventoId) ?? [];
    if (grupo.length === 0) grupos.set(eventoId, grupo);
    grupo.push({ estanque });
  }
  return grupos;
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
  const eventos = await db.eventoOperacional.findMany({
    where,
    select: eventoFields,
    orderBy: [{ inicio: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
  });
  // Una selección anidada puede encolar consultas de relaciones en paralelo
  // sobre la misma conexión de la tx. Cargar cada conjunto antes del siguiente.
  const pisciculturas = await catalogoPorId(eventos, "pisciculturaId", (ids) =>
    db.piscicultura.findMany({ where: { id: { in: ids } }, ...nombre }));
  const categorias = await catalogoPorId(eventos, "categoriaId", (ids) =>
    db.categoriaEvento.findMany({ where: { id: { in: ids } }, ...nombre }));
  const condiciones = await catalogoPorId(eventos, "condicionId", (ids) =>
    db.condicionEvento.findMany({ where: { id: { in: ids } }, ...nombre }));
  const areas = await catalogoPorId(eventos, "areaId", (ids) =>
    db.areaOperacional.findMany({ where: { id: { in: ids } }, ...nombre }));
  const motivos = await catalogoPorId(eventos, "motivoId", (ids) =>
    db.motivoEvento.findMany({ where: { id: { in: ids } }, ...nombre }));
  const submotivos = await catalogoPorId(eventos, "submotivoId", (ids) =>
    db.submotivoEvento.findMany({ where: { id: { in: ids } }, select: { ...nombre.select, motivoId: true } }));
  const parametros = await catalogoPorId(eventos, "parametroId", (ids) =>
    db.parametro.findMany({ where: { id: { in: ids } }, select: { ...nombre.select, unidad: true } }));
  const estanques = await estanquesPorEvento(db, eventos.map(({ id }) => id));
  const rows = eventos.map((evento) => {
    const { data, pisciculturaId, categoriaId, condicionId, areaId, motivoId, submotivoId, parametroId } = datosEvento(evento);
    const piscicultura = pisciculturas.get(pisciculturaId);
    if (!piscicultura) throw new Error("No se encontró la piscicultura del evento.");
    // La relación Prisma de submotivo se resuelve por (submotivoId, motivoId).
    const submotivo = opcional(submotivos, submotivoId);
    return {
      ...data, piscicultura,
      categoria: opcional(categorias, categoriaId),
      condicion: opcional(condiciones, condicionId),
      area: opcional(areas, areaId),
      motivo: opcional(motivos, motivoId),
      submotivo: submotivo && submotivo.motivoId === motivoId ? { id: submotivo.id, nombre: submotivo.nombre } : null,
      parametro: opcional(parametros, parametroId),
      estanques: etiquetas(estanques.get(data.id) ?? []),
    };
  });
  return {
    rows,
    page, pageSize, hasNext: page < EVENTO_LIMITS.page && page * pageSize < total, total,
  };
}

export async function queryEventoDetalle(db: EventoReader, id: string) {
  const event = await db.eventoOperacional.findUnique({
    where: { id },
    select: { ...eventoFields, updatedAt: true },
  });
  if (!event) return null;
  const { data, pisciculturaId, categoriaId, condicionId, areaId, motivoId, submotivoId, parametroId } = datosEvento(event);
  const piscicultura = await db.piscicultura.findUniqueOrThrow({ where: { id: pisciculturaId }, ...relacionActiva });
  const categoria = categoriaId === null ? null
    : await db.categoriaEvento.findUnique({ where: { id: categoriaId }, ...relacionActiva });
  const condicion = condicionId === null ? null
    : await db.condicionEvento.findUnique({ where: { id: condicionId }, ...relacionActiva });
  const area = areaId === null ? null
    : await db.areaOperacional.findUnique({ where: { id: areaId }, ...relacionActiva });
  const motivo = motivoId === null ? null
    : await db.motivoEvento.findUnique({ where: { id: motivoId }, ...relacionActivo });
  const submotivo = submotivoId === null || motivoId === null ? null : await db.submotivoEvento.findUnique({
    where: { id_motivoId: { id: submotivoId, motivoId } }, select: { ...relacionActivo.select, motivoId: true },
  });
  const parametro = parametroId === null ? null : await db.parametro.findUnique({
    where: { id: parametroId }, select: { ...relacionActivo.select, unidad: true },
  });
  const estanques = await db.eventoEstanque.findMany({ where: { eventoId: id }, select: { estanque: true } });
  return {
    ...data,
    piscicultura: actividad(piscicultura),
    categoria: categoria && actividad(categoria),
    condicion: condicion && actividad(condicion),
    area: area && actividad(area),
    motivo, submotivo, parametro,
    estanques: etiquetas(estanques),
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
