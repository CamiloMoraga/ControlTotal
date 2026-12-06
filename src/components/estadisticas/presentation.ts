import type { EstadisticasErrores, EstadisticasTipo } from "@/lib/estadisticas/search";

export const tipoVisual = {
  FALLA: { nombre: "Falla", color: "#DC2626", conteo: "fallas" },
  ALARMA: { nombre: "Alarma", color: "#D97706", conteo: "alarmas" },
  INCIDENCIA: { nombre: "Incidencia", color: "#0D9488", conteo: "incidencias" },
  SIN_TIPO: { nombre: "Sin tipo", color: "#64748B", conteo: "sinTipo" },
} as const satisfies Record<EstadisticasTipo | "SIN_TIPO", { nombre: string; color: string; conteo: string }>;

export const fieldLabels = {
  periodo: "Período", desde: "Desde", hasta: "Hasta", pisciculturaId: "Piscicultura",
  tipo: "Tipo", areaId: "Área", parametroId: "Parámetro", motivoId: "Motivo", submotivoId: "Submotivo",
  form: "Filtros",
} satisfies Record<keyof EstadisticasErrores, string>;

export const panelClass = "min-w-0 rounded-lg border border-border bg-surface p-4 sm:p-5";
export const focusClass = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
export const noEvents = "Sin eventos en el período seleccionado";

const numberFormat = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat("es-CL", { style: "percent", maximumFractionDigits: 2 });
export const chartNumber = (value: number) => numberFormat.format(value);
export const chartPercent = (value: number) => percentFormat.format(value / 100);
export const civilDate = (value: string) => value.split("-").reverse().join("/");
