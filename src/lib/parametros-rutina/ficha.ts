import type { Codigo, Sistema } from "./constants";

export const DIAS_FICHA = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"] as const;
export const DIAS_FICHA_ABREVIADOS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;
export const ORDEN_PARAMETROS_FICHA = ["TEMP", "PH", "SALINIDAD", "O2"] as const satisfies readonly Codigo[];

export const SISTEMAS_FICHA_LABEL: Record<Sistema, string> = {
  HATCHERY: "Hatchery", FRY: "Fry", ONGROWING: "Ongrowing", SMOLT_1: "Smolt 1", SMOLT_2: "Smolt 2",
};

export const PARAMETROS_FICHA_LABEL: Record<Codigo, string> = {
  TEMP: "Temperatura", PH: "pH", SALINIDAD: "Salinidad", O2: "Oxígeno",
};

export function ordenarParametrosFicha<T extends { codigo: Codigo }>(parametros: readonly T[]): T[] {
  return [...parametros].sort((a, b) =>
    ORDEN_PARAMETROS_FICHA.indexOf(a.codigo) - ORDEN_PARAMETROS_FICHA.indexOf(b.codigo));
}
