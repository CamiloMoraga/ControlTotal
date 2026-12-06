import { historicoHref, type HistoricoErrores, type HistoricoSearch, type HistoricoTab } from "@/lib/historico/search";

export const tabLabels = {
  eventos: "Eventos", camaras: "Cámaras", bitacora: "Bitácora", reportes: "Reportes",
} satisfies Record<HistoricoTab, string>;

export const filterLabels = {
  tab: "Pestaña", periodo: "Período", desde: "Desde", hasta: "Hasta", pisciculturaId: "Piscicultura",
  estado: "Estado", tipo: "Tipo de evento", tipoCamara: "Tipo de incidencia", q: "Buscar",
  page: "Página", pageSize: "Tamaño de página", form: "Filtros",
} satisfies Record<keyof HistoricoErrores, string>;

export function searchForTab(search: HistoricoSearch, tab: HistoricoTab, page = search.filtros.page): HistoricoSearch {
  const sameTab = tab === search.tab;
  return {
    tab,
    ventana: search.ventana,
    filtros: {
      ...search.filtros,
      page,
      // En curso/Finalizado describe eventos; Abierta/Cerrada describe incidencias.
      estado: sameTab && (tab === "eventos" || tab === "camaras") ? search.filtros.estado : "todos",
      tipo: sameTab && tab === "eventos" ? search.filtros.tipo : undefined,
      tipoCamara: sameTab && tab === "camaras" ? search.filtros.tipoCamara : undefined,
    },
  };
}

export function historicoPageHref(search: HistoricoSearch, page: number) {
  return historicoHref(searchForTab(search, search.tab, page));
}
