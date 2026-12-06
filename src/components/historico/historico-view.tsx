import Link from "next/link";
import { buttonSecondary } from "@/components/eventos/evento-styles";
import { formatFechaCivil } from "@/lib/bitacora/dates";
import { EVENTO_PAGE_SIZE } from "@/lib/eventos/validation";
import type { HistoricoResultado } from "@/lib/historico/queries";
import { HISTORICO_TABS, historicoHref } from "@/lib/historico/search";
import { HistoricoFilters } from "./historico-filters";
import { HistoricoRecords } from "./historico-records";
import { historicoPageHref, searchForTab, tabLabels } from "./presentation";

type Resultado = Extract<HistoricoResultado, { ok: true }>;
const numero = new Intl.NumberFormat("es-CL");
const emptyMessages = {
  eventos: "No se encontraron eventos para los filtros aplicados.",
  camaras: "No se encontraron incidencias de cámaras para los filtros aplicados.",
  bitacora: "No se encontraron registros de bitácora para los filtros aplicados.",
  reportes: "No se encontraron reportes emitidos para los filtros aplicados.",
} satisfies Record<Resultado["tab"], string>;

export function HistoricoView({ data }: { data: Resultado }) {
  const { tab, ventana, pisciculturas, paginacion, items } = data;
  const search = searchForTab(data, tab);
  const { page, pageSize, total, totalPages, truncated } = paginacion;
  const fueraDeRango = total > 0 && page > totalPages;
  const primero = (page - 1) * pageSize + 1;
  const ultimo = primero + items.length - 1;
  const volver = <Link href={historicoPageHref(search, 1)} prefetch={false} className="font-semibold underline">
    Volver a la primera página
  </Link>;

  return <div className="min-w-0 space-y-4">
    <nav aria-label="Fuentes de Histórico" className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-surface p-1 sm:grid-cols-4">
      {HISTORICO_TABS.map((opcion) => <Link key={opcion} href={historicoHref(searchForTab(search, opcion, 1))}
        prefetch={false} aria-current={tab === opcion ? "page" : undefined}
        className={`rounded-md px-3 py-2.5 text-center text-sm font-semibold ${
          tab === opcion ? "bg-accent text-white" : "text-muted hover:bg-background hover:text-foreground"
        }`}>{tabLabels[opcion]}</Link>)}
    </nav>
    <section aria-labelledby="historico-filtros" className="min-w-0 rounded-lg border border-border bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="historico-filtros" className="font-semibold">Filtros</h2>
        <p className="rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold tabular-nums text-accent">
          <span className="sr-only">Rango aplicado: </span>
          <time dateTime={ventana.desdeCivil}>{formatFechaCivil(ventana.desdeCivil)}</time>
          {" al "}
          <time dateTime={ventana.hastaCivil}>{formatFechaCivil(ventana.hastaCivil)}</time>
        </p>
      </div>
      <HistoricoFilters key={historicoHref(search)} tab={tab} filtros={search.filtros} centros={pisciculturas}
        rango={{ desde: ventana.desdeCivil, hasta: ventana.hastaCivil }} pageSize={pageSize === EVENTO_PAGE_SIZE ? undefined : pageSize} />
    </section>
    <section aria-labelledby="historico-resultados" className="min-w-0 rounded-lg border border-border bg-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
        <h2 id="historico-resultados" className="font-semibold">{tabLabels[tab]}</h2>
        <p className="text-sm tabular-nums text-muted" role="status">
          {items.length > 0 && <>Mostrando {numero.format(primero)}–{numero.format(ultimo)} de </>}
          {numero.format(total)} {total === 1 ? "resultado" : "resultados"}
        </p>
      </div>
      {truncated && <p className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        Solo se pueden navegar las primeras {numero.format(totalPages)} páginas. Afina los filtros para encontrar más registros.
        {!fueraDeRango && page > 1 && <> {volver}.</>}
      </p>}
      {fueraDeRango ? <p role="alert" className="bg-amber-50 px-4 py-6 text-sm text-amber-900">
        La página solicitada está fuera del rango disponible. {volver}.
      </p> : items.length === 0 ? <p className="px-4 py-10 text-center text-sm text-muted">{emptyMessages[tab]}</p>
        : <HistoricoRecords data={data} />}
      {total > 0 && <nav aria-label="Paginación de Histórico"
        className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-4 sm:px-5">
        <span className="text-sm tabular-nums text-muted">Página {numero.format(page)} de {numero.format(totalPages)}</span>
        <div className="flex flex-wrap gap-2">
          {page > 1 && !fueraDeRango ? <Link href={historicoPageHref(search, page - 1)} prefetch={false} className={buttonSecondary}>Anterior</Link>
            : <span className="rounded-md border border-border px-4 py-2 text-sm text-muted" aria-disabled="true">Anterior</span>}
          {page < totalPages && !fueraDeRango ? <Link href={historicoPageHref(search, page + 1)} prefetch={false} className={buttonSecondary}>Siguiente</Link>
            : <span className="rounded-md border border-border px-4 py-2 text-sm text-muted" aria-disabled="true">Siguiente</span>}
        </div>
      </nav>}
    </section>
  </div>;
}
