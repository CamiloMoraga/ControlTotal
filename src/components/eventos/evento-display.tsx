import { eventoDateValue, eventoDuration, type EventoDateValue } from "@/lib/eventos/datetime";
import { EVENTO_TIPOS } from "@/lib/eventos/validation";
import { neutralTone, tipoTone } from "./evento-styles";

export function EventoTime({ date }: { date: Date | EventoDateValue }) {
  const value = date instanceof Date ? eventoDateValue(date) : date;
  const [day, time] = value.local.split("T");
  return <time dateTime={value.iso}>{day.split("-").reverse().join("/")} {time.slice(0, 5)}</time>;
}

export function eventoFechaError(message?: string) {
  if (message?.startsWith("Esa hora no existe en America/Santiago")) {
    return "Esa hora no existe en el horario chileno. Elige otra hora.";
  }
  if (message?.startsWith("Esa hora es ambigua en America/Santiago")) {
    return "Esa hora se repite en el horario chileno. Elige otra hora.";
  }
  return message;
}

export function EventoStatus({ finalizado, listado = false }: { finalizado: boolean; listado?: boolean }) {
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${finalizado ? neutralTone : "border-accent/30 bg-accent-soft text-accent"}`}>
    {finalizado ? "Finalizado" : listado ? "En curso" : "Abierto"}
  </span>;
}

export function EventoTipoBadge({ tipo }: { tipo: string | null }) {
  const known = EVENTO_TIPOS.find((item) => item === tipo);
  return <span className={`inline-flex max-w-full rounded-md border px-2 py-0.5 text-xs font-semibold wrap-anywhere ${known ? tipoTone[known] : neutralTone}`}>
    {tipo || "Sin tipo"}
  </span>;
}

export function EventoDuration({ inicio, fin, asOf, emphasized = false }: {
  inicio: Date; fin: Date | null; asOf: number; emphasized?: boolean;
}) {
  return <span className={`tabular-nums${emphasized ? " text-xs font-bold tracking-normal text-foreground normal-case" : ""}`}>
    {eventoDuration(inicio.getTime(), fin?.getTime() ?? null, asOf) ?? "—"}
  </span>;
}

export function EventoEstanques({ labels, emphasized = false }: { labels: string[]; emphasized?: boolean }) {
  return labels.length > 0 ? <ul className="flex flex-wrap gap-1" aria-label="Estanques asociados">
    {labels.map((label) => <li key={label} className={`max-w-full rounded-full border border-border bg-background px-2 py-0.5 text-xs whitespace-pre-wrap wrap-anywhere${emphasized ? " font-semibold text-foreground" : ""}`}>
      {label}
    </li>)}
  </ul> : <>—</>;
}

export function EventoReference({ option }: { option: { nombre: string; activo?: boolean } | null }) {
  return option ? <>{option.nombre}{option.activo === false && <span className="ml-1 text-xs text-muted">(inactivo)</span>}</> : <>—</>;
}
