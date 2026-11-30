import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import {
  CODIGOS, DERIVADOS_DE_FRY, HORAS, SANTA_JUANA, configuracionPredeterminada, puntoDeFamilia, type ConfiguracionParametros,
} from "./constants";
import { calcularDia, calcularSemana } from "./calculations";
import { fechaCivil, horaCivil, hoySantiago, parseFechaCivil, semanaCivil } from "./dates";
import { ORDEN_PARAMETROS_FICHA, ordenarParametrosFicha } from "./ficha";
import {
  failure, parseConfiguracionPersistida, validateFecha, validateSemana, type ParametrosFailure, type Validation,
} from "./validation";

export type ParametrosDatabase = Pick<PrismaClient, "$transaction">;
type Reader = Pick<Prisma.TransactionClient, "piscicultura" | "jornadaParametros" | "parametro">;

const centroSelect = { id: true, nombre: true, activa: true } as const;
export type CentroRutina = Prisma.PisciculturaGetPayload<{ select: typeof centroSelect }>;

export function resolverSantaJuana(db: Pick<Reader, "piscicultura">) {
  return db.piscicultura.findUnique({ where: { codigo: SANTA_JUANA }, select: centroSelect });
}

export function centroNoEncontrado() {
  return failure("NOT_FOUND", "No se encontró la piscicultura Santa Juana.");
}

const parametroSelect = { codigo: true, nombre: true, unidad: true, activo: true } as const;
const muestraSelect = {
  sistema: true, hora: true, flujoAbierto: true,
  mediciones: {
    where: { parametro: { codigo: { in: [...CODIGOS] } } },
    orderBy: [{ parametro: { codigo: "asc" } }, { punto: "asc" }],
    select: { punto: true, valor: true, parametro: { select: parametroSelect } },
  },
} satisfies Prisma.MuestraParametroSelect;

const muestrasSelect = { select: muestraSelect, orderBy: [{ sistema: "asc" }, { hora: "asc" }] } as const;
const jornadaSelect = {
  fecha: true, responsable: true, configuracion: true, updatedAt: true,
  muestras: { ...muestrasSelect, orderBy: [...muestrasSelect.orderBy] },
} satisfies Prisma.JornadaParametrosSelect;

function serializarMuestras(muestras: Prisma.MuestraParametroGetPayload<{ select: typeof muestraSelect }>[]) {
  return muestras.flatMap((muestra) => {
    const hora = horaCivil(muestra.hora);
    if (!hora) return [];
    const flujoAbierto = muestra.sistema === "ONGROWING" && muestra.flujoAbierto === true ? true : null;
    const mediciones = muestra.mediciones.flatMap(({ parametro, punto, valor }) => {
      const codigo = CODIGOS.find((code) => code === parametro.codigo);
      if (!codigo || !puntoDeFamilia(muestra.sistema, codigo, punto)
        || (flujoAbierto && DERIVADOS_DE_FRY.some((code) => code === codigo))) return [];
      return [{ ...parametro, codigo, punto, valor: valor.toFixed() }];
    });
    return [{
      sistema: muestra.sistema, hora, flujoAbierto, mediciones,
    }];
  });
}

export type OrigenConfiguracion = { tipo: "jornada" | "heredada"; fecha: string } | { tipo: "default"; fecha: null };
type ConfiguracionEfectiva = { configuracion: ConfiguracionParametros; origenConfiguracion: OrigenConfiguracion };

export async function resolverConfiguracion(
  db: Pick<Reader, "jornadaParametros">, pisciculturaId: string, fecha: Date, actual?: Prisma.JsonValue,
): Promise<ConfiguracionEfectiva> {
  const propio = parseConfiguracionPersistida(actual);
  if (propio.ok) return {
    configuracion: propio.data, origenConfiguracion: { tipo: "jornada", fecha: fechaCivil(fecha) },
  };

  const anterior = await db.jornadaParametros.findFirst({
    where: { pisciculturaId, fecha: { lt: fecha } },
    orderBy: { fecha: "desc" }, select: { fecha: true, configuracion: true },
  });
  const previo = parseConfiguracionPersistida(anterior?.configuracion);
  return anterior && previo.ok ? {
    configuracion: previo.data, origenConfiguracion: { tipo: "heredada", fecha: fechaCivil(anterior.fecha) },
  } : { configuracion: configuracionPredeterminada(), origenConfiguracion: { tipo: "default", fecha: null } };
}

// Núcleos sobre lector/tx inyectado. Las fronteras de servidor autorizan antes de invocarlos.
export async function queryJornadaParametros(db: Reader, centro: CentroRutina, fecha: Date) {
  const jornada = await db.jornadaParametros.findUnique({
    where: { pisciculturaId_fecha: { pisciculturaId: centro.id, fecha } }, select: jornadaSelect,
  });
  const config = await resolverConfiguracion(db, centro.id, fecha, jornada?.configuracion);
  const catalogo = await db.parametro.findMany({
    where: { codigo: { in: [...CODIGOS] } }, select: parametroSelect, orderBy: { codigo: "asc" },
  });
  const muestras = serializarMuestras(jornada?.muestras ?? []);
  return {
    centro, fecha: fechaCivil(fecha), responsable: jornada?.responsable ?? null,
    updatedAt: jornada?.updatedAt.toISOString() ?? null, ...config, catalogo, muestras,
    promedios: calcularDia(muestras),
  };
}

export async function queryFichaCrianzaSemanal(
  db: Reader, semana: Date | ReturnType<typeof semanaCivil>,
) {
  const centro = await resolverSantaJuana(db);
  if (!centro) return centroNoEncontrado();
  const periodo = semana instanceof Date ? semanaCivil(semana) : semana;
  // Una semana civil puede rebasar YYYY en el extremo del contrato de entrada.
  const ultimaFecha = parseFechaCivil(fechaCivil(periodo.domingo)) ?? new Date("9999-12-31T00:00:00.000Z");
  const jornadas = await db.jornadaParametros.findMany({
    where: { pisciculturaId: centro.id, fecha: { gte: periodo.lunes, lte: ultimaFecha } },
    select: { fecha: true, responsable: true, muestras: jornadaSelect.muestras },
  });
  const catalogoRutina = await db.parametro.findMany({
    where: { codigo: { in: [...CODIGOS] } }, select: parametroSelect,
  });
  const parametroPorCodigo = new Map(catalogoRutina.map((parametro) => [parametro.codigo, parametro]));
  const catalogo = ORDEN_PARAMETROS_FICHA.flatMap((codigo) => {
    const parametro = parametroPorCodigo.get(codigo);
    return parametro ? [{ ...parametro, codigo }] : [];
  });
  const codigosFaltantes = ORDEN_PARAMETROS_FICHA.filter((codigo) => !parametroPorCodigo.has(codigo));
  const porFecha = new Map(jornadas.map((jornada) => [fechaCivil(jornada.fecha), jornada]));
  const dias = periodo.fechas.map((date) => {
    const fecha = fechaCivil(date);
    const jornada = porFecha.get(fecha);
    const muestras = serializarMuestras(jornada?.muestras ?? []);
    const fa = new Set(muestras.filter(({ flujoAbierto }) => flujoAbierto === true).map(({ hora }) => hora));
    return { muestras, metadata: {
      fecha, responsable: jornada?.responsable ?? null,
      tieneJornada: jornada !== undefined,
      tieneRegistro: fa.size > 0 || muestras.some(({ mediciones }) => mediciones.length > 0),
      horasFlujoAbierto: HORAS.filter((hora) => fa.has(hora)),
    } };
  });
  const sistemas = calcularSemana(dias.map(({ metadata, muestras }) => ({ fecha: metadata.fecha, muestras })))
    .map(({ sistema, parametros }) => ({ sistema, parametros: ordenarParametrosFicha(parametros) }));
  return { ok: true as const, data: {
    centro, lunes: fechaCivil(periodo.lunes), domingo: fechaCivil(periodo.domingo),
    anterior: periodo.anterior, siguiente: periodo.siguiente, fechas: dias.map(({ metadata }) => metadata.fecha),
    sistemas, dias: dias.map(({ metadata }) => metadata), catalogo, codigosFaltantes,
  } };
}

export type JornadaParametrosDia = Awaited<ReturnType<typeof queryJornadaParametros>>;
export type FichaCrianzaSemanal = Extract<Awaited<ReturnType<typeof queryFichaCrianzaSemanal>>, { ok: true }>["data"];

const coherentRead = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead };

async function leer<Input, Output>(
  db: ParametrosDatabase, parsed: Validation<Input>, read: (tx: Reader, input: Input) => Promise<Output>,
): Promise<Output | ParametrosFailure> {
  if (!parsed.ok) return parsed;
  try {
    return await db.$transaction((tx) => read(tx, parsed.data), coherentRead);
  } catch {
    return failure("UNAVAILABLE", "No se pudieron consultar los parámetros rutinarios.");
  }
}

export function getJornadaParametros(db: ParametrosDatabase, fecha: unknown = hoySantiago()) {
  return leer(db, validateFecha(fecha), async (tx, date) => {
    const centro = await resolverSantaJuana(tx);
    return centro ? { ok: true as const, data: await queryJornadaParametros(tx, centro, date) } : centroNoEncontrado();
  });
}

export function getFichaCrianzaSemanal(db: ParametrosDatabase, fecha: unknown = hoySantiago()) {
  return leer(db, validateSemana(fecha), queryFichaCrianzaSemanal);
}
