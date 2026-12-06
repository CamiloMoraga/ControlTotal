import { esFechaCivil, fechaCivilToPrisma, shiftFechaCivil } from "@/lib/bitacora/dates";
import { eventoDiaWindow, eventoSantiagoDia } from "@/lib/eventos/datetime";
import { EVENTO_LIMITS, EVENTO_PAGE_SIZE, parseEventoId } from "@/lib/eventos/validation";

export const HISTORICO_TABS = ["eventos", "camaras", "bitacora", "reportes"] as const;
export const HISTORICO_PERIODOS = ["7d", "30d", "90d", "personalizado"] as const;
export const HISTORICO_ESTADOS = ["todos", "abierto", "finalizado"] as const;
export const HISTORICO_TIPOS = ["FALLA", "ALARMA", "INCIDENCIA"] as const;
export const HISTORICO_TIPOS_CAMARA = ["INTERMITENTE", "FALLA"] as const;
const DIAS_PRESET = { "7d": 7, "30d": 30, "90d": 90 } as const;
const MAX_DIAS = 366;
const MAX_Q = 120;
const CAMPOS = ["tab", "periodo", "desde", "hasta", "pisciculturaId", "estado", "tipo", "tipoCamara", "page", "pageSize", "q"] as const;

type Campo = (typeof CAMPOS)[number];
export type HistoricoErrores = Partial<Record<Campo | "form", string>>;
export type HistoricoTab = (typeof HISTORICO_TABS)[number];
export type HistoricoFiltros = {
  periodo: (typeof HISTORICO_PERIODOS)[number];
  pisciculturaId?: string;
  estado: (typeof HISTORICO_ESTADOS)[number];
  tipo?: (typeof HISTORICO_TIPOS)[number];
  tipoCamara?: (typeof HISTORICO_TIPOS_CAMARA)[number];
  page: number;
  pageSize: number;
  q: string | null;
};
export type HistoricoVentana = {
  desdeCivil: string;
  hastaCivil: string;
  /** Instantes de Santiago: inicio inclusivo, fin exclusivo. */
  desdeInstante: Date;
  hastaInstante: Date;
  /** Límites inclusivos para columnas DATE, representados en UTC. */
  desdeDate: Date;
  hastaDate: Date;
};
export type HistoricoSearch = { tab: HistoricoTab; filtros: HistoricoFiltros; ventana: HistoricoVentana };
type ParseResult = { ok: true; data: HistoricoSearch } | { ok: false; errors: HistoricoErrores };

export function parseHistoricoSearch(raw: unknown, now = new Date()): ParseResult {
  if (raw === null || typeof raw !== "object"
    || ![Object.prototype, null].includes(Object.getPrototypeOf(raw))) {
    return { ok: false, errors: { form: "Filtros inválidos." } };
  }
  if (!Number.isFinite(now.getTime())) return { ok: false, errors: { form: "Fecha de consulta inválida." } };
  const params = raw as Record<string, unknown>;
  const input: Partial<Record<Campo, string>> = {};
  const errors: HistoricoErrores = {};
  for (const campo of CAMPOS) {
    const valor = Object.hasOwn(params, campo) ? params[campo] : undefined;
    if (typeof valor === "string") input[campo] = valor;
    else if (valor !== undefined) errors[campo] = "Indica un solo valor de texto.";
  }

  function opcion<T extends string>(campo: Campo, opciones: readonly T[]) {
    if (input[campo] === undefined) return undefined;
    const valor = opciones.find((opcion) => opcion === input[campo]);
    if (!valor) errors[campo] = "Selecciona una opción válida.";
    return valor;
  }
  function entero(campo: "page" | "pageSize", inicial: number, max: number) {
    const valor = input[campo];
    if (valor === undefined) return inicial;
    const n = Number(valor);
    if (/^[0-9]+$/.test(valor) && Number.isSafeInteger(n) && n >= 1 && n <= max) return n;
    errors[campo] = `Indica un entero entre 1 y ${max}.`;
    return inicial;
  }

  const tab = opcion("tab", HISTORICO_TABS) ?? "eventos";
  const periodo = opcion("periodo", HISTORICO_PERIODOS) ?? "30d";
  const estado = opcion("estado", HISTORICO_ESTADOS) ?? "todos";
  const tipo = opcion("tipo", HISTORICO_TIPOS);
  const tipoCamara = opcion("tipoCamara", HISTORICO_TIPOS_CAMARA);
  const pisciculturaId = parseEventoId(input.pisciculturaId) ?? undefined;
  if (input.pisciculturaId !== undefined && !pisciculturaId) errors.pisciculturaId = "Indica un UUID válido.";
  const page = entero("page", 1, EVENTO_LIMITS.page);
  const pageSize = entero("pageSize", EVENTO_PAGE_SIZE, EVENTO_LIMITS.pageSize);
  const q = input.q?.trim().replace(/\s+/g, " ") || null;
  if (q && (q.length > MAX_Q || q.includes("\0") || !q.isWellFormed())) {
    errors.q = `Indica un texto válido de hasta ${MAX_Q} caracteres.`;
  }
  for (const campo of ["desde", "hasta"] as const) {
    if (!errors[campo] && (periodo === "personalizado" || input[campo] !== undefined) && !esFechaCivil(input[campo])) {
      errors[campo] = "Indica una fecha válida (AAAA-MM-DD).";
    }
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  const hastaCivil = periodo === "personalizado" ? input.hasta ?? "" : eventoSantiagoDia(now);
  const desdeCivil = periodo === "personalizado" ? input.desde : shiftFechaCivil(hastaCivil, 1 - DIAS_PRESET[periodo]);
  const inicio = desdeCivil && eventoDiaWindow(desdeCivil);
  const fin = desdeCivil === hastaCivil ? inicio : eventoDiaWindow(hastaCivil);
  if (!desdeCivil || !inicio) errors.desde = "No se pudo determinar el inicio del período.";
  if (!fin) errors.hasta = "No se pudo determinar el fin del período.";
  if (!desdeCivil || !inicio || !fin) return { ok: false, errors };
  if (hastaCivil < desdeCivil) return { ok: false, errors: { hasta: "La fecha de fin no puede preceder al inicio." } };

  const desdeDate = fechaCivilToPrisma(desdeCivil);
  const hastaDate = fechaCivilToPrisma(hastaCivil);
  if (hastaDate.getTime() - desdeDate.getTime() >= MAX_DIAS * 86_400_000) {
    return { ok: false, errors: { hasta: `El período puede abarcar hasta ${MAX_DIAS} días.` } };
  }

  return {
    ok: true,
    data: {
      tab,
      filtros: { periodo, pisciculturaId, estado, tipo, tipoCamara, page, pageSize, q },
      ventana: { desdeCivil, hastaCivil, desdeInstante: inicio.desde, hastaInstante: fin.hasta, desdeDate, hastaDate },
    },
  };
}

export function historicoHref({ tab, filtros, ventana }: HistoricoSearch): string {
  const { periodo, page, pageSize, estado } = filtros;
  const params = new URLSearchParams({ tab, periodo });
  if (periodo === "personalizado") {
    params.set("desde", ventana.desdeCivil);
    params.set("hasta", ventana.hastaCivil);
  }
  for (const campo of ["pisciculturaId", "tipo", "tipoCamara", "q"] as const) {
    const valor = filtros[campo];
    if (valor) params.set(campo, valor);
  }
  if (estado !== "todos") params.set("estado", estado);
  if (page !== 1) params.set("page", String(page));
  if (pageSize !== EVENTO_PAGE_SIZE) params.set("pageSize", String(pageSize));
  return `/historico?${params}`;
}
