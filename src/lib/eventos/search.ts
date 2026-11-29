import { EVENTO_LIMITS, EVENTO_PAGE_SIZE, parseEventoId, validateEventoFilters } from "./validation";

export type EventoSearchParams = Record<string, string | string[] | undefined>;
const filterFields = ["pisciculturaId", "estado", "desde", "hasta", "page", "pageSize"] as const;
export const EVENTO_VISTAS = ["tarjetas", "tabla"] as const;
export type EventoVista = (typeof EVENTO_VISTAS)[number];
type VistaContext = { vista: EventoVista };
export type EventoFilterValues = Record<(typeof filterFields)[number], string> & VistaContext;

export type EventoOperation = "nuevo" | "editar" | "cerrar" | "reabrir" | "eliminar";
export type EventoPanel = { mode: "nuevo" } | { mode: Exclude<EventoOperation, "nuevo"> | "detalle"; id: string };

export function parseEventoSearch(raw: EventoSearchParams) {
  const parsed = validateEventoFilters(raw);
  const filters = Object.fromEntries(filterFields.map((field) => {
    const value = raw[field];
    return [field, typeof value === "string" ? value : value?.[0] ?? ""];
  })) as Omit<EventoFilterValues, "vista">;
  const vista: EventoVista = raw.vista === "tabla" ? "tabla" : "tarjetas";
  const values = { ...filters, vista };

  let panel: EventoPanel | undefined;
  let panelError: string | undefined;
  if (raw.accion !== undefined || raw.detalle !== undefined) {
    const id = parseEventoId(raw.detalle);
    const mode = raw.accion;
    if (mode === "nuevo" && raw.detalle === undefined) panel = { mode };
    else if (id && (mode === undefined || mode === "editar" || mode === "cerrar" || mode === "reabrir" || mode === "eliminar")) {
      panel = { mode: mode ?? "detalle", id };
    } else panelError = "La acción o el identificador del evento no es válido.";
  }
  return { ...parsed, values, panel, panelError };
}

export function lastEventoPage(total: number, pageSize: number) {
  return Math.max(1, Math.ceil(total / pageSize));
}

export function eventosHref(values: VistaContext & Partial<EventoFilterValues>, { page = 1, panel }: { page?: number; panel?: EventoPanel } = {}) {
  const search = new URLSearchParams();
  search.set("vista", values.vista);
  for (const field of ["pisciculturaId", "estado", "desde", "hasta", "pageSize"] as const) {
    const value = values[field]?.trim();
    if (value && !(field === "estado" && value === "todos") && !(field === "pageSize" && Number(value) === EVENTO_PAGE_SIZE)) {
      search.set(field, value);
    }
  }
  if (page > 1) search.set("page", String(Math.min(page, EVENTO_LIMITS.page)));
  if (panel?.mode === "nuevo") search.set("accion", "nuevo");
  else if (panel) {
    search.set("detalle", panel.id);
    if (panel.mode !== "detalle") search.set("accion", panel.mode);
  }
  const query = search.toString();
  const hash = panel?.mode === "detalle" ? "#evento-detalle" : "";
  return `/eventos${query ? `?${query}` : ""}${hash}`;
}
