import { eventoDateLabel, eventoDateValue, eventoDuration } from "@/lib/eventos/datetime";
import { EVENTO_TIPOS } from "@/lib/eventos/validation";
import { neutralTone, tipoTone } from "./evento-styles";

export function EventoTime({ date }: { date: Date }) {
  const value = eventoDateValue(date);
  return <time dateTime={value.iso}>{eventoDateLabel(value)}</time>;
}

export function EventoStatus({ finalizado }: { finalizado: boolean }) {
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${finalizado ? neutralTone : "border-accent/30 bg-accent-soft text-accent"}`}>
    {finalizado ? "Finalizado" : "Abierto"}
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
