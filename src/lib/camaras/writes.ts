import type { Camara, IncidenciaCamara, Prisma } from "@/generated/prisma/client";
import type { CamarasDatabase } from "./queries";
import {
  camaraFailure, camaraUnavailable, claveNombreCamara,
  type ActualizarNotaCamaraInput, type ActualizarNotaCentroCamarasInput, type CamaraFailure,
  type CambiarEstadoActivoCamaraInput, type CambiarEstadoCamaraInput, type CrearCamaraInput, type EditarCamaraInput,
} from "./validation";

type Tx = Prisma.TransactionClient;
export type CamaraActor = { email: string };
export type CamaraWriteResult = { ok: true; changed: boolean; id: string } | CamaraFailure;

type Centro = { id: string; activa: boolean; notaCamaras: string | null };
type CamaraCatalogo = Pick<Camara, "id" | "pisciculturaId" | "nombre" | "orden" | "activa" | "nota">;

const exito = (id: string, changed: boolean): CamaraWriteResult => ({ ok: true, changed, id });
const sinCentro = () => camaraFailure("NOT_FOUND", "La piscicultura no existe.", "pisciculturaId");
const sinCamara = () => camaraFailure("NOT_FOUND", "La cámara no existe.", "camaraId");
const centroInactivo = () => camaraFailure("INACTIVE_CENTER", "La piscicultura está inactiva.", "pisciculturaId");
const camaraInactiva = () => camaraFailure("INACTIVE_CAMERA", "La cámara está inactiva.", "camaraId");
const duplicado = () => camaraFailure("DUPLICATE", "Ya existe una cámara con ese nombre en la piscicultura.", "nombre");
const conflicto = () => camaraFailure("CONFLICT", "Los datos cambiaron. Recarga la vista y vuelve a intentarlo.");

class ColisionCamara extends Error {
  constructor(readonly resultado: CamaraFailure) {
    super(resultado.message);
  }
}

function codigoDb(error: unknown, codigo: string) {
  return typeof error === "object" && error !== null && "code" in error && error.code === codigo;
}

function violacionUnicidad(error: unknown) {
  return codigoDb(error, "P2002") || codigoDb(error, "23505")
    || (codigoDb(error, "P2010") && typeof error === "object" && error !== null
      && "meta" in error && codigoDb(error.meta, "23505"));
}

async function conUnicidad<T>(mutacion: PromiseLike<T>, failure: () => CamaraFailure) {
  try {
    return await mutacion;
  } catch (error) {
    // Traducir solo la mutación esperada, no un error de unicidad de la auditoría.
    if (violacionUnicidad(error)) throw new ColisionCamara(failure());
    throw error;
  }
}

async function transact(db: CamarasDatabase, work: (tx: Tx) => Promise<CamaraWriteResult>): Promise<CamaraWriteResult> {
  try {
    return await db.$transaction(work, { isolationLevel: "ReadCommitted" });
  } catch (error) {
    if (error instanceof ColisionCamara) return error.resultado;
    if (codigoDb(error, "P2034")) return conflicto();
    return camaraUnavailable();
  }
}

async function lockCentro(tx: Tx, id: string) {
  const [centro] = await tx.$queryRaw<Centro[]>`
    SELECT id, activa, nota_camaras AS "notaCamaras" FROM piscicultura WHERE id = ${id}::uuid FOR UPDATE`;
  return centro;
}

async function lockCamara(tx: Tx, id: string) {
  // La primera consulta solo localiza al centro. Todas las escrituras toman
  // centro → cámara y vuelven a comprobar la relación y actividad bajo lock.
  const ref = await tx.camara.findUnique({ where: { id }, select: { pisciculturaId: true } });
  if (!ref) return sinCamara();
  const centro = await lockCentro(tx, ref.pisciculturaId);
  if (!centro) return sinCentro();
  const [camara] = await tx.$queryRaw<CamaraCatalogo[]>`
    SELECT id, piscicultura_id AS "pisciculturaId", nombre, orden, activa, nota
    FROM camara WHERE id = ${id}::uuid FOR UPDATE`;
  if (!camara) return sinCamara();
  if (camara.pisciculturaId !== centro.id) return conflicto();
  return { ok: true as const, centro, camara };
}

async function lockCamaraOperativa(tx: Tx, id: string) {
  const locked = await lockCamara(tx, id);
  if (!locked.ok) return locked;
  if (!locked.centro.activa) return centroInactivo();
  if (!locked.camara.activa) return camaraInactiva();
  return locked;
}

function snapshotCamara({ pisciculturaId, nombre, orden, activa, nota }: CamaraCatalogo) {
  return { pisciculturaId, nombre, orden, activa, nota };
}

function snapshotIncidencia({ camaraId, tipo, inicio, fin, observacion }: IncidenciaCamara) {
  return { camaraId, tipo, inicio: inicio.toISOString(), fin: fin?.toISOString() ?? null, observacion };
}

async function auditar(
  tx: Tx, actor: CamaraActor, modulo: "configuracion" | "camaras",
  entidad: "camara" | "incidencia_camara" | "piscicultura", entidadId: string,
  accion: "CREATE" | "UPDATE" | "ACTIVATE" | "DEACTIVATE" | "CLOSE",
  despues: Prisma.InputJsonObject, antes?: Prisma.InputJsonObject,
) {
  await tx.auditoria.create({ data: { actorEmail: actor.email, modulo, entidad, entidadId, accion, antes, despues } });
}

async function existeNombre(tx: Tx, pisciculturaId: string, nombre: string, excepto?: string) {
  // El lock exclusivo del centro abarca todas las mutaciones que pueden crear
  // un duplicado normalizado; el UNIQUE existente cubre también el nombre exacto.
  const filas = await tx.camara.findMany({ where: { pisciculturaId }, select: { id: true, nombre: true } });
  const clave = claveNombreCamara(nombre);
  return filas.some((fila) => fila.id !== excepto && claveNombreCamara(fila.nombre) === clave);
}

function incidenciaAbierta(tx: Tx, camaraId: string) {
  return tx.incidenciaCamara.findFirst({ where: { camaraId, fin: null } });
}

function fechaCierre(incidencia: IncidenciaCamara, now: number) {
  return new Date(Math.max(now, incidencia.inicio.getTime() + 1));
}

async function cerrarIncidencia(tx: Tx, antes: IncidenciaCamara, fin: Date, actor: CamaraActor) {
  const despues = await tx.incidenciaCamara.update({ where: { id: antes.id }, data: { fin } });
  await auditar(tx, actor, "camaras", "incidencia_camara", despues.id, "CLOSE",
    snapshotIncidencia(despues), snapshotIncidencia(antes));
}

// Los servicios reciben la salida validada de validation.ts y un actor autorizado.
export function createCamara(db: CamarasDatabase, input: CrearCamaraInput, actor: CamaraActor) {
  return transact(db, async (tx) => {
    const { pisciculturaId, nombre, orden, nota } = input;
    const centro = await lockCentro(tx, pisciculturaId);
    if (!centro) return sinCentro();
    if (!centro.activa) return centroInactivo();
    if (await existeNombre(tx, centro.id, nombre)) return duplicado();
    const camara = await conUnicidad(tx.camara.create({
      data: { pisciculturaId: centro.id, nombre, orden, nota: nota ?? null },
    }), duplicado);
    await auditar(tx, actor, "configuracion", "camara", camara.id, "CREATE", snapshotCamara(camara));
    return exito(camara.id, true);
  });
}

export function updateCamara(db: CamarasDatabase, input: EditarCamaraInput, actor: CamaraActor) {
  return transact(db, async (tx) => {
    const { camaraId, nombre, orden, nota } = input;
    const locked = await lockCamara(tx, camaraId);
    if (!locked.ok) return locked;
    const { camara: antes, centro } = locked;
    const notaFinal = nota === undefined ? antes.nota : nota;
    if (antes.nombre === nombre && antes.orden === orden && antes.nota === notaFinal) return exito(antes.id, false);
    if (await existeNombre(tx, centro.id, nombre, antes.id)) return duplicado();
    const despues = await conUnicidad(tx.camara.update({
      where: { id: antes.id }, data: { nombre, orden, nota: notaFinal },
    }), duplicado);
    await auditar(tx, actor, "configuracion", "camara", antes.id, "UPDATE", snapshotCamara(despues), snapshotCamara(antes));
    return exito(antes.id, true);
  });
}

export function toggleCamaraActiva(db: CamarasDatabase, input: CambiarEstadoActivoCamaraInput, actor: CamaraActor) {
  return transact(db, async (tx) => {
    const locked = await lockCamara(tx, input.camaraId);
    if (!locked.ok) return locked;
    const { camara: antes, centro } = locked;
    const { activa } = input;
    if (antes.activa === activa) return exito(antes.id, false);
    if (activa && !centro.activa) return centroInactivo();
    if (!activa) {
      const incidencia = await incidenciaAbierta(tx, antes.id);
      if (incidencia) await cerrarIncidencia(tx, incidencia, fechaCierre(incidencia, Date.now()), actor);
    }
    const despues = await tx.camara.update({ where: { id: antes.id }, data: { activa } });
    await auditar(tx, actor, "configuracion", "camara", antes.id, activa ? "ACTIVATE" : "DEACTIVATE",
      snapshotCamara(despues), snapshotCamara(antes));
    return exito(antes.id, true);
  });
}

export function cambiarEstadoCamara(db: CamarasDatabase, input: CambiarEstadoCamaraInput, actor: CamaraActor) {
  return transact(db, async (tx) => {
    const { camaraId, estado, observacion } = input;
    const locked = await lockCamaraOperativa(tx, camaraId);
    if (!locked.ok) return locked;
    const abierta = await incidenciaAbierta(tx, locked.camara.id);
    if (estado === (abierta?.tipo ?? "OK")) {
      if (!abierta || observacion === undefined || observacion === abierta.observacion) return exito(camaraId, false);
      const despues = await tx.incidenciaCamara.update({ where: { id: abierta.id }, data: { observacion } });
      await auditar(tx, actor, "camaras", "incidencia_camara", abierta.id, "UPDATE",
        snapshotIncidencia(despues), snapshotIncidencia(abierta));
      return exito(camaraId, true);
    }
    const now = Date.now();
    const inicio = abierta ? fechaCierre(abierta, now) : new Date(now);
    if (abierta) await cerrarIncidencia(tx, abierta, inicio, actor);
    if (estado !== "OK") {
      const creada = await conUnicidad(tx.incidenciaCamara.create({
        data: { camaraId, tipo: estado, inicio, observacion: observacion ?? null },
      }), conflicto);
      await auditar(tx, actor, "camaras", "incidencia_camara", creada.id, "CREATE", snapshotIncidencia(creada));
    }
    return exito(camaraId, true);
  });
}

export function actualizarNotaCamara(db: CamarasDatabase, input: ActualizarNotaCamaraInput, actor: CamaraActor) {
  return transact(db, async (tx) => {
    const locked = await lockCamaraOperativa(tx, input.camaraId);
    if (!locked.ok) return locked;
    const { camara: antes } = locked;
    const { nota } = input;
    if (nota === undefined || nota === antes.nota) return exito(antes.id, false);
    const despues = await tx.camara.update({ where: { id: antes.id }, data: { nota } });
    await auditar(tx, actor, "camaras", "camara", antes.id, "UPDATE", snapshotCamara(despues), snapshotCamara(antes));
    return exito(antes.id, true);
  });
}

export function actualizarNotaCentroCamaras(db: CamarasDatabase, input: ActualizarNotaCentroCamarasInput, actor: CamaraActor) {
  return transact(db, async (tx) => {
    const antes = await lockCentro(tx, input.pisciculturaId);
    if (!antes) return sinCentro();
    if (!antes.activa) return centroInactivo();
    const { notaCamaras } = input;
    if (notaCamaras === undefined || notaCamaras === antes.notaCamaras) return exito(antes.id, false);
    const despues = await tx.piscicultura.update({ where: { id: antes.id }, data: { notaCamaras } });
    await auditar(tx, actor, "camaras", "piscicultura", antes.id, "UPDATE",
      { notaCamaras: despues.notaCamaras }, { notaCamaras: antes.notaCamaras });
    return exito(antes.id, true);
  });
}
