import { z } from "zod";
import { HORAS, SANTIAGO_ZONE, type Hora } from "./constants";

export const fechaCivilSchema = z.iso.date()
  .refine((value) => !value.startsWith("0000"))
  .transform((value) => new Date(`${value}T00:00:00.000Z`))
  .refine((value) => Number.isFinite(value.getTime()));

export function parseFechaCivil(value: unknown): Date | null {
  const parsed = fechaCivilSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function fechaCivil(date: Date): string {
  return date.toISOString().split("T")[0];
}

export function horaPrisma(hora: Hora): Date {
  return new Date(`1970-01-01T${hora}:00.000Z`);
}

export function horaCivil(date: Date): Hora | undefined {
  const time = date.toISOString().split("T")[1];
  return HORAS.find((hora) => time === `${hora}:00.000Z`);
}

const santiago = new Intl.DateTimeFormat("en-US", {
  timeZone: SANTIAGO_ZONE, calendar: "gregory", numberingSystem: "latn",
  year: "numeric", month: "2-digit", day: "2-digit",
});

export function hoySantiago(now = new Date()): string {
  const parts = Object.fromEntries(santiago.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}`;
}

function sumarDias(date: Date, days: number) {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

// Recibe un DATE civil normalizado; UTC se usa solo como calendario, no como zona local.
export function semanaCivil(anchor: Date) {
  const lunes = sumarDias(anchor, -((anchor.getUTCDay() + 6) % 7));
  const fechas = Array.from({ length: 7 }, (_, index) => sumarDias(lunes, index));
  const nav = (days: number) => {
    const candidate = fechaCivil(sumarDias(lunes, days));
    return parseFechaCivil(candidate) ? candidate : null;
  };
  return { lunes, domingo: fechas[6], fechas, anterior: nav(-7), siguiente: nav(7) };
}
