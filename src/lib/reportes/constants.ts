export const DEFAULT_HORA_INICIO = "07:30";
export const DEFAULT_HORA_FIN = "07:30";

// Código del seed y nombre oficial para centros históricos sin código.
export const PISCICULTURAS_REPORTE = {
  SANTA_JUANA: "Santa Juana",
  RAHUE: "Rahue",
  PCC: "PCC",
  TRAFUN: "Trafun",
  LIQUINE: "Liquiñe",
  LOS_CIPRESES: "Los Cipreses",
} as const;

// Centros del seed fuera del consolidado. Cualquier otro código queda fuera también.
export const CODIGOS_PISCICULTURAS_SOLO_CAMARAS = ["COLLIN", "LICAN", "RIO_PESCADO"] as const;

export const RESPONSABLES_MONITOREO = [
  "Camilo Moraga",
  "Jairo Rain",
  "Paola Jara L.",
  "Luciano Gonzales",
  "Nicolás Carvajal Guzmán",
] as const;

export const REPORTE_POSICIONES = ["Resp. 1 · Tarde", "Resp. 2 · Noche", "Resp. 3 · Encargado"] as const;

export const REPORTE_LIMITES = { cabana: 120, tarde: 120, noche: 120, novedades: 4000 } as const;
export const REPORTE_CAMPOS_DETALLE = ["cabana", "tarde", "noche", "novedades"] as const;
export type ReporteDetalleField = (typeof REPORTE_CAMPOS_DETALLE)[number];
export type ReporteResponsables = [string, string, string];

export function leerReporteResponsables(nombres: readonly string[]): ReporteResponsables {
  return [nombres[0] ?? "", nombres[1] ?? "", nombres[2] ?? ""];
}
