import type { Prisma } from "@/generated/prisma/client";
import { eventoWhere } from "@/lib/eventos/queries";
import { compareEstanques, EVENTO_PAGE_SIZE } from "@/lib/eventos/validation";
import { aggregateEstadisticasOperacionales, estaEnCursoEstadisticas, type EstadisticasEvento } from "./aggregations";
import {
  ESTADISTICAS_TIPO_DB, parseEstadisticasSearch, type EstadisticasErrores, type EstadisticasSearch,
} from "./search";

export type EstadisticasDatabase = {
  $transaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    options: { isolationLevel: "RepeatableRead" },
  ): Promise<T>;
};

const EVENTO_SELECT = {
  id: true, inicio: true, fin: true, tipo: true, ocurrencias: true,
  pisciculturaId: true, areaId: true, parametroId: true, motivoId: true, submotivoId: true,
  personal: true, observacion: true, valor: true,
} satisfies Prisma.EventoOperacionalSelect;
const NOMBRE = { id: true, nombre: true } as const;
const CENTRO = { ...NOMBRE, activa: true, orden: true } as const;
const AREA = { ...NOMBRE, activa: true } as const;
const PARAMETRO = { ...NOMBRE, activo: true, unidad: true } as const;
const MOTIVO = { ...NOMBRE, activo: true } as const;
const SUBMOTIVO = { ...MOTIVO, motivoId: true } as const;
const ORDEN = [{ orden: "asc" }, { nombre: "asc" }, { id: "asc" }] satisfies
  Prisma.PisciculturaOrderByWithRelationInput[];
const LOTE_IDS = 1_000;
type EventoRow = Prisma.EventoOperacionalGetPayload<{ select: typeof EVENTO_SELECT }>;

function visible<K extends "activa" | "activo">(campo: K, id?: string) {
  const activo = { [campo]: true } as Record<K, true>;
  return id ? { OR: [activo, { id }] } : activo;
}

async function leerCatalogos(tx: Prisma.TransactionClient, { filtros }: EstadisticasSearch) {
  const pisciculturas = await tx.piscicultura.findMany({
    where: visible("activa", filtros.pisciculturaId), select: CENTRO, orderBy: ORDEN,
  });
  const areas = await tx.areaOperacional.findMany({
    where: visible("activa", filtros.areaId), select: AREA, orderBy: ORDEN,
  });
  const parametros = await tx.parametro.findMany({
    where: visible("activo", filtros.parametroId), select: PARAMETRO, orderBy: ORDEN,
  });
  const motivos = await tx.motivoEvento.findMany({
    where: visible("activo", filtros.motivoId), select: MOTIVO, orderBy: ORDEN,
  });
  const submotivos = await tx.submotivoEvento.findMany({
    where: visible("activo", filtros.submotivoId), select: SUBMOTIVO, orderBy: ORDEN,
  });
  return { pisciculturas, areas, parametros, motivos, submotivos };
}

type Catalogos = Awaited<ReturnType<typeof leerCatalogos>>;

function validarReferencias({ filtros }: EstadisticasSearch, catalogos: Catalogos): EstadisticasErrores {
  const errors: EstadisticasErrores = {};
  const referencias = {
    pisciculturaId: catalogos.pisciculturas, areaId: catalogos.areas, parametroId: catalogos.parametros,
    motivoId: catalogos.motivos, submotivoId: catalogos.submotivos,
  } as const;
  const inexistente = "La referencia seleccionada no existe.";
  for (const campo of Object.keys(referencias) as (keyof typeof referencias)[]) {
    const id = filtros[campo];
    if (id && !referencias[campo].some((fila) => fila.id === id)) errors[campo] = inexistente;
  }
  if (filtros.motivoId && filtros.submotivoId && !errors.motivoId && !errors.submotivoId
    && !catalogos.submotivos.some(({ id, motivoId }) => id === filtros.submotivoId && motivoId === filtros.motivoId)) {
    errors.submotivoId = "El submotivo no pertenece al motivo seleccionado.";
  }
  return errors;
}

async function leerLotes<T>(ids: readonly string[], leer: (ids: string[]) => PromiseLike<T[]>, consumir: (fila: T) => void) {
  for (let offset = 0; offset < ids.length; offset += LOTE_IDS) {
    const filas = await leer(ids.slice(offset, offset + LOTE_IDS));
    for (const fila of filas) consumir(fila);
  }
}

async function resolverCatalogo<T extends { id: string }>(
  iniciales: readonly T[], eventos: readonly EventoRow[],
  campo: "pisciculturaId" | "areaId" | "parametroId" | "motivoId" | "submotivoId",
  leer: (ids: string[]) => PromiseLike<T[]>,
) {
  const catalogo = new Map(iniciales.map((fila) => [fila.id, fila]));
  const faltantes = new Set<string>();
  for (const evento of eventos) {
    const id = evento[campo];
    if (id !== null && !catalogo.has(id)) faltantes.add(id);
  }
  await leerLotes([...faltantes], leer, (fila) => catalogo.set(fila.id, fila));
  return catalogo;
}

async function leerReferencias(tx: Prisma.TransactionClient, catalogos: Catalogos, eventos: EventoRow[], now: Date) {
  const pisciculturas = await resolverCatalogo(catalogos.pisciculturas, eventos, "pisciculturaId",
    (ids) => tx.piscicultura.findMany({ where: { id: { in: ids } }, select: CENTRO }));
  const areas = await resolverCatalogo(catalogos.areas, eventos, "areaId",
    (ids) => tx.areaOperacional.findMany({ where: { id: { in: ids } }, select: AREA }));
  const parametros = await resolverCatalogo(catalogos.parametros, eventos, "parametroId",
    (ids) => tx.parametro.findMany({ where: { id: { in: ids } }, select: PARAMETRO }));
  const motivos = await resolverCatalogo(catalogos.motivos, eventos, "motivoId",
    (ids) => tx.motivoEvento.findMany({ where: { id: { in: ids } }, select: MOTIVO }));
  const submotivos = await resolverCatalogo(catalogos.submotivos, eventos, "submotivoId",
    (ids) => tx.submotivoEvento.findMany({ where: { id: { in: ids } }, select: SUBMOTIVO }));
  const estanques = new Map<string, string[]>();
  const enCursoIds = eventos.filter((evento) => estaEnCursoEstadisticas(evento, now)).map(({ id }) => id);
  await leerLotes(enCursoIds, (ids) => tx.eventoEstanque.findMany({
    where: { eventoId: { in: ids } }, select: { eventoId: true, estanque: true },
  }), ({ eventoId, estanque }) => {
    const grupo = estanques.get(eventoId);
    if (grupo) grupo.push(estanque);
    else estanques.set(eventoId, [estanque]);
  });
  return { pisciculturas, areas, parametros, motivos, submotivos, estanques };
}

function relacion<T>(catalogo: ReadonlyMap<string, T>, id: string): T {
  const fila = catalogo.get(id);
  if (fila === undefined) throw new Error("Falta una referencia histórica de un evento operacional.");
  return fila;
}

async function leerSnapshot(tx: Prisma.TransactionClient, search: EstadisticasSearch, now: Date) {
  const catalogos = await leerCatalogos(tx, search);
  const errors = validarReferencias(search, catalogos);
  if (Object.keys(errors).length) return { ok: false, errors } as const;
  const { filtros, ventana } = search;
  const { pisciculturaId, tipo, ...otrosFiltros } = filtros;
  const where: Prisma.EventoOperacionalWhereInput = {
    ...eventoWhere({ desde: ventana.desde, hasta: ventana.hasta, pisciculturaId, page: 1, pageSize: EVENTO_PAGE_SIZE }),
    ...otrosFiltros,
    ...(tipo ? { tipo: ESTADISTICAS_TIPO_DB[tipo] } : {}),
  };
  const eventos = await tx.eventoOperacional.findMany({ where, select: EVENTO_SELECT });
  const referencias = await leerReferencias(tx, catalogos, eventos, now);
  return { ok: true, catalogos, eventos, referencias } as const;
}

// Consumir únicamente desde una frontera privada de servidor tras requireAuthorizedUser().
export async function getEstadisticasOperacionales(db: EstadisticasDatabase, rawSearch: unknown, now = new Date()) {
  // Congelar el valor del reloj incluso si el llamador conserva y modifica su Date durante las lecturas.
  const asOf = new Date(now.getTime());
  const search = parseEstadisticasSearch(rawSearch, asOf);
  if (!search.ok) return search;
  const snapshot = await db.$transaction((tx) => leerSnapshot(tx, search.data, asOf), { isolationLevel: "RepeatableRead" });
  if (!snapshot.ok) return snapshot;

  const { catalogos, eventos, referencias } = snapshot;
  const filas: EstadisticasEvento[] = eventos.map(({
    pisciculturaId, areaId, parametroId, motivoId, submotivoId, ...evento
  }) => ({
    ...evento,
    piscicultura: relacion(referencias.pisciculturas, pisciculturaId),
    area: areaId === null ? null : relacion(referencias.areas, areaId),
    parametro: parametroId === null ? null : relacion(referencias.parametros, parametroId),
    motivo: motivoId === null ? null : relacion(referencias.motivos, motivoId),
    submotivo: submotivoId === null ? null : relacion(referencias.submotivos, submotivoId),
    estanques: referencias.estanques.get(evento.id)?.sort(compareEstanques) ?? [],
  }));
  return {
    ok: true, search: search.data, asOf, catalogos,
    resumen: aggregateEstadisticasOperacionales(filas, search.data.ventana, asOf),
  } as const;
}

export type EstadisticasResultado = Awaited<ReturnType<typeof getEstadisticasOperacionales>>;
