import { z } from "zod";
import { UUID_PATTERN } from "@/lib/event-catalogs/validation";
import { MAX_CONTENIDO_BITACORA_LENGTH, MAX_TURNO_BITACORA_LENGTH, type BitacoraCampo } from "./constants";
import { esFechaCivil } from "./dates";

export type BitacoraErrorCode = "INVALID_INPUT" | "NOT_FOUND" | "FORBIDDEN_SCOPE" | "INACTIVE_CENTER"
  | "CONFLICT" | "UNAVAILABLE";
export type BitacoraField = "pisciculturaId" | "fecha" | "expectedUpdatedAt" | "patch" | BitacoraCampo;
export type BitacoraFailure = { ok: false; code: BitacoraErrorCode; message: string; field?: BitacoraField };

export function bitacoraFailure(code: BitacoraErrorCode, message: string, field?: BitacoraField): BitacoraFailure {
  return { ok: false, code, message, ...(field ? { field } : {}) };
}

export function bitacoraUnavailable(): BitacoraFailure {
  return bitacoraFailure("UNAVAILABLE", "No se pudo guardar la bitácora. Inténtalo nuevamente.");
}

const revision = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || !esFechaCivil(value.slice(0, 10))) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
}, "Recarga la bitácora para obtener una revisión válida.").nullable();

// Validar antes del trim: un control en el borde tampoco debe pasar inadvertido.
const controlExceptoLF = /(?!\n)[\p{Cc}\p{Cs}]/u;

function texto(max: number) {
  return z.string().transform((value) => value.replace(/\r\n/g, "\n"))
    .refine((value) => !controlExceptoLF.test(value), "El texto contiene un carácter no válido.")
    .transform((value) => value.trim())
    .pipe(z.string().max(max, `Ingresa hasta ${max} caracteres.`))
    .transform((value) => value || null).nullable().optional();
}

export const saveBitacoraInputSchema = z.strictObject({
  pisciculturaId: z.string().length(36, "Selecciona una piscicultura válida.")
    .regex(UUID_PATTERN, "Selecciona una piscicultura válida.").toLowerCase(),
  fecha: z.string().refine(esFechaCivil, "Indica una fecha válida en formato YYYY-MM-DD."),
  expectedUpdatedAt: revision,
  patch: z.strictObject({
    cabana: texto(MAX_TURNO_BITACORA_LENGTH),
    tarde: texto(MAX_TURNO_BITACORA_LENGTH),
    noche: texto(MAX_TURNO_BITACORA_LENGTH),
    contenido: texto(MAX_CONTENIDO_BITACORA_LENGTH),
  }).refine((patch) => Object.values(patch).some((value) => value !== undefined), "Indica al menos un campo de la bitácora."),
});

export type SaveBitacoraInput = z.output<typeof saveBitacoraInputSchema>;

export function validarSaveBitacoraInput(input: unknown): { ok: true; data: SaveBitacoraInput } | BitacoraFailure {
  const parsed = saveBitacoraInputSchema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const issue = parsed.error.issues[0];
  const [root, subfield] = issue.path;
  const field = (root === "patch" ? subfield ?? root : root) as BitacoraField | undefined;
  return bitacoraFailure("INVALID_INPUT", issue.code === "unrecognized_keys" || issue.code === "invalid_type"
    ? "Los datos de la bitácora no tienen el formato esperado." : issue.message, field);
}
