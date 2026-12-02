"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { eventoDateInputValue, eventoDateValue, sumarEventoDias } from "@/lib/eventos/datetime";
import { eventosHref, type EventoFilterValues, type parseEventoSearch } from "@/lib/eventos/search";
import { EVENTO_PAGE_SIZE, parseEventoDateTime } from "@/lib/eventos/validation";
import { eventoFechaError } from "./evento-display";
import { alertClass, buttonSecondary, inputClass } from "./evento-styles";

type Piscicultura = { id: string; nombre: string; activo: boolean };
type Search = ReturnType<typeof parseEventoSearch>;
type Props = { values: Search["values"]; errors: Search["errors"]; pisciculturas: Piscicultura[]; today: string };
const estados = [
  { value: "todos", label: "Todos" },
  { value: "abierto", label: "Abiertos" },
  { value: "finalizado", label: "Finalizados" },
];

type FilterContext = Pick<EventoFilterValues, "vista" | "pageSize" | "pisciculturaId" | "estado">;

function manualBound(raw: string) {
  const value = raw.trim();
  // Los enlaces existentes conservan el instante, aunque el campo muestre hora chilena.
  if (/(?:Z|[+-]\d\d:\d\d)$/.test(value)) {
    const parsed = parseEventoDateTime(value);
    if (parsed.ok) {
      const original = eventoDateValue(parsed.value);
      return { local: original.local.replace(/:00\.000$|\.000$/, ""), original };
    }
  }
  return { local: raw, original: undefined };
}

export function EventoFilters({ errors, values, pisciculturas, today }: Props) {
  const router = useRouter();
  const [pending, startNavigation] = useTransition();
  const [rangeReset, setRangeReset] = useState(0);
  const selectedSite = values.pisciculturaId.trim().toLowerCase();
  const selectedState = values.estado || "todos";
  const context: FilterContext = {
    vista: values.vista,
    pisciculturaId: errors.pisciculturaId ? "" : selectedSite,
    estado: errors.estado || selectedState === "todos" ? "" : selectedState,
    pageSize: errors.pageSize || Number(values.pageSize) === EVENTO_PAGE_SIZE ? "" : values.pageSize,
  };
  const appliedWindow = { dia: values.dia, desde: values.desde, hasta: values.hasta };
  const desde = manualBound(values.desde);
  const hasta = manualBound(values.hasta);
  const manualErrors = { desde: eventoFechaError(errors.desde), hasta: eventoFechaError(errors.hasta) };
  const anchor = values.dia || today;
  const previous = sumarEventoDias(anchor, -1);
  const next = sumarEventoDias(anchor, 1);
  const hasManualRange = !!(!values.dia && (values.desde.trim() || values.hasta.trim() || errors.desde || errors.hasta));
  const allDays = !values.dia && !errors.dia && !hasManualRange;

  function navigate(href: string, resetRange = false) {
    // Serializar estos controles hasta que el servidor confirme el contexto de la URL.
    if (pending) return;
    startNavigation(() => {
      if (resetRange) setRangeReset((current) => current + 1);
      router.push(href, { scroll: false });
    });
  }

  function filterLink(href: string) {
    return {
      href,
      scroll: false,
      prefetch: false,
      "aria-disabled": pending || undefined,
      onNavigate(event: { preventDefault(): void }) {
        event.preventDefault();
        navigate(href, true);
      },
      className: `${buttonSecondary}${pending ? " opacity-60" : ""}`,
    };
  }

  return <section aria-labelledby="eventos-filtros" className="rounded-lg border border-border bg-surface p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="eventos-filtros" className="text-sm font-semibold">Filtros</h2>
      <Link {...filterLink(eventosHref({ vista: values.vista }))}>Limpiar filtros</Link>
    </div>
    <p role="status" className="sr-only">{pending ? "Actualizando eventos…" : ""}</p>
    <fieldset disabled={pending} aria-label="Piscicultura y estado" className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div>
        <label htmlFor="evento-filtro-piscicultura" className="text-sm font-medium">Piscicultura</label>
        <select id="evento-filtro-piscicultura" name="pisciculturaId" className={inputClass}
          value={selectedSite} aria-invalid={!!errors.pisciculturaId}
          onChange={(event) => navigate(eventosHref({ ...context, ...appliedWindow, pisciculturaId: event.target.value }))}
          aria-describedby={errors.pisciculturaId ? "evento-filtro-piscicultura-error" : undefined}>
          <option value="">Todas</option>
          {selectedSite && !pisciculturas.some(({ id }) => id === selectedSite) &&
            <option value={selectedSite}>{errors.pisciculturaId ? "Selección inválida" : "Piscicultura no disponible"}</option>}
          {pisciculturas.map(({ id, nombre, activo }) => <option key={id} value={id}>{nombre}{!activo && " (inactiva)"}</option>)}
        </select>
        {errors.pisciculturaId && <p id="evento-filtro-piscicultura-error" className="mt-1 text-xs text-red-800">{errors.pisciculturaId}</p>}
      </div>
      <div>
        <label htmlFor="evento-filtro-estado" className="text-sm font-medium">Estado</label>
        <select id="evento-filtro-estado" name="estado" className={inputClass} value={selectedState}
          onChange={(event) => navigate(eventosHref({ ...context, ...appliedWindow, estado: event.target.value }))}
          aria-invalid={!!errors.estado} aria-describedby={errors.estado ? "evento-filtro-estado-error" : undefined}>
          {!estados.some(({ value }) => value === selectedState) && <option value={selectedState}>Selección inválida</option>}
          {estados.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
        {errors.estado && <p id="evento-filtro-estado-error" className="mt-1 text-xs text-red-800">{errors.estado}</p>}
      </div>
    </fieldset>
    <div className="mt-4 space-y-2 border-t border-border pt-4">
      <h3 className="text-sm font-semibold">Fecha · horario chileno</h3>
      <nav aria-label="Fecha de los eventos" className="flex flex-wrap gap-2">
        {previous && <Link {...filterLink(eventosHref({ ...context, dia: previous }))}>Día anterior</Link>}
        <Link {...filterLink(eventosHref({ ...context, dia: today }))}
          aria-current={values.dia === today ? "date" : undefined}>Hoy</Link>
        {next && <Link {...filterLink(eventosHref({ ...context, dia: next }))}>Día siguiente</Link>}
        <Link {...filterLink(eventosHref(context))}
          aria-current={allDays ? "true" : undefined}>Todos los días</Link>
      </nav>
      <div className="w-fit">
        <label htmlFor="evento-filtro-dia" className="text-sm font-medium">Elegir fecha</label>
        <input key={values.dia} id="evento-filtro-dia" type="date" name="dia" className={inputClass}
          defaultValue={values.dia} min="0001-01-01" max="9999-12-31" disabled={pending} aria-invalid={!!errors.dia}
          onChange={(event) => {
            const input = event.currentTarget;
            if (input.validity.valid) navigate(eventosHref({ ...context, dia: input.value }), true);
          }}
          aria-describedby={errors.dia ? "evento-filtro-dia-error" : undefined} />
        {errors.dia && <p id="evento-filtro-dia-error" className="mt-1 text-xs text-red-800">{errors.dia}</p>}
      </div>
    </div>
    <details key={JSON.stringify([values.dia, values.desde, values.hasta, errors.desde, errors.hasta, rangeReset])}
      open={hasManualRange} className="mt-4 rounded-md border border-border px-3 py-2">
      <summary className="cursor-pointer text-sm font-semibold focus-visible:outline-2 focus-visible:outline-accent">
        Rango manual
      </summary>
      <p id="eventos-ventana" className="mt-2 text-xs text-muted">
        Muestra los eventos que se cruzan con el rango. Aplicarlo reemplaza la fecha seleccionada.
        Los límites son opcionales; «Hasta» no se incluye. Usa fecha y hora local de Chile (AAAA-MM-DDTHH:mm).
      </p>
      <form method="get" action="/eventos" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        navigate(eventosHref({
          ...context,
          desde: eventoDateInputValue(String(form.get("desde") ?? "").trim(), "", desde.original),
          hasta: eventoDateInputValue(String(form.get("hasta") ?? "").trim(), "", hasta.original),
        }));
      }}>
        <fieldset disabled={pending} aria-label="Límites del rango" className="mt-2 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Object.entries(context).map(([name, value]) => value && <input key={name} type="hidden" name={name} value={value} />)}
          {([["desde", desde], ["hasta", hasta]] as const).map(([name, bound]) => <div key={name}>
            <label htmlFor={`evento-filtro-${name}`} className="text-sm font-medium">{name === "desde" ? "Desde" : "Hasta"}</label>
            <input id={`evento-filtro-${name}`} name={name} className={inputClass} defaultValue={bound.local}
              pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,3})?)?"
              placeholder="2026-11-29T08:00" autoComplete="off" spellCheck={false} aria-invalid={!!manualErrors[name]}
              aria-describedby={`eventos-ventana${manualErrors[name] ? ` evento-filtro-${name}-error` : ""}`} />
            {manualErrors[name] && <p id={`evento-filtro-${name}-error`} className="mt-1 text-xs text-red-800">{manualErrors[name]}</p>}
          </div>)}
          <div className="flex items-end sm:col-span-2">
            <button type="submit" className={buttonSecondary}>Aplicar rango</button>
          </div>
        </fieldset>
      </form>
    </details>
    {Object.keys(errors).length > 0 && <div className={`mt-4 ${alertClass}`} role="alert">
      Corrige los filtros indicados.
      {errors.page && ` Página: ${errors.page}`}
      {errors.pageSize && ` Tamaño de página: ${errors.pageSize}`}
    </div>}
  </section>;
}
