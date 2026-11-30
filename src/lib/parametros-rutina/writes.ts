import { isDeepStrictEqual } from "node:util";
import { Prisma } from "@/generated/prisma/client";
import {
  CODIGOS, DERIVADOS_DE_FRY, SANTA_JUANA, puntosConfigurados,
  type Codigo, type ConfiguracionParametros,
} from "./constants";
import { fechaCivil, horaPrisma } from "./dates";
import {
  centroNoEncontrado, queryJornadaParametros, resolverConfiguracion,
  type CentroRutina, type JornadaParametrosDia, type ParametrosDatabase,
} from "./queries";
import { failure, type JornadaMetaInput, type MuestraInput, type ParametrosFailure } from "./validation";

type Tx = Prisma.TransactionClient;
export type ParametrosWriteResult = {
  ok: true; changed: boolean; updatedAt: string; dia: JornadaParametrosDia;
} | ParametrosFailure;

class MutacionRechazada extends Error {
  constructor(readonly result: ParametrosFailure) { super(result.message); }
}

function abort(result: ParametrosFailure): never {
  throw new MutacionRechazada(result);
}

function conflicto() {
  return failure("CONFLICT", "La jornada cambió. Recarga el día antes de volver a guardar.", "expectedUpdatedAt");
}

async function contexto(tx: Tx, input: Pick<JornadaMetaInput, "fecha" | "expectedUpdatedAt">) {
  // FOR SHARE estabiliza la actividad del centro a lo largo de la mutación.
  const [centro] = await tx.$queryRaw<CentroRutina[]>`
    SELECT id, nombre, activa FROM piscicultura WHERE codigo = ${SANTA_JUANA} FOR SHARE`;
  if (!centro) abort(centroNoEncontrado());
  if (!centro.activa) abort(failure("INACTIVE_CENTER", "Santa Juana está inactiva. Solo se permite consultar el histórico."));

  const [actual] = await tx.$queryRaw<{ id: string; updatedAt: Date; responsable: string | null; configuracion: Prisma.JsonValue }[]>`
    SELECT id, updated_at AS "updatedAt", responsable, configuracion
    FROM jornada_parametros WHERE piscicultura_id = ${centro.id}::uuid AND fecha = ${fechaCivil(input.fecha)}::date
    FOR UPDATE`;
  if ((actual?.updatedAt.toISOString() ?? null) !== input.expectedUpdatedAt) abort(conflicto());
  return { centro, actual };
}

async function transact(
  db: ParametrosDatabase,
  input: Pick<JornadaMetaInput, "fecha" | "expectedUpdatedAt">,
  write: (tx: Tx, context: Awaited<ReturnType<typeof contexto>>) => Promise<boolean>,
): Promise<ParametrosWriteResult> {
  try {
    return await db.$transaction(async (tx) => {
      const context = await contexto(tx, input);
      const changed = await write(tx, context);
      const dia = await queryJornadaParametros(tx, context.centro, input.fecha);
      if (dia.updatedAt === null) throw new Error("Jornada rutinaria no disponible tras guardar.");
      return { ok: true, changed, updatedAt: dia.updatedAt, dia };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  } catch (error) {
    if (error instanceof MutacionRechazada) return error.result;
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002" || error.code === "P2034") return conflicto();
      if (error.code === "P2003") return failure("INVALID_REFERENCE", "Una referencia ya no es válida.");
    }
    return failure("UNAVAILABLE", "No se pudo guardar la jornada. Inténtalo nuevamente.");
  }
}

// El reloj puede repetirse o retroceder. La fila padre se mantiene bloqueada.
function siguienteRevision(actual: Date) {
  return new Date(Math.max(Date.now(), actual.getTime() + 1));
}

// Los servicios reciben las entradas normalizadas por validation.ts.
export function upsertJornadaMetaAndConfig(db: ParametrosDatabase, input: JornadaMetaInput): Promise<ParametrosWriteResult> {
  return transact(db, input, async (tx, { centro, actual }) => {
    if (!actual) {
      const configuracion = input.configuracion ?? (await resolverConfiguracion(tx, centro.id, input.fecha)).configuracion;
      await tx.jornadaParametros.create({ data: {
        pisciculturaId: centro.id, fecha: input.fecha, responsable: input.responsable ?? null, configuracion,
      }, select: { id: true } });
      return true;
    }
    const configuracion = input.configuracion;
    // Comparar el JSON crudo: el orden de claves no importa en JSONB, pero un
    // snapshot adaptado solo en lectura debe materializarse al guardarlo explícitamente.
    const configCambia = configuracion !== undefined && !isDeepStrictEqual(actual.configuracion, configuracion);
    const responsableCambia = input.responsable !== undefined && actual.responsable !== input.responsable;
    if (!responsableCambia && !configCambia) return false;
    await tx.jornadaParametros.update({ where: { id: actual.id }, data: {
      ...(responsableCambia ? { responsable: input.responsable } : {}),
      ...(configCambia ? { configuracion } : {}),
      updatedAt: siguienteRevision(actual.updatedAt),
    }, select: { id: true } });
    // Cambiar la configuración no elimina ni reescribe lecturas de puntos retirados.
    return true;
  });
}

const muestraSelect = {
  id: true, flujoAbierto: true,
  mediciones: { select: { id: true, parametroId: true, punto: true, valor: true, parametro: { select: { codigo: true } } } },
} satisfies Prisma.MuestraParametroSelect;
type MuestraPersistida = Prisma.MuestraParametroGetPayload<{ select: typeof muestraSelect }>;

function derivado(codigo: string) {
  return DERIVADOS_DE_FRY.some((code) => code === codigo);
}

async function planMuestra(tx: Tx, muestra: MuestraPersistida | null, input: MuestraInput, config: ConfiguracionParametros) {
  const flujoAbierto = input.sistema === "ONGROWING" && (input.flujoAbierto === undefined
    ? muestra?.flujoAbierto === true : input.flujoAbierto === true) ? true : null;
  const anteriores = muestra?.mediciones ?? [];
  const porPunto = new Map(anteriores.map((row) => [`${row.parametro.codigo}:${row.punto}`, row]));
  const borrar = new Set(flujoAbierto ? anteriores.filter((row) => derivado(row.parametro.codigo)).map(({ id }) => id) : []);
  const crear: { parametroId: string; punto: string; valor: string }[] = [];
  const editar: { id: string; valor: string }[] = [];

  const requiereCatalogo = input.mediciones.some(({ valor }) => valor !== null);
  const catalogo = requiereCatalogo ? await tx.$queryRaw<{ id: string; codigo: Codigo; activo: boolean }[]>`
    SELECT id, codigo, activo FROM parametro WHERE codigo IN (${Prisma.join(CODIGOS)}) ORDER BY codigo FOR SHARE` : [];
  const porCodigo = new Map(catalogo.map((row) => [row.codigo, row]));

  for (const { codigo, punto, valor } of input.mediciones) {
    const previo = porPunto.get(`${codigo}:${punto}`);
    if (valor === null) {
      if (previo) borrar.add(previo.id);
      continue;
    }
    if (flujoAbierto && derivado(codigo)) {
      abort(failure("INVALID_INPUT", "Con flujo abierto, temperatura, pH y salinidad se derivan de Fry.", "mediciones"));
    }
    if (previo?.valor.equals(valor)) continue;
    const parametro = porCodigo.get(codigo);
    if (!parametro?.activo) {
      abort(failure("INVALID_REFERENCE", "El parámetro no está disponible para registrar valores.", "mediciones"));
    }
    if (!puntosConfigurados(config, input.sistema, codigo).includes(punto)) {
      abort(failure("INVALID_INPUT", "Solo puedes registrar o editar valores en puntos activos.", "mediciones"));
    }
    if (previo) editar.push({ id: previo.id, valor });
    else crear.push({ parametroId: parametro.id, punto, valor });
  }

  const vacia = !flujoAbierto && anteriores.length - borrar.size + crear.length === 0;
  const changed = vacia ? !!muestra
    : !muestra || muestra.flujoAbierto !== flujoAbierto || borrar.size > 0 || crear.length > 0 || editar.length > 0;
  return { flujoAbierto, borrar: [...borrar], crear, editar, vacia, changed };
}

async function aplicarMuestra(
  tx: Tx, muestra: MuestraPersistida | null, clave: { jornadaId: string; sistema: MuestraInput["sistema"]; hora: Date },
  plan: Awaited<ReturnType<typeof planMuestra>>,
) {
  if (!plan.changed) return;
  if (plan.vacia) {
    if (muestra) await tx.muestraParametro.delete({ where: { id: muestra.id }, select: { id: true } });
    return;
  }
  const data = { flujoAbierto: plan.flujoAbierto };
  const { id: muestraId } = muestra
    ? await tx.muestraParametro.update({ where: { id: muestra.id }, data, select: { id: true } })
    : await tx.muestraParametro.create({ data: { ...clave, ...data }, select: { id: true } });
  if (plan.borrar.length) await tx.medicionParametro.deleteMany({ where: { muestraId, id: { in: plan.borrar } } });
  if (plan.crear.length) await tx.medicionParametro.createMany({ data: plan.crear.map((row) => ({ ...row, muestraId })) });
  for (const { id, valor } of plan.editar) {
    await tx.medicionParametro.update({ where: { id }, data: { valor }, select: { id: true } });
  }
}

export function saveMuestraParametros(db: ParametrosDatabase, input: MuestraInput): Promise<ParametrosWriteResult> {
  return transact(db, input, async (tx, { centro, actual }) => {
    if (actual && input.configuracion !== undefined) {
      abort(failure("INVALID_INPUT", "Modifica la configuración de una jornada existente desde su cabecera.", "configuracion"));
    }
    const configuracion = input.configuracion
      ?? (await resolverConfiguracion(tx, centro.id, input.fecha, actual?.configuracion)).configuracion;
    const hora = horaPrisma(input.hora);
    const muestra = actual ? await tx.muestraParametro.findUnique({
      where: { jornadaId_sistema_hora: { jornadaId: actual.id, sistema: input.sistema, hora } },
      select: muestraSelect,
    }) : null;
    const plan = await planMuestra(tx, muestra, input, configuracion);
    const jornada = actual ?? await tx.jornadaParametros.create({
      data: { pisciculturaId: centro.id, fecha: input.fecha, configuracion }, select: { id: true },
    });

    await aplicarMuestra(tx, muestra, { jornadaId: jornada.id, sistema: input.sistema, hora }, plan);
    if (actual && plan.changed) {
      await tx.jornadaParametros.update({ where: { id: actual.id }, data: {
        updatedAt: siguienteRevision(actual.updatedAt),
      }, select: { id: true } });
    }
    return !actual || plan.changed;
  });
}
