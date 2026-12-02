import Link from "next/link";
import type { queryEventos } from "@/lib/eventos/queries";
import { eventosHref, lastEventoPage, type EventoFilterValues, type EventoPanel } from "@/lib/eventos/search";
import { EVENTO_LIMITS } from "@/lib/eventos/validation";
import { EventoDuration, EventoEstanques, EventoStatus, EventoTime, EventoTipoBadge } from "./evento-display";
import { buttonSecondary, eventLabelClass } from "./evento-styles";

type Result = Awaited<ReturnType<typeof queryEventos>>;
type Props = { result: Result; values: EventoFilterValues; panel?: EventoPanel; asOf: number };
type Row = Result["rows"][number];
type RowContext = { row: Row; values: EventoFilterValues; page: number; asOf: number };

function rowTitle(row: Row) {
  return row.parametro ? [row.parametro.nombre, row.condicion?.nombre].filter(Boolean).join(" · ")
    : row.motivo?.nombre || row.tipo || "Evento operacional";
}

function EventBadges({ row }: { row: Row }) {
  return <div className="flex flex-wrap items-center gap-1.5">
    <EventoTipoBadge tipo={row.tipo} />
    <EventoStatus finalizado={row.fin !== null} listado />
  </div>;
}

function EventActions({ row, values, page }: Omit<RowContext, "asOf">) {
  const stateAction = row.fin ? (["reabrir", "Reabrir"] as const) : (["cerrar", "Cerrar"] as const);
  const actions = [["detalle", "Ver detalle"], ["editar", "Editar"], stateAction, ["eliminar", "Eliminar"]] as const;
  return <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm" aria-label="Acciones del evento">
    {actions.map(([mode, label]) => <li key={mode}>
      <Link href={eventosHref(values, { page, panel: { mode, id: row.id } })} prefetch={false}
        className={`inline-block py-1 font-medium underline decoration-transparent hover:decoration-current focus-visible:decoration-current ${mode === "eliminar" ? "text-red-800" : "text-accent"}`}>
        {label}<span className="sr-only"> · {row.piscicultura.nombre}, {rowTitle(row)}, inicio {row.inicio.toISOString()}</span>
      </Link>
    </li>)}
  </ul>;
}

function EventTimeRange({ row, card = false }: { row: Row; card?: boolean }) {
  const labelClass = card ? eventLabelClass : "font-medium text-foreground";
  return <div className={`space-y-0.5 text-xs tabular-nums ${card ? "font-semibold text-foreground" : "text-muted"}`}>
    <p><span className={labelClass}>Inicio: </span><EventoTime date={row.inicio} /></p>
    <p><span className={labelClass}>Fin: </span>{row.fin ? <EventoTime date={row.fin} /> : "Sin fin"}</p>
  </div>;
}

function EventValue({ row, card = false }: { row: Row; card?: boolean }) {
  return row.valor ? <p className="text-sm wrap-anywhere">
    <span className={card ? `block ${eventLabelClass}` : "text-muted"}>{card ? "Valor" : "Valor: "}</span><span
      className={card ? "text-lg font-bold text-foreground tabular-nums" : "font-semibold"}
    >{row.valor}{row.parametro?.unidad ? ` ${row.parametro.unidad}` : ""}</span>
  </p> : null;
}

function EventLocation({ row, card = false }: { row: Row; card?: boolean }) {
  return <div className="min-w-0 space-y-1 text-xs wrap-anywhere">
    <p className={card ? "font-semibold text-foreground" : undefined}><span className={card ? eventLabelClass : "text-muted"}>Área: </span>{row.area?.nombre ?? "—"}</p>
    <div className={card ? eventLabelClass : "text-muted"}>Estanques</div>
    <EventoEstanques labels={row.estanques} emphasized={card} />
  </div>;
}

function EventObservation({ row, card = false }: { row: Row; card?: boolean }) {
  return <div className="min-w-0 text-xs">
    <p className={card ? eventLabelClass : "font-medium text-muted"}>Observación</p>
    <p className={`mt-0.5 line-clamp-2 whitespace-pre-wrap wrap-anywhere${card ? " text-sm font-normal leading-snug text-foreground" : ""}`}>{row.observacion || "—"}</p>
  </div>;
}

function EventMetadata({ row, card = false }: { row: Row; card?: boolean }) {
  const fields = [
    ["Categoría", row.categoria?.nombre], ["Condición", row.condicion?.nombre],
    ["Motivo", row.motivo?.nombre], ["Submotivo", row.submotivo?.nombre], ["Personal", row.personal],
  ] as const;
  const labelClass = `inline ${card ? eventLabelClass : "text-muted"}`;
  const valueClass = `inline${card ? " font-semibold text-foreground" : ""}`;
  return <dl className="flex flex-wrap gap-x-3 gap-y-1 text-xs wrap-anywhere">
    {fields.map(([label, value]) => value && <div key={label}><dt className={labelClass}>{label}: </dt><dd className={valueClass}>{value}</dd></div>)}
    <div><dt className={labelClass}>Ocurrencias: </dt><dd className={`${valueClass} tabular-nums`}>{row.ocurrencias}</dd></div>
  </dl>;
}

function EventCard({ row, values, page, asOf }: RowContext) {
  return <article aria-labelledby={`evento-titulo-${row.id}`} className="flex h-full min-w-0 flex-col gap-3 rounded-lg border border-border bg-surface p-4">
    <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b border-border pb-2">
      <div className="min-w-0">
        <p className="text-sm font-bold text-foreground tabular-nums wrap-anywhere">{row.piscicultura.nombre}</p>
        <p className={eventLabelClass}>Duración: <EventoDuration inicio={row.inicio} fin={row.fin} asOf={asOf} emphasized /></p>
      </div>
      <EventActions row={row} values={values} page={page} />
    </header>
    <div className="space-y-2">
      <EventBadges row={row} />
      <h3 id={`evento-titulo-${row.id}`} className="text-lg font-bold text-foreground wrap-anywhere">{rowTitle(row)}</h3>
      <EventValue row={row} card />
      <EventTimeRange row={row} card />
    </div>
    <EventLocation row={row} card />
    <EventObservation row={row} card />
    <div className="mt-auto border-t border-border pt-2"><EventMetadata row={row} card /></div>
  </article>;
}

function EventTable({ rows, values, page, asOf }: Omit<RowContext, "row"> & { rows: Row[] }) {
  return <div className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-accent" tabIndex={0} role="region" aria-label="Tabla desplazable de eventos">
    <table className="w-full min-w-[980px] table-fixed text-left text-sm">
      <caption className="sr-only">Registros de eventos operacionales</caption>
      <thead className="bg-background text-xs text-muted"><tr>
        {["Piscicultura / Evento", "Inicio / Fin / Duración", "Tipo / Estado", "Ubicación", "Observación / Registro", "Acciones"].map((title) =>
          <th key={title} scope="col" className="px-3 py-2 font-semibold">{title}</th>)}
      </tr></thead>
      <tbody className="divide-y divide-border">
        {rows.map((row) => <tr key={row.id} className="align-top">
          <th scope="row" className="space-y-1 px-3 py-2 font-medium wrap-anywhere">
            <p className="font-semibold">{row.piscicultura.nombre}</p>
            <p>{rowTitle(row)}</p>
            <EventValue row={row} />
          </th>
          <td className="space-y-1 px-3 py-2">
            <EventTimeRange row={row} />
            <p className="text-xs"><span className="text-muted">Duración: </span><EventoDuration inicio={row.inicio} fin={row.fin} asOf={asOf} /></p>
          </td>
          <td className="px-3 py-2"><EventBadges row={row} /></td>
          <td className="px-3 py-2"><EventLocation row={row} /></td>
          <td className="space-y-2 px-3 py-2"><EventObservation row={row} /><EventMetadata row={row} /></td>
          <td className="px-3 py-2"><EventActions row={row} values={values} page={page} /></td>
        </tr>)}
      </tbody>
    </table>
  </div>;
}

export function EventoList({ result: { rows, total, page, pageSize, hasNext }, values, panel, asOf }: Props) {
  const lastPage = lastEventoPage(total, pageSize);
  const lastNavigable = Math.min(lastPage, EVENTO_LIMITS.page);
  const outOfRange = page > lastNavigable;
  const previousHref = (dest: number) => eventosHref(values, {
    page: dest, panel: panel?.mode === "detalle" ? panel : undefined,
  });
  return <section aria-labelledby="eventos-listado" className="rounded-lg border border-border bg-surface">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4">
      <h2 id="eventos-listado" tabIndex={-1} className="text-sm font-semibold">Registros de eventos</h2>
      <p className="text-sm text-muted">{total} {total === 1 ? "coincidencia" : "coincidencias"}
        {rows.length > 0 && ` · Mostrando ${(page - 1) * pageSize + 1}–${(page - 1) * pageSize + rows.length}`}
      </p>
    </div>
    {outOfRange ? <p role="alert" className="px-5 py-8 text-sm">
      La página solicitada excede los resultados. <Link className="font-medium text-accent underline" href={previousHref(lastNavigable)}>Ir a la última página disponible</Link>.
    </p> : rows.length === 0 ? <p className="px-5 py-10 text-center text-sm text-muted">
      No hay eventos para los filtros seleccionados.
    </p> : values.vista === "tarjetas"
      ? <ul className="grid gap-3 bg-background p-3 lg:grid-cols-2 sm:p-4" aria-label="Tarjetas de eventos">
        {rows.map((row) => <li key={row.id} className="min-w-0"><EventCard row={row} values={values} page={page} asOf={asOf} /></li>)}
      </ul>
      : <EventTable rows={rows} values={values} page={page} asOf={asOf} />}
    <nav aria-label="Paginación de eventos" className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4">
      <div className="text-sm text-muted">
        {!outOfRange && <p>Página {page} de {lastNavigable}</p>}
        {lastPage > lastNavigable && <p>Se pueden navegar hasta {lastNavigable} páginas. Afina los filtros para encontrar más resultados.</p>}
      </div>
      <div className="flex gap-2">
        {page > 1 && !outOfRange && <Link className={buttonSecondary} href={previousHref(page - 1)}>Anterior</Link>}
        {hasNext && page < lastNavigable && <Link className={buttonSecondary} href={previousHref(page + 1)}>Siguiente</Link>}
      </div>
    </nav>
  </section>;
}
