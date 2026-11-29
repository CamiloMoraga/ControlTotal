import Link from "next/link";
import type { queryEventoDetalle } from "@/lib/eventos/queries";
import { eventosHref, type EventoFilterValues } from "@/lib/eventos/search";
import { EventoDuration, EventoEstanques, EventoReference, EventoStatus, EventoTime, EventoTipoBadge } from "./evento-display";
import { buttonDestructiveLink, buttonPrimary, buttonSecondary, eventLabelClass } from "./evento-styles";

type Detail = NonNullable<Awaited<ReturnType<typeof queryEventoDetalle>>>;

export function EventoDetail({ event, values, page, asOf }: { event: Detail; values: EventoFilterValues; page: number; asOf: number }) {
  const { id, fin } = event;
  const fields = [
    { label: "Piscicultura", value: <EventoReference option={event.piscicultura} />, tone: "font-bold tabular-nums" },
    { label: "Inicio", value: <EventoTime date={event.inicio} />, tone: "font-semibold tabular-nums" },
    { label: "Fin", value: fin ? <EventoTime date={fin} /> : "Sin fin", tone: "font-semibold tabular-nums" },
    { label: "Duración", value: <EventoDuration inicio={event.inicio} fin={fin} asOf={asOf} />, tone: "font-bold tabular-nums" },
    { label: "Personal", value: event.personal || "—" },
    { label: "Ocurrencias", value: event.ocurrencias, tone: "font-semibold tabular-nums" },
    { label: "Categoría", value: <EventoReference option={event.categoria} /> },
    { label: "Condición", value: <EventoReference option={event.condicion} /> },
    { label: "Área", value: <EventoReference option={event.area} /> },
    { label: "Motivo", value: <EventoReference option={event.motivo} /> },
    { label: "Submotivo", value: <EventoReference option={event.submotivo} /> },
    { label: "Parámetro", value: <EventoReference option={event.parametro} /> },
    { label: "Unidad", value: event.parametro?.unidad || "—" },
    { label: "Valor", value: event.valor || "—", tone: event.valor ? "text-lg font-bold tabular-nums" : "font-semibold" },
    { label: "Última actualización", value: <EventoTime date={event.updatedAt} />, tone: "font-semibold tabular-nums" },
  ];
  return <section id="evento-detalle" aria-labelledby="evento-detalle-title" tabIndex={-1}
    className="scroll-mt-4 rounded-lg border border-border bg-surface p-5 focus-visible:outline-2 focus-visible:outline-accent">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="evento-detalle-title" className="mb-2 text-lg font-bold text-foreground">Detalle del evento</h2>
        <div className="flex flex-wrap items-center gap-2">
          <EventoTipoBadge tipo={event.tipo} />
          <EventoStatus finalizado={fin !== null} />
        </div>
        <p className="mt-2 text-xs font-semibold text-foreground tabular-nums wrap-anywhere"><span className={eventLabelClass}>ID: </span>{id}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link className={buttonPrimary} prefetch={false} href={eventosHref(values, { page, panel: { mode: "editar", id } })}>Editar</Link>
        <Link className={buttonSecondary} prefetch={false} href={eventosHref(values, { page, panel: { mode: fin ? "reabrir" : "cerrar", id } })}>{fin ? "Reabrir" : "Cerrar evento"}</Link>
        <Link className={buttonSecondary} href={`${eventosHref(values, { page })}#eventos-listado`}>Volver al listado</Link>
        <Link className={buttonDestructiveLink} prefetch={false} href={eventosHref(values, { page, panel: { mode: "eliminar", id } })}>Eliminar</Link>
      </div>
    </div>
    <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
      {fields.map(({ label, value, tone }) => <div key={label} className="min-w-0">
        <dt className={eventLabelClass}>{label}</dt>
        <dd className={`mt-1 text-foreground wrap-anywhere ${tone ?? "font-semibold"}`}>{value}</dd>
      </div>)}
      <div className="sm:col-span-2 xl:col-span-3">
        <dt className={eventLabelClass}>Estanques</dt>
        <dd className="mt-1"><EventoEstanques labels={event.estanques} emphasized /></dd>
      </div>
      <div className="min-w-0 sm:col-span-2 xl:col-span-3">
        <dt className={eventLabelClass}>Observación</dt>
        <dd className="mt-1 font-normal leading-relaxed text-foreground whitespace-pre-wrap wrap-anywhere">{event.observacion || "—"}</dd>
      </div>
    </dl>
  </section>;
}
