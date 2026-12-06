import type { Prisma } from "@/generated/prisma/client";
import { fechaCivilFromPrisma } from "@/lib/bitacora/dates";
import { eventoSantiagoDia } from "@/lib/eventos/datetime";
import { eventoWhere } from "@/lib/eventos/queries";
import { eventosHref, lastEventoPage } from "@/lib/eventos/search";
import { compareEstanques, EVENTO_LIMITS } from "@/lib/eventos/validation";
import { reporteHref } from "@/lib/reportes/presentation";
import { reporteFechaFromPrisma } from "@/lib/reportes/window";
import { parseHistoricoSearch, type HistoricoSearch } from "./search";

export type HistoricoDatabase = {
  $transaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    options: { isolationLevel: "RepeatableRead" },
  ): Promise<T>;
};

const NOMBRE = { id: true, nombre: true } as const;
const ACTIVA = { ...NOMBRE, activa: true } as const;
const ACTIVO = { ...NOMBRE, activo: true } as const;
const CENTRO = { ...ACTIVA, orden: true } as const;
const ORDEN_CENTRO = [{ orden: "asc" }, { nombre: "asc" }, { id: "asc" }] satisfies
  Prisma.PisciculturaOrderByWithRelationInput[];
const TIPO_EVENTO_DB = { FALLA: "Falla", ALARMA: "Alarma", INCIDENCIA: "Incidencia" } as const;
const LOTE_IDS = 1_000;

async function porId<T extends { id: string }>(
  referencias: Iterable<string | null>, leer: (ids: string[]) => PromiseLike<T[]>,
) {
  const ids = [...new Set(referencias)].filter((id) => id !== null);
  const mapa = new Map<string, T>();
  for (let i = 0; i < ids.length; i += LOTE_IDS) {
    for (const fila of await leer(ids.slice(i, i + LOTE_IDS))) mapa.set(fila.id, fila);
  }
  return mapa;
}

function opcional<T>(mapa: ReadonlyMap<string, T>, id: string | null) {
  return id === null ? null : requerido(mapa, id);
}

function requerido<T>(mapa: ReadonlyMap<string, T>, id: string) {
  const fila = mapa.get(id);
  if (fila === undefined) throw new Error("Falta una referencia histórica.");
  return fila;
}

function agrupar<T>(filas: readonly T[], clave: (fila: T) => string) {
  const grupos = new Map<string, T[]>();
  for (const fila of filas) {
    const id = clave(fila);
    const grupo = grupos.get(id);
    if (grupo) grupo.push(fila);
    else grupos.set(id, [fila]);
  }
  return grupos;
}

function leerCentros(tx: Prisma.TransactionClient, ids: Iterable<string>) {
  return porId(ids, (ids) => tx.piscicultura.findMany({ where: { id: { in: ids } }, select: CENTRO }));
}

function pagina({ page, pageSize }: HistoricoSearch["filtros"]) {
  return { skip: (page - 1) * pageSize, take: pageSize };
}

function paginacion({ page, pageSize }: HistoricoSearch["filtros"], total: number) {
  const ultima = lastEventoPage(total, pageSize);
  return { page, pageSize, total, totalPages: Math.min(ultima, EVENTO_LIMITS.page), truncated: ultima > EVENTO_LIMITS.page };
}

// PostgreSQL usa \ como escape de LIKE/ILIKE. La entrada busca texto literal,
// sin expansión de comodines ni eliminación de acentos.
function literalLike(texto: string) {
  return texto.replace(/[\\%_]/g, "\\$&");
}

function contiene(q: string) {
  return { contains: literalLike(q), mode: "insensitive" as const };
}

function intervalo(inicio: Date, fin: Date | null, asOf: number) {
  return {
    estado: fin === null ? "abierto" : "finalizado",
    duracionMs: Math.max(0, (fin?.getTime() ?? asOf) - inicio.getTime()),
  } as const;
}

async function leerEventos(tx: Prisma.TransactionClient, { filtros, ventana }: HistoricoSearch, asOf: number) {
  const { tipo, q } = filtros;
  const texto = q === null ? null : contiene(q);
  const where: Prisma.EventoOperacionalWhereInput = {
    ...eventoWhere({ ...filtros, desde: ventana.desdeInstante, hasta: ventana.hastaInstante }),
    tipo: tipo ? TIPO_EVENTO_DB[tipo] : undefined,
    AND: texto ? { OR: [
      { personal: texto }, { observacion: texto }, { valor: texto }, { tipo: texto },
      { piscicultura: { nombre: texto } }, { motivo: { nombre: texto } }, { submotivo: { nombre: texto } },
      { parametro: { nombre: texto } }, { area: { nombre: texto } },
      { estanques: { some: { estanque: texto } } },
    ] } : undefined,
  };
  const total = await tx.eventoOperacional.count({ where });
  const filas = await tx.eventoOperacional.findMany({
    where, ...pagina(filtros), orderBy: [{ inicio: "desc" }, { id: "desc" }],
    select: {
      id: true, inicio: true, fin: true, tipo: true, ocurrencias: true, personal: true, observacion: true, valor: true,
      pisciculturaId: true, categoriaId: true, condicionId: true, areaId: true, motivoId: true,
      submotivoId: true, parametroId: true,
    },
  });

  const centros = await leerCentros(tx, filas.map(({ pisciculturaId }) => pisciculturaId));
  const categorias = await porId(filas.map(({ categoriaId }) => categoriaId), (ids) =>
    tx.categoriaEvento.findMany({ where: { id: { in: ids } }, select: ACTIVA }));
  const condiciones = await porId(filas.map(({ condicionId }) => condicionId), (ids) =>
    tx.condicionEvento.findMany({ where: { id: { in: ids } }, select: ACTIVA }));
  const areas = await porId(filas.map(({ areaId }) => areaId), (ids) =>
    tx.areaOperacional.findMany({ where: { id: { in: ids } }, select: ACTIVA }));
  const motivos = await porId(filas.map(({ motivoId }) => motivoId), (ids) =>
    tx.motivoEvento.findMany({ where: { id: { in: ids } }, select: ACTIVO }));
  const submotivos = await porId(filas.map(({ submotivoId }) => submotivoId), (ids) =>
    tx.submotivoEvento.findMany({ where: { id: { in: ids } }, select: { ...ACTIVO, motivoId: true } }));
  const parametros = await porId(filas.map(({ parametroId }) => parametroId), (ids) =>
    tx.parametro.findMany({ where: { id: { in: ids } }, select: { ...ACTIVO, unidad: true } }));
  const estanques = agrupar(filas.length ? await tx.eventoEstanque.findMany({
    where: { eventoId: { in: filas.map(({ id }) => id) } }, select: { eventoId: true, estanque: true },
  }) : [], ({ eventoId }) => eventoId);

  const items = filas.map((fila) => ({
    ...fila, ...intervalo(fila.inicio, fila.fin, asOf),
    piscicultura: requerido(centros, fila.pisciculturaId),
    categoria: opcional(categorias, fila.categoriaId),
    condicion: opcional(condiciones, fila.condicionId),
    area: opcional(areas, fila.areaId),
    motivo: opcional(motivos, fila.motivoId),
    submotivo: opcional(submotivos, fila.submotivoId),
    parametro: opcional(parametros, fila.parametroId),
    estanques: estanques.get(fila.id)?.map(({ estanque }) => estanque).sort(compareEstanques) ?? [],
    href: eventosHref({ vista: "tarjetas", pisciculturaId: fila.pisciculturaId, dia: eventoSantiagoDia(fila.inicio) },
      { panel: { mode: "detalle", id: fila.id } }),
  }));
  return { tab: "eventos", paginacion: paginacion(filtros, total), items } as const;
}

async function leerCamaras(tx: Prisma.TransactionClient, { filtros, ventana }: HistoricoSearch, asOf: number) {
  const { pisciculturaId, tipoCamara, estado, q } = filtros;
  const texto = q === null ? null : contiene(q);
  const where: Prisma.IncidenciaCamaraWhereInput = {
    inicio: { lt: ventana.hastaInstante },
    OR: [{ fin: null }, { fin: { gt: ventana.desdeInstante } }],
    fin: estado === "abierto" ? null : estado === "finalizado" ? { not: null } : undefined,
    tipo: tipoCamara,
    camara: pisciculturaId ? { pisciculturaId } : undefined,
    AND: texto ? { OR: [
      { observacion: texto }, { camara: { nombre: texto } }, { camara: { nota: texto } },
      { camara: { piscicultura: { nombre: texto } } },
    ] } : undefined,
  };
  const total = await tx.incidenciaCamara.count({ where });
  const filas = await tx.incidenciaCamara.findMany({
    where, ...pagina(filtros), orderBy: [{ inicio: "desc" }, { id: "desc" }],
    select: { id: true, camaraId: true, tipo: true, inicio: true, fin: true, observacion: true },
  });
  const camaras = await porId(filas.map(({ camaraId }) => camaraId), (ids) =>
    tx.camara.findMany({ where: { id: { in: ids } }, select: { ...ACTIVA, pisciculturaId: true, nota: true } }));
  const centros = await leerCentros(tx, [...camaras.values()].map(({ pisciculturaId }) => pisciculturaId));
  const items = filas.map((fila) => {
    const camara = requerido(camaras, fila.camaraId);
    const piscicultura = requerido(centros, camara.pisciculturaId);
    return {
      ...fila, ...intervalo(fila.inicio, fila.fin, asOf), camara, piscicultura,
      camaraActiva: camara.activa, pisciculturaActiva: piscicultura.activa,
      href: piscicultura.activa ? `/camaras#centro-${piscicultura.id}` : "/camaras",
    };
  });
  return { tab: "camaras", paginacion: paginacion(filtros, total), items } as const;
}

function rangoFecha(ventana: HistoricoSearch["ventana"]) {
  return { gte: ventana.desdeDate, lte: ventana.hastaDate };
}

async function leerBitacora(tx: Prisma.TransactionClient, { filtros, ventana }: HistoricoSearch) {
  const texto = filtros.q === null ? null : contiene(filtros.q);
  const where: Prisma.BitacoraDiariaWhereInput = {
    fecha: rangoFecha(ventana),
    pisciculturaId: filtros.pisciculturaId,
    OR: texto ? [
      { cabana: texto }, { tarde: texto }, { noche: texto }, { contenido: texto }, { piscicultura: { nombre: texto } },
    ] : undefined,
  };
  const total = await tx.bitacoraDiaria.count({ where });
  const filas = await tx.bitacoraDiaria.findMany({
    where, ...pagina(filtros), orderBy: [{ fecha: "desc" }, { id: "desc" }],
    select: { id: true, fecha: true, pisciculturaId: true, cabana: true, tarde: true, noche: true, contenido: true },
  });
  const centros = await leerCentros(tx, filas.map(({ pisciculturaId }) => pisciculturaId));
  const items = filas.map((fila) => {
    const fecha = fechaCivilFromPrisma(fila.fecha);
    return { ...fila, fecha, piscicultura: requerido(centros, fila.pisciculturaId), href: `/bitacora?fecha=${fecha}` };
  });
  return { tab: "bitacora", paginacion: paginacion(filtros, total), items } as const;
}

async function reportesPorResponsable(
  tx: Prisma.TransactionClient, { desdeCivil, hastaCivil }: HistoricoSearch["ventana"],
  pisciculturaId: string | undefined, q: string,
) {
  // Prisma no ofrece contains insensible por elemento de String[]. Cada responsable
  // se compara por separado. El DATE único y el rango validado acotan los IDs a 366.
  const centro = pisciculturaId ?? null;
  const patron = `%${literalLike(q)}%`;
  const filas = await tx.$queryRaw<{ id: string }[]>`
    SELECT r.id FROM reporte_unificado AS r
    WHERE r.fecha_emision BETWEEN ${desdeCivil}::date AND ${hastaCivil}::date
      AND (${centro}::uuid IS NULL OR EXISTS (
        SELECT 1 FROM reporte_unificado_piscicultura AS d
        WHERE d.reporte_id = r.id AND d.piscicultura_id = ${centro}::uuid
      ))
      AND EXISTS (
        SELECT 1 FROM unnest(r.responsables) AS responsable(nombre)
        WHERE responsable.nombre ILIKE ${patron}
      )
  `;
  return filas.map(({ id }) => id);
}

function horaHistorica(hora: Date) {
  // El editor escribe minutos, pero una fila histórica TIME(0) puede tener segundos.
  const utc = hora.toISOString().slice(11, 19);
  return utc.endsWith(":00") ? utc.slice(0, 5) : utc;
}

async function leerReportes(tx: Prisma.TransactionClient, { filtros, ventana }: HistoricoSearch) {
  const { pisciculturaId, q } = filtros;
  const where: Prisma.ReporteUnificadoWhereInput = {
    fechaEmision: rangoFecha(ventana),
    pisciculturas: pisciculturaId ? { some: { pisciculturaId } } : undefined,
  };
  if (q !== null) {
    const texto = contiene(q);
    const ids = await reportesPorResponsable(tx, ventana, pisciculturaId, q);
    where.OR = [
      // El texto/nombre y el centro filtrado deben coincidir en el mismo detalle.
      { pisciculturas: { some: { pisciculturaId, OR: [
        { cabana: texto }, { tarde: texto }, { noche: texto }, { novedades: texto }, { piscicultura: { nombre: texto } },
      ] } } },
      ...(ids.length ? [{ id: { in: ids } }] : []),
    ];
  }
  const total = await tx.reporteUnificado.count({ where });
  const filas = await tx.reporteUnificado.findMany({
    where, ...pagina(filtros), orderBy: [{ fechaEmision: "desc" }, { id: "desc" }],
    select: { id: true, fechaEmision: true, horaInicio: true, horaFin: true, responsables: true },
  });
  const detalles = filas.length ? await tx.reporteUnificadoPiscicultura.findMany({
    where: { reporteId: { in: filas.map(({ id }) => id) }, pisciculturaId },
    select: { id: true, reporteId: true, pisciculturaId: true, cabana: true, tarde: true, noche: true, novedades: true },
  }) : [];
  const centros = await leerCentros(tx, detalles.map(({ pisciculturaId }) => pisciculturaId));
  const porReporte = agrupar(detalles, ({ reporteId }) => reporteId);
  const items = filas.map((fila) => {
    const fechaEmision = reporteFechaFromPrisma(fila.fechaEmision);
    return {
      ...fila, fechaEmision, horaInicio: horaHistorica(fila.horaInicio), horaFin: horaHistorica(fila.horaFin),
      centros: (porReporte.get(fila.id) ?? []).map(({ id, pisciculturaId, cabana, tarde, noche, novedades }) => ({
        ...requerido(centros, pisciculturaId), detalleId: id, cabana, tarde, noche, novedades,
      }))
        .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, "es") || a.id.localeCompare(b.id)),
      href: reporteHref(fechaEmision),
    };
  });
  return { tab: "reportes", paginacion: paginacion(filtros, total), items } as const;
}

async function leerSnapshot(tx: Prisma.TransactionClient, search: HistoricoSearch, asOf: number) {
  const { filtros, ventana } = search;
  const { pisciculturaId } = filtros;
  const pisciculturas = await tx.piscicultura.findMany({
    where: pisciculturaId ? { OR: [{ activa: true }, { id: pisciculturaId }] } : { activa: true },
    orderBy: ORDEN_CENTRO, select: CENTRO,
  });
  const comun = { ok: true, filtros, ventana, pisciculturas } as const;
  switch (search.tab) {
    case "eventos": return { ...comun, ...await leerEventos(tx, search, asOf) };
    case "camaras": return { ...comun, ...await leerCamaras(tx, search, asOf) };
    case "bitacora": return { ...comun, ...await leerBitacora(tx, search) };
    case "reportes": return { ...comun, ...await leerReportes(tx, search) };
  }
}

// Servicio interno de solo lectura. Invocar tras requireAuthorizedUser() en
// la frontera de servidor; no importar en componentes de cliente.
export async function getHistorico(db: HistoricoDatabase, rawSearch: unknown, now = new Date()) {
  const asOf = now.getTime();
  const search = parseHistoricoSearch(rawSearch, new Date(asOf));
  if (!search.ok) return search;
  try {
    return await db.$transaction((tx) => leerSnapshot(tx, search.data, asOf), { isolationLevel: "RepeatableRead" });
  } catch {
    // No transmitir detalles de infraestructura, SQL ni los datos de la consulta.
    return { ok: false, code: "UNAVAILABLE", errors: { form: "No se pudo consultar el histórico." } } as const;
  }
}

export type HistoricoResultado = Awaited<ReturnType<typeof getHistorico>>;
