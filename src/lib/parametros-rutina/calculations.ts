import {
  DERIVADOS_DE_FRY, HORAS, SISTEMAS, codigosPorSistema, puntoDeFamilia, type Codigo, type Hora, type Sistema,
} from "./constants";

export type MuestraCalculo = {
  sistema: Sistema;
  hora: Hora;
  flujoAbierto: boolean | null;
  mediciones: readonly { codigo: Codigo; punto: string; valor: string }[];
};

// Fracciones exactas en unidades de 1/10000. Cada nivel divide solo por los
// componentes presentes y mantiene el resultado racional hasta la proyección.
type Fraccion = { n: bigint; d: bigint };
type Valor = Fraccion | null;
export type Promedio = { valor: number | null; formato: string | null };
const CERO = BigInt(0);
const UNO = BigInt(1);
const DOS = BigInt(2);
const DIEZ = BigInt(10);
const ESCALA = BigInt(10_000);
const ESCALA_DECIMA = BigInt(1_000);

function mcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b];
  return a < CERO ? -a : a;
}

function fraccion(n: bigint, d: bigint): Fraccion {
  const divisor = mcd(n, d);
  return { n: n / divisor, d: d / divisor };
}

function decimal(value: string): Fraccion {
  const match = /^(-?)(\d{1,8})(?:\.(\d{1,4}))?$/.exec(value);
  if (!match) throw new Error("Decimal rutinario persistido inválido.");
  const [, signo, entero, parte = ""] = match;
  const unidades = BigInt(entero) * ESCALA + BigInt(parte.padEnd(4, "0"));
  return { n: signo ? -unidades : unidades, d: UNO };
}

function media(values: readonly Valor[]): { exacto: Valor; presentes: number } {
  let suma: Fraccion = { n: CERO, d: UNO };
  let presentes = 0;
  for (const value of values) {
    if (!value) continue;
    suma = fraccion(suma.n * value.d + value.n * suma.d, suma.d * value.d);
    presentes++;
  }
  return { exacto: presentes ? fraccion(suma.n, suma.d * BigInt(presentes)) : null, presentes };
}

function formatearFraccion(exacto: Fraccion): string {
  const { n, d } = exacto;
  const magnitud = n < CERO ? -n : n;
  const divisor = d * ESCALA_DECIMA;
  const decimas = magnitud / divisor + (DOS * (magnitud % divisor) >= divisor ? UNO : CERO);
  return `${n < CERO && decimas !== CERO ? "-" : ""}${decimas / DIEZ}.${decimas % DIEZ}`;
}

/** Formato half-up de un Decimal(12,4) canónico, sin pasar por coma flotante. */
export function formatearDecimalRutina(valor: string | null): string | null {
  return valor === null ? null : formatearFraccion(decimal(valor));
}

function presentar(exacto: Valor): Promedio {
  if (!exacto) return { valor: null, formato: null };
  return { valor: Number(exacto.n) / Number(exacto.d * ESCALA), formato: formatearFraccion(exacto) };
}

function calcularHora(sistema: Sistema, codigo: Codigo, hora: Hora, muestras: Map<string, MuestraCalculo>) {
  const muestra = muestras.get(`${sistema}:${hora}`);
  const derivado = sistema === "ONGROWING" && muestra?.flujoAbierto === true
    && DERIVADOS_DE_FRY.some((code) => code === codigo);
  const origen = derivado ? muestras.get(`FRY:${hora}`) : muestra;
  const mediciones = origen?.mediciones.filter((m) => m.codigo === codigo && puntoDeFamilia(origen.sistema, codigo, m.punto)) ?? [];
  const { exacto, presentes } = media(mediciones.map(({ valor }) => decimal(valor)));
  return { exacto, detalle: { hora, ...presentar(exacto), lecturas: presentes, origen: derivado ? "FRY" as const : "PROPIO" as const } };
}

function calcularDiaExacto(muestras: readonly MuestraCalculo[]) {
  const porHora = new Map(muestras.map((muestra) => [`${muestra.sistema}:${muestra.hora}`, muestra]));
  return SISTEMAS.map((sistema) => ({
    sistema,
    parametros: codigosPorSistema(sistema).map((codigo) => {
      const horas = HORAS.map((hora) => calcularHora(sistema, codigo, hora, porHora));
      const { exacto, presentes } = media(horas.map((hora) => hora.exacto));
      return { exacto, detalle: {
        codigo, ...presentar(exacto), cobertura: { presentes, total: HORAS.length },
        horas: horas.map((hora) => hora.detalle),
      } };
    }),
  }));
}

export function calcularDia(muestras: readonly MuestraCalculo[]) {
  return calcularDiaExacto(muestras).map(({ sistema, parametros }) => ({
    sistema, parametros: parametros.map(({ detalle }) => detalle),
  }));
}

// `dias` contiene los siete días de la semana civil, incluyendo días sin toma.
export function calcularSemana(dias: readonly { fecha: string; muestras: readonly MuestraCalculo[] }[]) {
  const calculados = dias.map(({ fecha, muestras }) => ({ fecha, sistemas: calcularDiaExacto(muestras) }));
  return SISTEMAS.map((sistema, sistemaIndex) => ({
    sistema,
    parametros: codigosPorSistema(sistema).map((codigo, codigoIndex) => {
      const valores = calculados.map(({ fecha, sistemas }) => ({ fecha, ...sistemas[sistemaIndex].parametros[codigoIndex] }));
      const { exacto, presentes } = media(valores.map((dia) => dia.exacto));
      return {
        codigo, ...presentar(exacto), cobertura: { presentes, total: calculados.length },
        dias: valores.map(({ fecha, detalle }) => ({ fecha, ...detalle })),
      };
    }),
  }));
}
