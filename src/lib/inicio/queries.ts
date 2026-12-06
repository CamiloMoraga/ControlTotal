import type { Prisma } from "@/generated/prisma/client";
import { BITACORA_PISCICULTURA_CODIGOS } from "@/lib/bitacora/constants";
import { fechaCivilToPrisma, formatFechaCivil, getHoySantiago } from "@/lib/bitacora/dates";
import { resumirCamarasGlobal } from "@/lib/camaras/stats";
import { eventoDuration } from "@/lib/eventos/datetime";
import { eventoWhere } from "@/lib/eventos/queries";
import { eventosHref } from "@/lib/eventos/search";
import { HORAS, SANTA_JUANA, SISTEMAS } from "@/lib/parametros-rutina/constants";
import { horaPrisma } from "@/lib/parametros-rutina/dates";
import { leerReporteResponsables, PISCICULTURAS_REPORTE } from "@/lib/reportes/constants";
import { reporteCabeceraSelect, reporteHoras } from "@/lib/reportes/queries";
import {
  computeVentanaReporteSantiago, reporteFechaToPrisma, resolveDefaultFechaCierreSantiago,
} from "@/lib/reportes/window";

export type InicioDatabase = {
  $transaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    options: { isolationLevel: "RepeatableRead" },
  ): Promise<T>;
};

const referencia = { id: true, nombre: true } as const;
const centroSelect = { ...referencia, codigo: true } as const;
type Centro = Prisma.PisciculturaGetPayload<{ select: typeof centroSelect }>;

async function buscarReferencias<T extends { id: string }>(
  claves: (string | null)[],
  buscar: (ids: string[]) => PromiseLike<T[]>,
) {
  const ids = [...new Set(claves.filter((id) => id !== null))];
  const filas = ids.length ? await buscar(ids) : [];
  return new Map(filas.map((fila) => [fila.id, fila]));
}

function clasificarEvento(tipo: string | null) {
  switch (tipo) {
    case "Falla": return "fallas";
    case "Alarma": return "alarmas";
    case "Incidencia": return "incidencias";
    default: return "sinTipo";
  }
}

async function consultarEventos(tx: Prisma.TransactionClient, now: Date) {
  const where = { fin: null, inicio: { lte: now } };
  const grupos = await tx.eventoOperacional.groupBy({ by: ["tipo"], where, _count: { _all: true } });
  const porTipo = { fallas: 0, alarmas: 0, incidencias: 0, sinTipo: 0 };
  let totalEnCurso = 0;
  for (const { tipo, _count } of grupos) {
    porTipo[clasificarEvento(tipo)] += _count._all;
    totalEnCurso += _count._all;
  }
  const filas = await tx.eventoOperacional.findMany({
    where, take: 5, orderBy: [{ inicio: "desc" }, { id: "desc" }],
    select: {
      id: true, inicio: true, tipo: true, pisciculturaId: true, motivoId: true,
      submotivoId: true, parametroId: true, valor: true,
    },
  });
  const centros = await buscarReferencias(filas.map(({ pisciculturaId }) => pisciculturaId), (ids) =>
    tx.piscicultura.findMany({ where: { id: { in: ids } }, select: referencia }));
  const motivos = await buscarReferencias(filas.map(({ motivoId }) => motivoId), (ids) =>
    tx.motivoEvento.findMany({ where: { id: { in: ids } }, select: referencia }));
  const submotivos = await buscarReferencias(filas.map(({ submotivoId }) => submotivoId), (ids) =>
    tx.submotivoEvento.findMany({ where: { id: { in: ids } }, select: referencia }));
  const parametros = await buscarReferencias(filas.map(({ parametroId }) => parametroId), (ids) =>
    tx.parametro.findMany({ where: { id: { in: ids } }, select: { ...referencia, unidad: true } }));
  const recientes = filas.map(({ id, inicio, tipo, pisciculturaId, motivoId, submotivoId, parametroId, valor }) => {
    const piscicultura = centros.get(pisciculturaId);
    if (!piscicultura) throw new Error("No se pudo resolver el centro del evento.");
    return {
      id, tipo, piscicultura, valor, inicio: inicio.toISOString(),
      motivo: motivoId === null ? null : motivos.get(motivoId) ?? null,
      submotivo: submotivoId === null ? null : submotivos.get(submotivoId) ?? null,
      parametro: parametroId === null ? null : parametros.get(parametroId) ?? null,
      duracion: eventoDuration(inicio.getTime(), null, now.getTime()),
      href: eventosHref({ vista: "tarjetas" }, { panel: { mode: "detalle", id } }),
    };
  });
  return { totalEnCurso, porTipo, recientes };
}

type ConteoCamarasCentro = { id: string; nombre: string; ok: number; intermitentes: number; fallas: number };

async function consultarCamaras(tx: Prisma.TransactionClient) {
  // El índice parcial de incidencias garantiza como máximo una abierta por cámara.
  // Agrupar en PostgreSQL evita trasladar el inventario de cámaras a la portada.
  const centros = await tx.$queryRaw<ConteoCamarasCentro[]>`
    SELECT centro.id, centro.nombre,
      COUNT(*) FILTER (WHERE incidencia.id IS NULL)::integer AS ok,
      COUNT(*) FILTER (WHERE incidencia.tipo = 'INTERMITENTE')::integer AS intermitentes,
      COUNT(*) FILTER (WHERE incidencia.tipo = 'FALLA')::integer AS fallas
    FROM piscicultura AS centro
    JOIN camara ON camara.piscicultura_id = centro.id AND camara.activa
    LEFT JOIN incidencia_camara AS incidencia ON incidencia.camara_id = camara.id AND incidencia.fin IS NULL
    WHERE centro.activa
    GROUP BY centro.id
    ORDER BY centro.orden, centro.nombre, centro.id
  `;
  const centrosAfectados = centros
    .filter(({ fallas, intermitentes }) => fallas > 0 || intermitentes > 0)
    // Los empates conservan el orden de catálogo de la consulta.
    .sort((a, b) => b.fallas - a.fallas || b.intermitentes - a.intermitentes)
    .map(({ id: pisciculturaId, nombre, ...conteo }) => ({ pisciculturaId, nombre, ...resumirCamarasGlobal([conteo]) }));
  return { totales: resumirCamarasGlobal(centros), centrosAfectados };
}

const normalizarNombreCentro = (nombre: string) => nombre.normalize("NFD").replace(/[\p{M}\s]/gu, "").toLowerCase();
const centrosReporte = Object.entries(PISCICULTURAS_REPORTE);
const codigosCentrosInicio = [...new Set([
  ...Object.keys(PISCICULTURAS_REPORTE), ...BITACORA_PISCICULTURA_CODIGOS, SANTA_JUANA,
])];

function idsCentrosReporte(candidatos: Centro[]) {
  // La resolución de Reportes es privada de su módulo: código exacto primero,
  // y solo un nombre oficial inequívoco entre centros sin código como respaldo.
  const idsPorCodigo = new Map(candidatos.map(({ codigo, id }) => [codigo, id]));
  const sinCodigo = candidatos.filter(({ codigo }) => codigo === null);
  return centrosReporte.flatMap(([codigo, nombre]) => {
    const id = idsPorCodigo.get(codigo);
    if (id) return [id];
    const normalizado = normalizarNombreCentro(nombre);
    const respaldos = sinCodigo.filter((centro) => normalizarNombreCentro(centro.nombre) === normalizado);
    return respaldos.length === 1 ? [respaldos[0].id] : [];
  });
}

async function consultarReporte(tx: Prisma.TransactionClient, centros: Centro[], fechaEmision: string) {
  const cabecera = await tx.reporteUnificado.findUnique({
    where: { fechaEmision: reporteFechaToPrisma(fechaEmision) }, select: reporteCabeceraSelect,
  });
  const ventana = computeVentanaReporteSantiago({ fechaEmision, ...reporteHoras(cabecera) });
  const ids = idsCentrosReporte(centros);
  const pisciculturaId = { in: ids };
  const eventosEnVentana = ids.length ? await tx.eventoOperacional.count({
    where: {
      ...eventoWhere({ desde: ventana.periodoInicio, hasta: ventana.periodoFin, page: 1, pageSize: 1 }),
      pisciculturaId,
    },
  }) : 0;
  const detalles = cabecera && ids.length ? await tx.reporteUnificadoPiscicultura.findMany({
    where: { reporteId: cabecera.id, pisciculturaId }, select: { novedades: true },
  }) : [];
  return {
    fechaEmision,
    rango: `${formatFechaCivil(ventana.fechaInicioStr)} ${ventana.horaInicio} a ${formatFechaCivil(fechaEmision)} ${ventana.horaFin}`,
    existe: cabecera !== null,
    responsables: leerReporteResponsables(cabecera?.responsables ?? []),
    centrosConNovedades: detalles.filter(({ novedades }) => novedades?.trim()).length,
    eventosEnVentana,
  };
}

async function consultarBitacora(tx: Prisma.TransactionClient, centros: Centro[], fecha: Date) {
  const porCodigo = new Map(centros.map((centro) => [centro.codigo, centro]));
  const ids = BITACORA_PISCICULTURA_CODIGOS.flatMap((codigo) => {
    const centro = porCodigo.get(codigo);
    return centro ? [centro.id] : [];
  });
  const filas = ids.length ? await tx.bitacoraDiaria.findMany({
    where: { fecha, pisciculturaId: { in: ids } },
    select: { pisciculturaId: true, cabana: true, tarde: true, noche: true, contenido: true },
  }) : [];
  const porCentro = new Map(filas.map((fila) => [fila.pisciculturaId, fila]));
  return BITACORA_PISCICULTURA_CODIGOS.map((codigo) => {
    const centro = porCodigo.get(codigo);
    const id = centro?.id ?? null;
    const nombre = centro?.nombre ?? PISCICULTURAS_REPORTE[codigo];
    const fila = id === null ? undefined : porCentro.get(id);
    const turnos = [["Cabaña", fila?.cabana], ["Tarde", fila?.tarde], ["Noche", fila?.noche]] as const;
    const personal = turnos.flatMap(([etiqueta, valor]) => {
      const limpio = valor?.trim().replace(/\s+/gu, " ");
      return limpio ? [`${etiqueta}: ${limpio}`] : [];
    });
    return {
      id, codigo, nombre, tieneRegistro: fila !== undefined, tienePersonal: personal.length > 0,
      personal: personal.length ? personal.join(" · ") : null,
      tieneActividades: Boolean(fila?.contenido?.trim()),
    };
  });
}

const horariosRutina = HORAS.map(horaPrisma);

async function consultarParametros(tx: Prisma.TransactionClient, centros: Centro[], fecha: Date) {
  const santaJuana = centros.find(({ codigo }) => codigo === SANTA_JUANA);
  const jornada = santaJuana ? await tx.jornadaParametros.findUnique({
    where: { pisciculturaId_fecha: { pisciculturaId: santaJuana.id, fecha } },
    select: { id: true, responsable: true },
  }) : null;
  const conteos = jornada ? await tx.muestraParametro.groupBy({
    by: ["sistema"],
    where: { jornadaId: jornada.id, hora: { in: horariosRutina }, mediciones: { some: {} } },
    _count: { _all: true },
  }) : [];
  const porSistema = new Map(conteos.map(({ sistema, _count }) => [sistema, _count._all]));
  const sistemas = SISTEMAS.map((sistema) => ({
    sistema, horariosCompletados: porSistema.get(sistema) ?? 0, horariosTotales: HORAS.length,
  }));
  return {
    existeJornada: jornada !== null,
    responsable: jornada?.responsable ?? null,
    sistemas,
    horariosCompletados: sistemas.reduce((total, sistema) => total + sistema.horariosCompletados, 0),
    horariosTotales: SISTEMAS.length * HORAS.length,
  };
}

// Invocar únicamente desde una frontera privada de servidor que ya comprobó el acceso.
export async function getResumenInicio(db: InicioDatabase, now = new Date()) {
  const hoyStr = getHoySantiago(now);
  const fecha = fechaCivilToPrisma(hoyStr);
  const fechaCierreReporte = resolveDefaultFechaCierreSantiago(now);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const centros = await tx.piscicultura.findMany({
      where: { OR: [{ codigo: { in: codigosCentrosInicio } }, { codigo: null }] },
      select: centroSelect,
      orderBy: [{ orden: "asc" }, { nombre: "asc" }, { id: "asc" }],
    });
    const eventos = await consultarEventos(tx, now);
    const camaras = await consultarCamaras(tx);
    const reporte = await consultarReporte(tx, centros, fechaCierreReporte);
    const bitacora = await consultarBitacora(tx, centros, fecha);
    const parametros = await consultarParametros(tx, centros, fecha);
    return { hoyStr, fechaCierreReporte, eventos, camaras, reporte, bitacora, parametros };
  }, { isolationLevel: "RepeatableRead" });
}

export type ResumenInicio = Awaited<ReturnType<typeof getResumenInicio>>;
