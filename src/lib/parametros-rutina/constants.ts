export const SANTA_JUANA = "SANTA_JUANA";
export const SANTIAGO_ZONE = "America/Santiago";
export const SISTEMAS = ["HATCHERY", "FRY", "ONGROWING", "SMOLT_1", "SMOLT_2"] as const;
export const HORAS = ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00"] as const;
export const CODIGOS = ["TEMP", "PH", "O2", "SALINIDAD"] as const;
export const DERIVADOS_DE_FRY = ["TEMP", "PH", "SALINIDAD"] as const;
export const GENERAL = "GENERAL";
export const SENSOR_CANONICO = /^[A-Z0-9]{1,20}$/;
export const ESTANQUE_CANONICO = /^[1-9]\d{0,5}$/;
const PREFIJO_ESTANQUE = "ESTANQUE_";

export type Sistema = typeof SISTEMAS[number];
export type Hora = typeof HORAS[number];
export type Codigo = typeof CODIGOS[number];

export const GRUPOS_PUNTOS = {
  FRY: "frySensores", ONGROWING: "ongrowingEstanques", SMOLT_1: "smolt1Estanques", SMOLT_2: "smolt2Estanques",
} as const;
export type GrupoPuntos = typeof GRUPOS_PUNTOS[keyof typeof GRUPOS_PUNTOS];
export type SistemaEstanques = Exclude<Sistema, "HATCHERY" | "FRY">;

function rangoEstanques(desde: number, hasta: number): readonly string[] {
  return Array.from({ length: hasta - desde + 1 }, (_, index) => String(desde + index));
}

export const CATALOGO_ESTANQUES = {
  ONGROWING: rangoEstanques(35, 49),
  SMOLT_1: rangoEstanques(1, 8),
  SMOLT_2: rangoEstanques(9, 20),
} as const satisfies Record<SistemaEstanques, readonly string[]>;

export const FRY_SENSORES = ["F1", "F2", "F3", "F4", "F5"] as const;
export const FRY_ESTANQUE_MAX_LENGTH = 20;
export type FrySensor = typeof FRY_SENSORES[number];
export type FryEstanques = Record<FrySensor, string>;
export type ConfiguracionParametros = Record<typeof GRUPOS_PUNTOS[SistemaEstanques], string[]> & {
  frySensores: FrySensor[];
  fryEstanques: FryEstanques;
};

export function configuracionPredeterminada(): ConfiguracionParametros {
  return {
    frySensores: [...FRY_SENSORES],
    fryEstanques: { F1: "", F2: "", F3: "", F4: "", F5: "" },
    ongrowingEstanques: [],
    smolt1Estanques: [],
    smolt2Estanques: [],
  };
}

export function codigosPorSistema(sistema: Sistema): readonly Codigo[] {
  return sistema === "HATCHERY" ? ["TEMP", "PH", "O2"] : CODIGOS;
}

// La familia es independiente de la configuración: un punto retirado
// sigue siendo válido para leer y agregar su histórico.
export function puntoDeFamilia(sistema: Sistema, codigo: Codigo, punto: string): boolean {
  if (!codigosPorSistema(sistema).includes(codigo)) return false;
  if (codigo !== "O2" || sistema === "HATCHERY") return punto === GENERAL;
  if (sistema === "FRY") return SENSOR_CANONICO.test(punto);
  return punto.startsWith(PREFIJO_ESTANQUE) && ESTANQUE_CANONICO.test(punto.slice(PREFIJO_ESTANQUE.length));
}

export function puntosConfigurados(config: ConfiguracionParametros, sistema: Sistema, codigo: Codigo): readonly string[] {
  if (!codigosPorSistema(sistema).includes(codigo)) return [];
  if (codigo !== "O2" || sistema === "HATCHERY") return [GENERAL];
  if (sistema === "FRY") return FRY_SENSORES;
  return config[GRUPOS_PUNTOS[sistema]].map((estanque) => `${PREFIJO_ESTANQUE}${estanque}`);
}
