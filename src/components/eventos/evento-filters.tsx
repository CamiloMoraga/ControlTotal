import Link from "next/link";
import { eventosHref, type parseEventoSearch } from "@/lib/eventos/search";
import { alertClass, buttonPrimary, buttonSecondary, inputClass } from "./evento-styles";

type Piscicultura = { id: string; nombre: string; activo: boolean };
type Props = { search: ReturnType<typeof parseEventoSearch>; pisciculturas: Piscicultura[] };
const estados = [
  { value: "todos", label: "Todos" },
  { value: "abierto", label: "Abiertos" },
  { value: "finalizado", label: "Finalizados" },
];

export function EventoFilters({ search: { errors, values }, pisciculturas }: Props) {
  const selectedSite = values.pisciculturaId.trim().toLowerCase();
  const selectedState = values.estado || "todos";
  return <section aria-labelledby="eventos-filtros" className="rounded-lg border border-border bg-surface p-5">
    <h2 id="eventos-filtros" className="text-sm font-semibold">Filtros</h2>
    <p id="eventos-ventana" className="mt-1 text-xs text-muted">
      Se muestran eventos que se cruzan con la ventana. Los límites son opcionales; «Hasta» es exclusivo.
      Horario de Santiago (AAAA-MM-DDTHH:mm); puedes añadir un offset, por ejemplo -04:00.
    </p>
    <form method="get" action="/eventos" className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <input type="hidden" name="vista" value={values.vista} />
      <div>
        <label htmlFor="evento-filtro-piscicultura" className="text-sm font-medium">Piscicultura</label>
        <select id="evento-filtro-piscicultura" name="pisciculturaId" className={inputClass}
          defaultValue={selectedSite} aria-invalid={!!errors.pisciculturaId}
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
        <select id="evento-filtro-estado" name="estado" className={inputClass} defaultValue={selectedState}
          aria-invalid={!!errors.estado} aria-describedby={errors.estado ? "evento-filtro-estado-error" : undefined}>
          {!estados.some(({ value }) => value === selectedState) && <option value={selectedState}>Selección inválida</option>}
          {estados.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
        {errors.estado && <p id="evento-filtro-estado-error" className="mt-1 text-xs text-red-800">{errors.estado}</p>}
      </div>
      {(["desde", "hasta"] as const).map((name) => <div key={name}>
        <label htmlFor={`evento-filtro-${name}`} className="text-sm font-medium">{name === "desde" ? "Desde" : "Hasta"}</label>
        <input id={`evento-filtro-${name}`} name={name} className={inputClass} defaultValue={values[name]}
          placeholder="2026-11-29T08:00" autoComplete="off" spellCheck={false} aria-invalid={!!errors[name]}
          aria-describedby={`eventos-ventana${errors[name] ? ` evento-filtro-${name}-error` : ""}`} />
        {errors[name] && <p id={`evento-filtro-${name}-error`} className="mt-1 text-xs text-red-800">{errors[name]}</p>}
      </div>)}
      {values.pageSize && !errors.pageSize && <input type="hidden" name="pageSize" value={values.pageSize} />}
      <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-4">
        <button type="submit" className={buttonPrimary}>Aplicar filtros</button>
        <Link href={eventosHref({ vista: values.vista })} className={buttonSecondary}>Limpiar</Link>
      </div>
    </form>
    {Object.keys(errors).length > 0 && <div className={`mt-4 ${alertClass}`} role="alert">
      Revisa los filtros indicados y vuelve a aplicarlos.
      {errors.page && ` Página: ${errors.page}`}
      {errors.pageSize && ` Tamaño de página: ${errors.pageSize}`}
    </div>}
  </section>;
}
