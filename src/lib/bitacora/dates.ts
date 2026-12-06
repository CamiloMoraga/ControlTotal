const fechaPattern = /^\d{4}-\d{2}-\d{2}$/;
const santiago = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Santiago", calendar: "gregory", numberingSystem: "latn",
  year: "numeric", month: "2-digit", day: "2-digit", era: "short",
});

export function esFechaCivil(fecha: unknown): fecha is string {
  if (typeof fecha !== "string" || fecha.length !== 10 || !fechaPattern.test(fecha) || fecha.startsWith("0000")) {
    return false;
  }
  const date = new Date(`${fecha}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === fecha;
}

export function getHoySantiago(now = new Date()): string {
  const partes = Object.fromEntries(santiago.formatToParts(now).map(({ type, value }) => [type, value]));
  const fecha = `${partes.year.padStart(4, "0")}-${partes.month}-${partes.day}`;
  if (partes.era !== "AD" || !esFechaCivil(fecha)) throw new RangeError("Fecha de Santiago fuera de rango.");
  return fecha;
}

// UTC representa el DATE de PostgreSQL; no es una conversión de la hora local de Santiago.
export function fechaCivilToPrisma(fecha: string): Date {
  if (!esFechaCivil(fecha)) throw new RangeError("Fecha civil inválida.");
  return new Date(`${fecha}T00:00:00.000Z`);
}

export function fechaCivilFromPrisma(date: Date): string {
  const [fecha] = date.toISOString().split("T");
  if (!esFechaCivil(fecha)) throw new RangeError("Fecha civil fuera de rango.");
  return fecha;
}

export function shiftFechaCivil(fecha: string, deltaDias: number): string | null {
  if (!esFechaCivil(fecha) || !Number.isSafeInteger(deltaDias)) return null;
  const date = fechaCivilToPrisma(fecha);
  date.setUTCDate(date.getUTCDate() + deltaDias);
  if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return null;
  return fechaCivilFromPrisma(date);
}

export function formatFechaCivil(fecha: string): string {
  if (!esFechaCivil(fecha)) throw new RangeError("Fecha civil inválida.");
  const [year, month, day] = fecha.split("-");
  return `${day}/${month}/${year}`;
}
