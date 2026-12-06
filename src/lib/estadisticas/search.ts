import { eventoDiaWindow, eventoSantiagoDia, sumarEventoDias } from "@/lib/eventos/datetime";
import { eventosHref } from "@/lib/eventos/search";
import { parseEventoId, type EventoTipo } from "@/lib/eventos/validation";

export const ESTADISTICAS_PERIODOS = ["7d", "15d", "mes", "personalizado"] as const;
export const ESTADISTICAS_TIPOS = ["FALLA", "ALARMA", "INCIDENCIA"] as const;
export const ESTADISTICAS_REFERENCIAS = ["pisciculturaId", "areaId", "parametroId", "motivoId", "submotivoId"] as const;
export const ESTADISTICAS_MAX_DIAS = 366;
export type EstadisticasPeriodo = (typeof ESTADISTICAS_PERIODOS)[number];
export type EstadisticasTipo = (typeof ESTADISTICAS_TIPOS)[number];
type Referencia = (typeof ESTADISTICAS_REFERENCIAS)[number];
type Campo = Referencia | "periodo" | "desde" | "hasta" | "tipo";
export type EstadisticasErrores = Partial<Record<Campo | "form", string>>;
export type EstadisticasFiltros = Partial<Record<Referencia, string>> & { tipo?: EstadisticasTipo };
export type EstadisticasVentana = {
  desde: Date;
  hasta: Date;
  dias: readonly string[];
};
export type EstadisticasSearch = {
  periodo: EstadisticasPeriodo;
  filtros: EstadisticasFiltros;
  ventana: EstadisticasVentana;
};

export const ESTADISTICAS_TIPO_DB = {
  FALLA: "Falla", ALARMA: "Alarma", INCIDENCIA: "Incidencia",
} as const satisfies Record<EstadisticasTipo, EventoTipo>;

export function clasificarTipoEstadisticas(tipo: string | null): EstadisticasTipo | "SIN_TIPO" {
  return ESTADISTICAS_TIPOS.find((clave) => ESTADISTICAS_TIPO_DB[clave] === tipo) ?? "SIN_TIPO";
}

type ParseResult = { ok: true; data: EstadisticasSearch } | { ok: false; errors: EstadisticasErrores };

export function parseEstadisticasSearch(raw: unknown, now = new Date()): ParseResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: { form: "Filtros inválidos." } };
  }
  const params = raw as Record<string, unknown>;
  const errors: EstadisticasErrores = {};
  function read(campo: Campo) {
    const value = Object.hasOwn(params, campo) ? params[campo] : undefined;
    if (value === undefined) return "";
    if (typeof value === "string") return value;
    errors[campo] = "Indica un solo valor de texto.";
    return "";
  }

  const rawPeriodo = read("periodo");
  const periodo = rawPeriodo === "" ? "7d" : ESTADISTICAS_PERIODOS.find((value) => value === rawPeriodo);
  if (!periodo) errors.periodo = "Selecciona un período válido.";
  const rawDesde = read("desde");
  const rawHasta = read("hasta");
  const rawTipo = read("tipo");
  const tipo = ESTADISTICAS_TIPOS.find((value) => value === rawTipo);
  if (rawTipo && !tipo) errors.tipo = "Selecciona FALLA, ALARMA o INCIDENCIA.";

  const filtros: EstadisticasFiltros = tipo ? { tipo } : {};
  for (const campo of ESTADISTICAS_REFERENCIAS) {
    const value = read(campo);
    if (!value) continue;
    const id = parseEventoId(value);
    if (id) filtros[campo] = id;
    else errors[campo] = "Selecciona una referencia válida.";
  }
  if (!periodo || Object.keys(errors).length) return { ok: false, errors };

  let primero = rawDesde;
  let ultimo = rawHasta;
  if (periodo !== "personalizado") {
    ultimo = eventoSantiagoDia(now);
    primero = periodo === "mes" ? `${ultimo.slice(0, 7)}-01` : ultimo;
    if (periodo !== "mes") {
      for (let i = 0; i < (periodo === "7d" ? 6 : 14); i++) primero = sumarEventoDias(primero, -1) ?? "";
    }
  }
  const inicio = eventoDiaWindow(primero);
  const fin = primero === ultimo ? inicio : eventoDiaWindow(ultimo);
  if (!inicio) errors.desde = "Ingresa una fecha de inicio válida (AAAA-MM-DD).";
  if (!fin) errors.hasta = "Ingresa una fecha de fin válida (AAAA-MM-DD).";
  if (!inicio || !fin) return { ok: false, errors };
  if (ultimo < primero) return { ok: false, errors: { hasta: "La fecha de fin no puede preceder al inicio." } };

  const dias: string[] = [];
  let dia: string | null = primero;
  while (dia !== null && dias.length < ESTADISTICAS_MAX_DIAS) {
    dias.push(dia);
    if (dia === ultimo) return { ok: true, data: { periodo, filtros, ventana: { desde: inicio.desde, hasta: fin.hasta, dias } } };
    dia = sumarEventoDias(dia, 1);
  }
  return { ok: false, errors: { hasta: `El período puede abarcar hasta ${ESTADISTICAS_MAX_DIAS} días.` } };
}

export function estadisticasHref({ periodo, filtros, ventana }: EstadisticasSearch): string {
  const params = new URLSearchParams({ periodo });
  if (periodo === "personalizado") {
    params.set("desde", ventana.dias[0]);
    params.set("hasta", ventana.dias[ventana.dias.length - 1]);
  }
  for (const campo of [...ESTADISTICAS_REFERENCIAS, "tipo"] as const) {
    const value = filtros[campo];
    if (value) params.set(campo, value);
  }
  return `/estadisticas?${params}`;
}

function instanteParaEventos(instante: Date): string {
  const iso = instante.toISOString();
  if (!iso.startsWith("+")) return iso;
  // El fin exclusivo del 9999-12-31 cae en el año 10000 UTC. El mismo
  // instante en -12:00 tiene año 9999, que el parser de Eventos sí admite.
  const local = new Date(instante.getTime() - 12 * 60 * 60 * 1000);
  return `${local.toISOString().slice(0, -1)}-12:00`;
}

export function estadisticasEventosHref({ filtros, ventana }: EstadisticasSearch, eventoId?: string): string {
  const id = parseEventoId(eventoId);
  return eventosHref({
    vista: "tarjetas", pisciculturaId: filtros.pisciculturaId,
    desde: instanteParaEventos(ventana.desde), hasta: instanteParaEventos(ventana.hasta),
  }, { panel: id ? { mode: "detalle", id } : undefined });
}
