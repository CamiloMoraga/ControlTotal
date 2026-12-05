import { z } from "zod";
import { UUID_PATTERN } from "@/lib/event-catalogs/validation";
import { REPORTE_LIMITES, RESPONSABLES_MONITOREO } from "./constants";
import {
  computeVentanaReporteSantiago, esHoraReporte, fechaInicioReporte, ReporteVentanaError, resolverHoraReporte,
} from "./window";

export type ReporteErrorCode = "INVALID_INPUT" | "INVALID_WINDOW" | "CONFLICT" | "NOT_FOUND"
  | "INACTIVE_CENTER" | "UNAVAILABLE";
export type ReporteField = "fechaEmision" | "expectedUpdatedAt" | "pisciculturaId" | "patch"
  | "horaInicio" | "horaFin" | "responsables" | "cabana" | "tarde" | "noche" | "novedades";
export type ReporteFailure = { ok: false; code: ReporteErrorCode; message: string; field?: ReporteField };

export function reporteFailure(code: ReporteErrorCode, message: string, field?: ReporteField): ReporteFailure {
  return { ok: false, code, message, ...(field ? { field } : {}) };
}

export function reporteUnavailable(): ReporteFailure {
  return reporteFailure("UNAVAILABLE", "No se pudo guardar el reporte. Inténtalo nuevamente.");
}

const fechaEmisionSchema = z.iso.date({ error: "Indica una fecha válida en formato YYYY-MM-DD." })
  .refine((value) => value.length === 10 && value > "0001-01-01", "Indica una fecha de emisión válida que tenga un día anterior.");
const hora = z.string().refine(esHoraReporte, "Indica una hora válida en formato HH:mm.");

const revision = z.string()
  .refine((value) => {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString() === value;
  }, "Recarga el reporte para obtener una revisión válida.")
  .nullable();

// Rechazar controles y surrogates aislados antes del trim; solo novedades admite saltos.
const control = /[\p{Cc}\p{Cs}]/u;
const controlExceptoSaltos = /(?![\r\n])[\p{Cc}\p{Cs}]/u;
const responsable = z.string().refine((value) => !control.test(value), "Indica un nombre válido.")
  .trim().pipe(z.enum(["", ...RESPONSABLES_MONITOREO], {
    error: "Selecciona un responsable de la nómina o deja el campo vacío.",
  }));

function texto(max: number, controles = control) {
  return z.string().refine((value) => !controles.test(value), "El texto contiene un carácter no válido.")
    .trim().pipe(z.string().max(max, `Ingresa hasta ${max} caracteres.`))
    .transform((value) => value || null).nullable().optional();
}

const cabeceraPatch = z.strictObject({
  horaInicio: hora.optional(),
  horaFin: hora.optional(),
  responsables: z.tuple([responsable, responsable, responsable]).optional(),
});
const detallePatch = z.strictObject({
  cabana: texto(REPORTE_LIMITES.cabana),
  tarde: texto(REPORTE_LIMITES.tarde),
  noche: texto(REPORTE_LIMITES.noche),
  novedades: texto(REPORTE_LIMITES.novedades, controlExceptoSaltos),
});

function tieneCambios(patch: object) {
  return Object.values(patch).some((value) => value !== undefined);
}

const base = { fechaEmision: fechaEmisionSchema, expectedUpdatedAt: revision };
export const reporteCabeceraSchema = z.strictObject({
  ...base,
  patch: cabeceraPatch.refine(tieneCambios, "Indica al menos un campo de cabecera."),
});
export const reporteDetalleSchema = z.strictObject({
  ...base,
  pisciculturaId: z.string().length(36, "Selecciona una piscicultura válida.")
    .regex(UUID_PATTERN, "Selecciona una piscicultura válida.").toLowerCase(),
  patch: detallePatch.refine(tieneCambios, "Indica al menos un campo de detalle."),
});

export type ReporteCabeceraInput = z.output<typeof reporteCabeceraSchema>;
export type ReporteDetalleInput = z.output<typeof reporteDetalleSchema>;
type Validation<T> = { ok: true; data: T } | ReporteFailure;

function parse<T>(schema: z.ZodType<T>, input: unknown): Validation<T> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const issue = parsed.error.issues[0];
  const [root, subfield] = issue.path;
  const field = (root === "patch" ? subfield ?? root : root) as ReporteField | undefined;
  return reporteFailure("INVALID_INPUT", issue.code === "unrecognized_keys" || issue.code === "invalid_type"
    ? "Los datos del reporte no tienen el formato esperado." : issue.message, field);
}

export function validarReporteCabecera(input: unknown): Validation<ReporteCabeceraInput> {
  const result = parse(reporteCabeceraSchema, input);
  if (!result.ok) return result;
  const { fechaEmision, patch: { horaInicio, horaFin } } = result.data;
  try {
    if (horaInicio !== undefined && horaFin !== undefined) {
      computeVentanaReporteSantiago({ fechaEmision, horaInicio, horaFin });
    } else if (horaInicio !== undefined) {
      resolverHoraReporte(fechaInicioReporte(fechaEmision), horaInicio, "horaInicio");
    } else if (horaFin !== undefined) {
      resolverHoraReporte(fechaEmision, horaFin, "horaFin");
    }
  } catch (error) {
    if (!(error instanceof ReporteVentanaError)) throw error;
    return reporteFailure("INVALID_WINDOW", error.message, error.field);
  }
  return result;
}

export function validarReporteDetalle(input: unknown): Validation<ReporteDetalleInput> {
  return parse(reporteDetalleSchema, input);
}
