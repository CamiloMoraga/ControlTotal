import { Prisma } from "@/generated/prisma/client";
import { leerReporteResponsables, REPORTE_CAMPOS_DETALLE } from "./constants";
import {
  reporteCabeceraSelect, reporteDetalleSelect, reporteHoras, serializarReporteCabecera, serializarReporteDetalle,
  type ReporteCabeceraRow, type ReporteDatabase, type ReporteDetalleRow,
} from "./queries";
import {
  reporteFailure, reporteUnavailable, type ReporteCabeceraInput, type ReporteDetalleInput, type ReporteFailure,
} from "./validation";
import { computeVentanaReporteSantiago, reporteFechaToPrisma, reporteHoraToPrisma, ReporteVentanaError } from "./window";

type Tx = Prisma.TransactionClient;
export type ReporteActor = { id: string; email: string };
type RevisionInput = Pick<ReporteCabeceraInput, "fechaEmision" | "expectedUpdatedAt">;
type WriteSuccess = { ok: true; changed: boolean; updatedAt: string };
export type ReporteCabeceraWriteResult =
  | (WriteSuccess & { cabecera: ReturnType<typeof serializarReporteCabecera> }) | ReporteFailure;
export type ReporteDetalleWriteResult =
  | (WriteSuccess & { detalle: ReturnType<typeof serializarReporteDetalle> }) | ReporteFailure;

function conflicto() {
  return reporteFailure("CONFLICT", "El reporte cambió. Recárgalo antes de volver a guardar.", "expectedUpdatedAt");
}

async function lockCabecera(tx: Tx, fechaEmision: string) {
  // El lock por fecha serializa cabecera y todos sus detalles, no solo el campo del patch.
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM reporte_unificado WHERE fecha_emision = ${fechaEmision}::date FOR UPDATE`;
  return row ? tx.reporteUnificado.findUnique({ where: { id: row.id }, select: reporteCabeceraSelect }) : null;
}

async function transact<T>(
  db: ReporteDatabase,
  input: RevisionInput,
  work: (tx: Tx, actual: ReporteCabeceraRow | null, fechaDb: Date) => Promise<T | ReporteFailure>,
): Promise<T | ReporteFailure> {
  try {
    const fechaDb = reporteFechaToPrisma(input.fechaEmision);
    return await db.$transaction(async (tx) => {
      const actual = await lockCabecera(tx, input.fechaEmision);
      if ((actual?.updatedAt.toISOString() ?? null) !== input.expectedUpdatedAt) return conflicto();
      return work(tx, actual, fechaDb);
    }, { isolationLevel: "ReadCommitted" });
  } catch (error) {
    if (error instanceof ReporteVentanaError) return reporteFailure("INVALID_WINDOW", error.message, error.field);
    // Cuando no hay fila aún, la restricción UNIQUE arbitra dos altas. No reintentar
    // contra una revisión que el usuario no ha visto.
    if (error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === "P2002" || error.code === "P2034")) return conflicto();
    return reporteUnavailable();
  }
}

function siguienteRevision(actual: ReporteCabeceraRow | null) {
  return new Date(Math.max(Date.now(), actual ? actual.updatedAt.getTime() + 1 : 0));
}

function snapshotCabecera(row: ReporteCabeceraRow, fechaEmision: string) {
  return { fechaEmision, ...reporteHoras(row), responsables: row.responsables };
}

function snapshotDetalle(row: ReporteDetalleRow, fechaEmision: string) {
  return { fechaEmision, reporteId: row.reporteId, ...serializarReporteDetalle(row.pisciculturaId, row) };
}

async function audit(
  tx: Tx, actor: ReporteActor, entidad: "reporte_unificado" | "reporte_unificado_piscicultura", entidadId: string,
  despues: Prisma.InputJsonObject, antes?: Prisma.InputJsonObject,
) {
  await tx.auditoria.create({ data: {
    actorEmail: actor.email, modulo: "reportes", entidad, entidadId,
    accion: antes ? "UPDATE" : "CREATE", antes, despues,
  } });
}

function resolverResponsables(actuales: string[], patch: ReporteCabeceraInput["patch"]["responsables"]) {
  if (patch === undefined) return actuales;
  const anteriores = leerReporteResponsables(actuales);
  if (patch.every((nombre, index) => anteriores[index].trim() === nombre)) return actuales;
  return patch.some(Boolean) ? patch : [];
}

async function crearCabecera(
  tx: Tx, actor: ReporteActor, fechaEmision: Date,
  ventana: ReturnType<typeof computeVentanaReporteSantiago>, responsables: string[],
) {
  const row = await tx.reporteUnificado.create({
    data: {
      fechaEmision, horaInicio: reporteHoraToPrisma(ventana.horaInicio), horaFin: reporteHoraToPrisma(ventana.horaFin),
      responsables, updatedAt: siguienteRevision(null),
    },
    select: reporteCabeceraSelect,
  });
  await audit(tx, actor, "reporte_unificado", row.id, snapshotCabecera(row, ventana.fechaEmision));
  return row;
}

// Estos servicios reciben la entrada normalizada por validation.ts, nunca datos de transporte.
export function upsertReporteCabecera(
  db: ReporteDatabase, input: ReporteCabeceraInput, actor: ReporteActor,
): Promise<ReporteCabeceraWriteResult> {
  return transact<Exclude<ReporteCabeceraWriteResult, ReporteFailure>>(db, input, async (tx, actual, fechaDb) => {
    const { fechaEmision, patch } = input;
    const horas = reporteHoras(actual);
    const ventana = computeVentanaReporteSantiago({
      fechaEmision, horaInicio: patch.horaInicio ?? horas.horaInicio, horaFin: patch.horaFin ?? horas.horaFin,
    });
    const anteriores = actual?.responsables ?? [];
    const responsables = resolverResponsables(anteriores, patch.responsables);
    const cambianResponsables = responsables !== anteriores;
    const cambiaInicio = horas.horaInicio !== ventana.horaInicio;
    const cambiaFin = horas.horaFin !== ventana.horaFin;
    const changed = !actual || cambianResponsables || cambiaInicio || cambiaFin;
    let row = actual;
    if (!actual) {
      row = await crearCabecera(tx, actor, fechaDb, ventana, responsables);
    } else if (changed) {
      row = await tx.reporteUnificado.update({
        where: { id: actual.id },
        data: {
          ...(cambiaInicio ? { horaInicio: reporteHoraToPrisma(ventana.horaInicio) } : {}),
          ...(cambiaFin ? { horaFin: reporteHoraToPrisma(ventana.horaFin) } : {}),
          ...(cambianResponsables ? { responsables } : {}),
          updatedAt: siguienteRevision(actual),
        },
        select: reporteCabeceraSelect,
      });
      await audit(tx, actor, "reporte_unificado", row.id, snapshotCabecera(row, fechaEmision), snapshotCabecera(actual, fechaEmision));
    }
    if (!row) throw new Error("Falta la cabecera del reporte.");
    return { ok: true, changed, updatedAt: row.updatedAt.toISOString(), cabecera: serializarReporteCabecera(row, ventana) };
  });
}

export function upsertReportePiscicultura(
  db: ReporteDatabase, input: ReporteDetalleInput, actor: ReporteActor,
): Promise<ReporteDetalleWriteResult> {
  return transact<Exclude<ReporteDetalleWriteResult, ReporteFailure>>(db, input, async (tx, actual, fechaDb) => {
    const { fechaEmision, pisciculturaId, patch } = input;
    const ventana = computeVentanaReporteSantiago({ fechaEmision, ...reporteHoras(actual) });
    const [centro] = await tx.$queryRaw<{ activa: boolean }[]>`
      SELECT activa FROM piscicultura WHERE id = ${pisciculturaId}::uuid FOR SHARE`;
    if (!centro) return reporteFailure("NOT_FOUND", "La piscicultura no existe.", "pisciculturaId");
    const previo = actual ? await tx.reporteUnificadoPiscicultura.findUnique({
      where: { reporteId_pisciculturaId: { reporteId: actual.id, pisciculturaId } },
      select: reporteDetalleSelect,
    }) : null;
    if (!previo && !centro.activa) {
      return reporteFailure("INACTIVE_CENTER", "No se puede crear un detalle para una piscicultura inactiva.", "pisciculturaId");
    }

    const cambios: ReporteDetalleInput["patch"] = {};
    for (const campo of REPORTE_CAMPOS_DETALLE) {
      const valor = patch[campo];
      const anterior = previo?.[campo] ?? null;
      if (valor !== undefined && valor !== anterior) cambios[campo] = valor;
    }
    if (actual && previo && Object.keys(cambios).length === 0) {
      return {
        ok: true, changed: false, updatedAt: actual.updatedAt.toISOString(),
        detalle: serializarReporteDetalle(pisciculturaId, previo),
      };
    }

    const cabecera = actual ?? await crearCabecera(tx, actor, fechaDb, ventana, []);
    const revision = actual ? siguienteRevision(actual) : cabecera.updatedAt;
    const row = previo
      ? await tx.reporteUnificadoPiscicultura.update({
        where: { id: previo.id }, data: { ...cambios, updatedAt: revision }, select: reporteDetalleSelect,
      })
      : await tx.reporteUnificadoPiscicultura.create({
        data: { ...cambios, reporteId: cabecera.id, pisciculturaId, updatedAt: revision }, select: reporteDetalleSelect,
      });
    if (actual) {
      // La revisión de cabecera es global. Este bump no es una edición funcional de cabecera.
      await tx.reporteUnificado.update({ where: { id: actual.id }, data: { updatedAt: revision }, select: { id: true } });
    }
    await audit(tx, actor, "reporte_unificado_piscicultura", row.id, snapshotDetalle(row, fechaEmision),
      previo ? snapshotDetalle(previo, fechaEmision) : undefined);
    return { ok: true, changed: true, updatedAt: revision.toISOString(), detalle: serializarReporteDetalle(pisciculturaId, row) };
  });
}
