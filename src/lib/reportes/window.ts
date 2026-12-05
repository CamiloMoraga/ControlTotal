import { eventoDateValue, eventoSantiagoDia, sumarEventoDias } from "@/lib/eventos/datetime";
import { parseEventoDateTime } from "@/lib/eventos/validation";
import { DEFAULT_HORA_FIN } from "./constants";

export type ReporteVentanaInput = { fechaEmision: string; horaInicio: string; horaFin: string };

export class ReporteVentanaError extends Error {
  constructor(readonly field: keyof ReporteVentanaInput, message: string) {
    super(message);
    this.name = "ReporteVentanaError";
  }
}

export function esHoraReporte(value: string): boolean {
  return value.length === 5 && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

// DATE y TIME de PostgreSQL se representan en UTC, sin convertirlos a Santiago.
export function reporteFechaToPrisma(fecha: string): Date {
  const parsed = parseEventoDateTime(`${fecha}T00:00Z`);
  if (!parsed.ok || parsed.value.toISOString().slice(0, 10) !== fecha) {
    throw new ReporteVentanaError("fechaEmision", "Indica una fecha válida en formato YYYY-MM-DD.");
  }
  return parsed.value;
}

export function reporteFechaFromPrisma(date: Date): string {
  const iso = date.toISOString();
  const fecha = iso.slice(0, 10);
  if (reporteFechaToPrisma(fecha).toISOString() !== iso) {
    throw new ReporteVentanaError("fechaEmision", "El DATE de emisión no representa una fecha civil.");
  }
  return fecha;
}

export function reporteHoraToPrisma(hora: string): Date {
  if (!esHoraReporte(hora)) throw new RangeError("Indica una hora válida en formato HH:mm.");
  return new Date(`1970-01-01T${hora}:00.000Z`);
}

export function reporteHoraFromPrisma(date: Date): string {
  const iso = date.toISOString();
  const hora = iso.slice(11, 16);
  if (reporteHoraToPrisma(hora).toISOString() !== iso) {
    throw new RangeError("El TIME del reporte debe tener precisión de minuto.");
  }
  return hora;
}

export function fechaInicioReporte(fechaEmision: string): string {
  const fecha = sumarEventoDias(fechaEmision, -1);
  if (!fecha) {
    throw new ReporteVentanaError("fechaEmision", "Indica una fecha de emisión válida que tenga un día anterior.");
  }
  return fecha;
}

export function resolveDefaultFechaCierreSantiago(now = new Date()): string {
  const dia = eventoSantiagoDia(now);
  // Valida el día antes de extraer HH:mm: la posición supone un año YYYY.
  reporteFechaToPrisma(dia);
  const hora = eventoDateValue(now).local.slice(11, 16);
  const cierre = hora < DEFAULT_HORA_FIN ? dia : sumarEventoDias(dia, 1);
  if (!cierre) throw new ReporteVentanaError("fechaEmision", "La próxima fecha de cierre está fuera de rango.");
  fechaInicioReporte(cierre);
  return cierre;
}

export function resolverHoraReporte(fecha: string, hora: string, field: "horaInicio" | "horaFin"): Date {
  if (!esHoraReporte(hora)) throw new ReporteVentanaError(field, "Indica una hora válida en formato HH:mm.");
  const parsed = parseEventoDateTime(`${fecha}T${hora}`);
  if (!parsed.ok) {
    throw new ReporteVentanaError(
      field, "Elige una hora que exista y no sea ambigua en America/Santiago para esa fecha.",
    );
  }
  return parsed.value;
}

export function computeVentanaReporteSantiago({ fechaEmision, horaInicio, horaFin }: ReporteVentanaInput) {
  const fechaInicioStr = fechaInicioReporte(fechaEmision);
  const periodoInicio = resolverHoraReporte(fechaInicioStr, horaInicio, "horaInicio");
  const periodoFin = resolverHoraReporte(fechaEmision, horaFin, "horaFin");
  if (periodoFin <= periodoInicio) {
    throw new ReporteVentanaError("horaFin", "El cierre debe ser posterior al inicio.");
  }
  return { fechaEmision, fechaInicioStr, horaInicio, horaFin, periodoInicio, periodoFin };
}
