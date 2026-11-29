import { UUID_PATTERN } from "@/lib/event-catalogs/validation";

export const EVENTO_TIPOS = ["Alarma", "Falla", "Incidencia"] as const;
export type EventoTipo = (typeof EVENTO_TIPOS)[number];
const EVENTO_ESTADOS = ["todos", "abierto", "finalizado"] as const;
export type EventoEstado = (typeof EVENTO_ESTADOS)[number];
export const EVENTO_LIMITS = {
  ocurrencias: 2147483647, personal: 200, observacion: 2000, valor: 120,
  estanque: 80, estanques: 50, page: 10000, pageSize: 100,
} as const;
export const EVENTO_PAGE_SIZE = 25;

export const EVENTO_REFERENCIAS = [
  "pisciculturaId", "parametroId", "categoriaId", "condicionId", "areaId", "motivoId", "submotivoId",
] as const;
export type EventoReferencia = (typeof EVENTO_REFERENCIAS)[number];
export type EventoInput = Record<Exclude<EventoReferencia, "pisciculturaId">, string | null> & {
  pisciculturaId: string;
  inicio: Date;
  fin: Date | null;
  tipo: EventoTipo;
  ocurrencias: number;
  personal: string | null;
  observacion: string | null;
  valor: string | null;
  estanques: string[];
};
export type EventoFilters = {
  desde?: Date;
  hasta?: Date;
  pisciculturaId?: string;
  estado?: EventoEstado;
  page: number;
  pageSize: number;
};
type Field = keyof EventoInput | keyof EventoFilters | "expectedUpdatedAt" | "id" | "form";
export type EventoFieldErrors = Partial<Record<Field, string>>;
type Validation<T> = { data: T; errors: EventoFieldErrors } | { data?: never; errors: EventoFieldErrors };

export function parseEventoId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return UUID_PATTERN.test(id) ? id.toLowerCase() : null;
}

const revisionIso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function validateExpectedUpdatedAt(form: unknown): Validation<{ expectedUpdatedAt: Date }> {
  const values = form instanceof FormData ? form.getAll("expectedUpdatedAt") : [];
  const [value] = values;
  if (values.length === 1 && typeof value === "string" && revisionIso.test(value)) {
    const expectedUpdatedAt = new Date(value);
    if (Number.isFinite(expectedUpdatedAt.getTime()) && expectedUpdatedAt.toISOString() === value) {
      return { data: { expectedUpdatedAt }, errors: {} };
    }
  }
  return { errors: { expectedUpdatedAt: "La revisión del evento falta o no es válida. Recarga el evento e inténtalo nuevamente." } };
}

export function validateEliminacionEvento(id: unknown, form: unknown): Validation<{ id: string; expectedUpdatedAt: Date }> {
  const eventoId = parseEventoId(id);
  if (!eventoId) return { errors: { id: "Identificador de evento inválido." } };
  if (!(form instanceof FormData)) return { errors: { form: "Formulario inválido." } };
  const revision = validateExpectedUpdatedAt(form);
  if (!revision.data) return { errors: revision.errors };
  return { data: { id: eventoId, ...revision.data }, errors: {} };
}

const datetime = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?(Z|[+-]\d\d:\d\d)?$/;
const santiagoOffset = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Santiago", timeZoneName: "longOffset",
});
const hourMs = 60 * 60 * 1000;

function santiagoOffsetAt(instant: number) {
  const text = santiagoOffset.formatToParts(instant).find((part) => part.type === "timeZoneName")?.value;
  if (text === "GMT") return 0;
  // Intl también representa offsets históricos con segundos.
  const offset = /^GMT([+-])(\d\d):(\d\d)(?::(\d\d))?$/.exec(text ?? "");
  if (!offset) return NaN;
  return (offset[1] === "-" ? -1 : 1) *
    ((Number(offset[2]) * 60 + Number(offset[3])) * 60 + Number(offset[4] ?? 0)) * 1000;
}

export function parseEventoDateTime(value: unknown): { ok: true; value: Date } | { ok: false; message: string } {
  const invalid = { ok: false, message: "Ingresa una fecha y hora válidas." } as const;
  const match = typeof value === "string" ? datetime.exec(value.trim()) : null;
  if (!match) return invalid;
  const [, y, m, d, h, min, sec = "0", fraction = "", zone] = match;
  const [year, month, day, hour, minute, second] = [y, m, d, h, min, sec].map(Number);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return invalid;
  }
  const wall = new Date(0);
  wall.setUTCFullYear(year, month - 1, day);
  wall.setUTCHours(hour, minute, second, Number(fraction.padEnd(3, "0")));
  if (wall.getUTCFullYear() !== year || wall.getUTCMonth() !== month - 1 || wall.getUTCDate() !== day) return invalid;

  if (zone) {
    if (zone === "Z") return { ok: true, value: wall };
    const hours = Number(zone.slice(1, 3));
    const minutes = Number(zone.slice(4));
    if (hours > 23 || minutes > 59) return invalid;
    const offset = (zone[0] === "-" ? -1 : 1) * (hours * 60 + minutes) * 60_000;
    return { ok: true, value: new Date(wall.getTime() - offset) };
  }

  const local = wall.getTime();
  // Las transiciones de Santiago están separadas por más de esta ventana. Tomamos
  // offsets a ambos lados y verificamos cada candidato con el offset real en ese instante.
  const offsets = new Set([santiagoOffsetAt(local - 36 * hourMs), santiagoOffsetAt(local), santiagoOffsetAt(local + 36 * hourMs)]);
  const candidates = Array.from(offsets, (offset) => local - offset)
    .filter((instant) => Number.isFinite(instant) && instant + santiagoOffsetAt(instant) === local);
  if (candidates.length === 1) return { ok: true, value: new Date(candidates[0]) };
  return { ok: false, message: candidates.length === 0
    ? "Esa hora no existe en America/Santiago. Indica una hora válida o un offset explícito."
    : "Esa hora es ambigua en America/Santiago. Indica el offset explícito." };
}

export function normalizeEstanque(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/gu, " ");
}

export function estanqueKey(value: string): string {
  return normalizeEstanque(value).toLocaleLowerCase("es");
}

export function compareEstanques(a: string, b: string): number {
  const left = estanqueKey(a);
  const right = estanqueKey(b);
  return left < right ? -1 : left > right ? 1 : a < b ? -1 : a > b ? 1 : 0;
}

function formString(form: FormData, field: Field, errors: EventoFieldErrors): string {
  const values = form.getAll(field);
  if (!values.length) return "";
  if (values.length === 1 && typeof values[0] === "string") return values[0].trim();
  errors[field] = "Indica un solo valor de texto.";
  return "";
}

function dateField(value: string, field: "inicio" | "fin" | "desde" | "hasta", errors: EventoFieldErrors) {
  const parsed = parseEventoDateTime(value);
  if (parsed.ok) return parsed.value;
  errors[field] ??= parsed.message;
  return undefined;
}

function checkedId(value: string, field: EventoReferencia, errors: EventoFieldErrors) {
  if (!value && field !== "pisciculturaId") return null;
  const id = parseEventoId(value);
  if (!id) errors[field] ??= "Selecciona una referencia válida.";
  return id;
}

export function validateEvento(form: unknown): Validation<EventoInput> {
  if (!(form instanceof FormData)) return { errors: { form: "Formulario inválido." } };
  const errors: EventoFieldErrors = {};
  const read = (field: Field) => formString(form, field, errors);
  const referencia = (field: EventoReferencia) => checkedId(read(field), field, errors);
  const texto = (field: "personal" | "observacion" | "valor") => {
    const value = read(field);
    if (value.length > EVENTO_LIMITS[field]) errors[field] = `Máximo ${EVENTO_LIMITS[field]} caracteres.`;
    else if (value.includes("\0")) errors[field] = "El texto contiene un carácter no válido.";
    return value || null;
  };

  const pisciculturaId = referencia("pisciculturaId");
  const parametroId = referencia("parametroId");
  const categoriaId = referencia("categoriaId");
  const condicionId = referencia("condicionId");
  const areaId = referencia("areaId");
  const motivoId = referencia("motivoId");
  const submotivoId = referencia("submotivoId");
  const personal = texto("personal");
  const observacion = texto("observacion");
  const valor = texto("valor");
  const inicio = dateField(read("inicio"), "inicio", errors);
  const finText = read("fin");
  const fin = finText ? dateField(finText, "fin", errors) : null;
  const tipoText = read("tipo");
  const tipo = EVENTO_TIPOS.find((item) => item === tipoText);
  const cantidad = read("ocurrencias");
  const ocurrencias = !form.has("ocurrencias") ? 1 : /^\d+$/.test(cantidad) ? Number(cantidad) : NaN;
  if (!tipo) errors.tipo ??= "Selecciona Alarma, Falla o Incidencia.";
  if (!Number.isInteger(ocurrencias) || ocurrencias < 1 || ocurrencias > EVENTO_LIMITS.ocurrencias) {
    errors.ocurrencias ??= `Ingresa un entero entre 1 y ${EVENTO_LIMITS.ocurrencias}.`;
  }
  if (inicio && fin && fin <= inicio) errors.fin = "El fin debe ser posterior al inicio.";
  if (valor && !parametroId) errors.valor ??= "Selecciona un parámetro para indicar un valor.";
  if (submotivoId && !motivoId) errors.submotivoId ??= "Selecciona un motivo para indicar un submotivo.";

  const labels = form.getAll("estanques");
  const estanques = new Map<string, string>();
  if (labels.length > EVENTO_LIMITS.estanques) errors.estanques = `Máximo ${EVENTO_LIMITS.estanques} entradas de estanque.`;
  else for (const value of labels) {
    const label = typeof value === "string" ? normalizeEstanque(value) : null;
    if (label === null || label.includes("\0") || label.length > EVENTO_LIMITS.estanque) {
      errors.estanques = `Usa etiquetas de texto de hasta ${EVENTO_LIMITS.estanque} caracteres.`;
      break;
    }
    if (label && !estanques.has(estanqueKey(label))) estanques.set(estanqueKey(label), label);
  }

  if (!pisciculturaId || !inicio || fin === undefined || !tipo || Object.keys(errors).length) return { errors };
  return { errors, data: {
    pisciculturaId, inicio, fin, tipo, ocurrencias, personal, observacion, valor, parametroId, categoriaId,
    condicionId, areaId, motivoId, submotivoId, estanques: Array.from(estanques.values()).sort(compareEstanques),
  } };
}

export function validateCierreEvento(form: unknown): Validation<{ fin: Date }> {
  if (!(form instanceof FormData)) return { errors: { form: "Formulario inválido." } };
  const errors: EventoFieldErrors = {};
  const fin = dateField(formString(form, "fin", errors), "fin", errors);
  return fin ? { data: { fin }, errors } : { errors };
}

export function validateEventoFilters(value: unknown): Validation<EventoFilters & { estado: EventoEstado }> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { errors: { form: "Filtros inválidos." } };
  const raw = value as Record<string, unknown>;
  const errors: EventoFieldErrors = {};
  const read = (field: keyof EventoFilters) => {
    const entry = raw[field];
    if (entry === undefined) return "";
    if (typeof entry === "string") return entry.trim();
    errors[field] = "Indica un solo valor de texto.";
    return "";
  };
  const positiveInt = (field: "page" | "pageSize", fallback: number) => {
    const text = read(field);
    if (!text) return fallback;
    const number = /^\d+$/.test(text) ? Number(text) : NaN;
    if (!Number.isInteger(number) || number < 1 || number > EVENTO_LIMITS[field]) {
      errors[field] = `Ingresa un entero entre 1 y ${EVENTO_LIMITS[field]}.`;
    }
    return number;
  };
  const start = read("desde");
  const end = read("hasta");
  const site = read("pisciculturaId");
  const estado = raw.estado === undefined ? "todos" : EVENTO_ESTADOS.find((item) => item === raw.estado);
  const desde = start ? dateField(start, "desde", errors) : undefined;
  const hasta = end ? dateField(end, "hasta", errors) : undefined;
  const pisciculturaId = site ? checkedId(site, "pisciculturaId", errors) ?? undefined : undefined;
  const page = positiveInt("page", 1);
  const pageSize = positiveInt("pageSize", EVENTO_PAGE_SIZE);
  if (!estado) errors.estado = "Selecciona todos, abierto o finalizado.";
  if (desde && hasta && hasta <= desde) errors.hasta = "Hasta debe ser posterior a desde.";
  return !estado || Object.keys(errors).length
    ? { errors } : { errors, data: { desde, hasta, pisciculturaId, estado, page, pageSize } };
}
