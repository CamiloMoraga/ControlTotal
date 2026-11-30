import { z } from "zod";
import {
  CATALOGO_ESTANQUES, CODIGOS, DERIVADOS_DE_FRY, ESTANQUE_CANONICO, FRY_ESTANQUE_MAX_LENGTH, FRY_SENSORES, HORAS,
  SISTEMAS, codigosPorSistema, configuracionPredeterminada, type ConfiguracionParametros, type SistemaEstanques,
} from "./constants";
import { fechaCivilSchema, semanaCivil } from "./dates";

type Field = "form" | "fecha" | "expectedUpdatedAt" | "responsable" | "configuracion"
  | "sistema" | "hora" | "flujoAbierto" | "mediciones";
export type ParametrosFailure = {
  ok: false;
  code: "INVALID_INPUT" | "NOT_FOUND" | "INACTIVE_CENTER" | "INVALID_REFERENCE" | "CONFLICT" | "UNAVAILABLE";
  message: string;
  field?: Field;
};
export type Validation<T> = { ok: true; data: T } | ParametrosFailure;

export function failure(code: ParametrosFailure["code"], message: string, field?: Field): ParametrosFailure {
  return { ok: false, code, message, ...(field ? { field } : {}) };
}

const mensajes: Record<Field, string> = {
  form: "Datos de parámetros rutinarios inválidos.",
  fecha: "Ingresa una fecha válida en formato YYYY-MM-DD.",
  expectedUpdatedAt: "Indica null para crear o la revisión ISO exacta de la jornada.",
  responsable: "Usa texto válido de hasta 120 caracteres.",
  configuracion: "Indica los cinco sensores fijos de Fry, sus estanques y selecciones del catálogo sin duplicados.",
  sistema: "Selecciona un sistema válido.",
  hora: "Selecciona un horario programado.",
  flujoAbierto: "Solo Ongrowing admite flujo abierto activo.",
  mediciones: "Revisa los parámetros, puntos y decimales de las mediciones.",
};

function invalid(field: Field, message = mensajes[field]) {
  return failure("INVALID_INPUT", message, field);
}

function esPlainObject(value: unknown) {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// Acepta sólo dígitos decimales de hasta seis posiciones antes de normalizar.
export function normalizarEstanque(value: unknown): string | undefined {
  const text = typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
  if (!/^\d{1,6}$/.test(text)) return undefined;
  const canonico = String(Number(text));
  return ESTANQUE_CANONICO.test(canonico) ? canonico : undefined;
}

export function normalizarSensor(value: unknown): string | undefined {
  const text = typeof value === "string" ? value.trim() : "";
  return /^[a-zA-Z0-9]{1,20}$/.test(text) ? text.toUpperCase() : undefined;
}

function normalizado<T>(parse: (value: unknown) => T | undefined, message: string) {
  return z.unknown().transform((value, ctx) => {
    const parsed = parse(value);
    if (parsed !== undefined) return parsed;
    ctx.addIssue({ code: "custom", message });
    return z.NEVER;
  });
}

function puntos(max: number, normalizar: (value: unknown) => string | undefined, order?: (a: string, b: string) => number) {
  return z.array(normalizado(normalizar, "Punto inválido.")).max(max)
    .refine((items) => new Set(items).size === items.length, "No repitas puntos normalizados.")
    .transform((items) => items.sort(order));
}

const estanquesSchema = puntos(50, normalizarEstanque, (a, b) => Number(a) - Number(b));
const sensoresSchema = puntos(30, normalizarSensor);
const configuracion441Schema = z.strictObject({
  frySensores: sensoresSchema,
  ongrowingEstanques: estanquesSchema,
  smolt1Estanques: estanquesSchema,
  smolt2Estanques: estanquesSchema,
});

function estanquesDelSistema(sistema: SistemaEstanques) {
  const catalogo = CATALOGO_ESTANQUES[sistema];
  return estanquesSchema.refine((items) => items.every((item) => catalogo.includes(item)), "Selecciona estanques del catálogo del sistema.");
}

const etiquetaEstanque = z.string().trim().max(FRY_ESTANQUE_MAX_LENGTH).refine((text) => !text.includes("\0"));
export const fryEstanquesSchema = z.strictObject({
  F1: etiquetaEstanque, F2: etiquetaEstanque, F3: etiquetaEstanque, F4: etiquetaEstanque, F5: etiquetaEstanque,
});

export const configuracionSchema = z.strictObject({
  frySensores: sensoresSchema.refine((items) => items.length === FRY_SENSORES.length
    && FRY_SENSORES.every((sensor, index) => sensor === items[index]), "Usa los sensores fijos F1 a F5.")
    .transform(() => [...FRY_SENSORES]),
  fryEstanques: fryEstanquesSchema,
  ongrowingEstanques: estanquesDelSistema("ONGROWING"),
  smolt1Estanques: estanquesDelSistema("SMOLT_1"),
  smolt2Estanques: estanquesDelSistema("SMOLT_2"),
});

export function parseConfiguracion(value: unknown): Validation<ConfiguracionParametros> {
  const result = configuracionSchema.safeParse(value);
  return result.success ? { ok: true, data: result.data } : invalid("configuracion");
}

// Compatibilidad solo para snapshots persistidos: valida el contrato anterior
// completo antes de adaptarlo, sin perder las selecciones aún permitidas.
export function parseConfiguracionPersistida(value: unknown): Validation<ConfiguracionParametros> {
  const actual = parseConfiguracion(value);
  if (actual.ok) return actual;
  const legado = configuracion441Schema.safeParse(value);
  if (!legado.success) return actual;
  return { ok: true, data: {
    ...configuracionPredeterminada(),
    ongrowingEstanques: legado.data.ongrowingEstanques.filter((item) => CATALOGO_ESTANQUES.ONGROWING.includes(item)),
    smolt1Estanques: legado.data.smolt1Estanques.filter((item) => CATALOGO_ESTANQUES.SMOLT_1.includes(item)),
    smolt2Estanques: legado.data.smolt2Estanques.filter((item) => CATALOGO_ESTANQUES.SMOLT_2.includes(item)),
  } };
}

// Decimal(12,4) exacto en texto canónico; undefined = inválido, null = borrar/ausente.
export function parseValor(value: unknown): string | null | undefined {
  if (value === null) return null;
  const text = typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : undefined;
  if (text === "") return null;
  const match = text === undefined ? null : /^([+-]?)(?:(\d+)(?:[.,](\d{1,4}))?|[.,](\d{1,4}))$/.exec(text);
  if (!match) return undefined;
  const entero = (match[2] ?? "0").replace(/^0+(?=\d)/, "");
  if (entero.length > 8) return undefined;
  const decimal = (match[3] ?? match[4] ?? "").replace(/0+$/, "");
  const signo = match[1] === "-" && (entero !== "0" || decimal) ? "-" : "";
  return `${signo}${entero}${decimal ? `.${decimal}` : ""}`;
}

export { fechaCivilSchema };
export const semanaCivilSchema = fechaCivilSchema.transform(semanaCivil);

export function validateFecha(value: unknown): Validation<Date> {
  const parsed = fechaCivilSchema.safeParse(value);
  return parsed.success ? { ok: true, data: parsed.data } : invalid("fecha");
}

export function validateSemana(value: unknown): Validation<ReturnType<typeof semanaCivil>> {
  const parsed = semanaCivilSchema.safeParse(value);
  return parsed.success ? { ok: true, data: parsed.data } : invalid("fecha");
}

export const responsableSchema = z.string().trim().max(120).refine((text) => !text.includes("\0"))
  .transform((text) => text || null).nullable().optional();

const jornadaFields = {
  fecha: fechaCivilSchema,
  expectedUpdatedAt: z.iso.datetime({ precision: 3 }).refine((value) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString() === value;
  }).nullable(),
  configuracion: configuracionSchema.optional(),
};

export const jornadaMetaSchema = z.strictObject({ ...jornadaFields, responsable: responsableSchema });
const medicionSchema = z.strictObject({
  codigo: z.enum(CODIGOS),
  punto: z.string().refine((punto) => punto.trim().length > 0 && !punto.includes("\0")),
  valor: normalizado(parseValor, "Usa un decimal de hasta ocho enteros y cuatro decimales."),
});

export const muestraSchema = z.strictObject({
  ...jornadaFields,
  sistema: z.enum(SISTEMAS),
  hora: z.enum(HORAS),
  flujoAbierto: z.boolean().nullable().optional(),
  mediciones: z.array(medicionSchema).max(256),
}).superRefine(({ sistema, flujoAbierto, mediciones }, ctx) => {
  if (flujoAbierto === true && sistema !== "ONGROWING") {
    ctx.addIssue({ code: "custom", path: ["flujoAbierto"], message: mensajes.flujoAbierto });
    return;
  }
  const keys = new Set<string>();
  for (const { codigo, punto, valor } of mediciones) {
    const key = `${codigo}:${punto}`;
    const message = !codigosPorSistema(sistema).includes(codigo) ? "Selecciona un parámetro válido para el sistema."
      : flujoAbierto === true && valor !== null && DERIVADOS_DE_FRY.some((code) => code === codigo)
        ? "Con flujo abierto, temperatura, pH y salinidad se derivan de Fry."
        : keys.has(key) ? "No repitas el mismo parámetro y punto." : null;
    if (message) {
      ctx.addIssue({ code: "custom", path: ["mediciones"], message });
      return;
    }
    keys.add(key);
  }
});

export type JornadaMetaInput = z.output<typeof jornadaMetaSchema>;
export type MedicionInput = z.output<typeof medicionSchema>;
export type MuestraInput = z.output<typeof muestraSchema>;

function validarFormulario<T>(schema: z.ZodType<T>, value: unknown): Validation<T> {
  if (!esPlainObject(value)) return invalid("form");
  const result = schema.safeParse(value);
  if (result.success) return { ok: true, data: result.data };
  if (result.error.issues.some(({ path }) => path.length === 0)) return invalid("form");
  const issue = result.error.issues[0];
  const field = issue.path[0] as Field;
  return invalid(field, field === "mediciones" && issue.code === "custom" ? issue.message : undefined);
}

export function validateJornadaMeta(value: unknown): Validation<JornadaMetaInput> {
  return validarFormulario(jornadaMetaSchema, value);
}

export function validateMuestra(value: unknown): Validation<MuestraInput> {
  return validarFormulario(muestraSchema, value);
}
