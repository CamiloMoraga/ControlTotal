export const BITACORA_PISCICULTURA_CODIGOS = ["SANTA_JUANA", "RAHUE", "PCC"] as const;
export type BitacoraPisciculturaCodigo = (typeof BITACORA_PISCICULTURA_CODIGOS)[number];

export const MAX_TURNO_BITACORA_LENGTH = 500;
export const MAX_CONTENIDO_BITACORA_LENGTH = 10_000;
export const BITACORA_CAMPOS = ["cabana", "tarde", "noche", "contenido"] as const;
export type BitacoraCampo = (typeof BITACORA_CAMPOS)[number];

export function esCodigoBitacora(codigo: string | null): codigo is BitacoraPisciculturaCodigo {
  return BITACORA_PISCICULTURA_CODIGOS.some((permitido) => permitido === codigo);
}
