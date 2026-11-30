import { calcularDia, type MuestraCalculo } from "@/lib/parametros-rutina/calculations";
import {
  CODIGOS, DERIVADOS_DE_FRY, FRY_SENSORES, GENERAL, HORAS, puntoDeFamilia, puntosConfigurados,
  type Codigo, type ConfiguracionParametros, type Hora, type Sistema,
} from "@/lib/parametros-rutina/constants";
import type { JornadaParametrosDia } from "@/lib/parametros-rutina/queries";
import { parseValor, type MedicionInput } from "@/lib/parametros-rutina/validation";

export type JornadaRead = { id: string; dia: JornadaParametrosDia } | { id: string; error: string };
export type Columna = { codigo: Codigo; punto: string; retirada: boolean };
export type FilaBorrador = {
  valores: Partial<Record<string, string>>;
  flujoAbierto?: boolean;
};
export type FilasBorrador = Partial<Record<Hora, FilaBorrador>>;

export const sistemasLabel: Record<Sistema, string> = {
  HATCHERY: "Hatchery", FRY: "Fry", ONGROWING: "Ongrowing", SMOLT_1: "Smolt 1", SMOLT_2: "Smolt 2",
};
export const parametroLabel: Record<Codigo, string> = {
  TEMP: "Temperatura", PH: "pH", SALINIDAD: "Salinidad", O2: "Oxígeno",
};
export const valorInvalido = "Usa hasta ocho dígitos enteros y cuatro decimales, con coma o punto.";

export function esDerivado(sistema: Sistema, codigo: Codigo) {
  return sistema === "ONGROWING" && DERIVADOS_DE_FRY.some((item) => item === codigo);
}

export function claveMedicion({ codigo, punto }: Pick<Columna, "codigo" | "punto">) {
  return `${codigo}:${punto}`;
}

export function nombrePunto(sistema: Sistema, punto: string) {
  return sistema === "HATCHERY" || sistema === "FRY" ? punto : punto.slice("ESTANQUE_".length);
}

export function columnasTabla(sistema: Sistema): Columna[] {
  const codigos: Codigo[] = sistema === "HATCHERY" ? ["TEMP", "PH", "O2"] : ["TEMP", "PH", "SALINIDAD"];
  const generales = codigos.map((codigo) => ({ codigo, punto: GENERAL, retirada: false }));
  return sistema === "FRY"
    ? [...generales, ...FRY_SENSORES.map((punto) => ({ codigo: "O2" as const, punto, retirada: false }))]
    : generales;
}

export function puntosOxigeno(
  configuracion: ConfiguracionParametros, sistema: Sistema, muestras: readonly MuestraCalculo[], filas: FilasBorrador = {},
): Columna[] {
  const activos = puntosConfigurados(configuracion, sistema, "O2");
  const vistos = muestras.filter((m) => m.sistema === sistema)
    .flatMap((m) => m.mediciones.filter((v) => v.codigo === "O2").map((v) => v.punto));
  for (const fila of Object.values(filas)) {
    for (const clave of Object.keys(fila.valores)) if (clave.startsWith("O2:")) vistos.push(clave.slice(3));
  }
  const retirados = [...new Set(vistos)].filter((p) => !activos.includes(p) && puntoDeFamilia(sistema, "O2", p));
  if (sistema === "FRY") retirados.sort();
  else retirados.sort((a, b) => Number(nombrePunto(sistema, a)) - Number(nombrePunto(sistema, b)));
  return [...activos.map((punto) => ({ codigo: "O2" as const, punto, retirada: false })),
    ...retirados.map((punto) => ({ codigo: "O2" as const, punto, retirada: true }))];
}

export function columnasJornada(
  dia: JornadaParametrosDia, sistema: Sistema, configuracion = dia.configuracion, filas?: FilasBorrador,
) {
  const generales = columnasTabla(sistema).filter((columna) => columna.codigo !== "O2");
  return [...generales, ...puntosOxigeno(configuracion, sistema, dia.muestras, filas)];
}

export function flujoEfectivo(sistema: Sistema, muestra?: MuestraCalculo, borrador?: FilaBorrador) {
  return sistema === "ONGROWING" && (borrador?.flujoAbierto ?? (muestra?.flujoAbierto === true));
}

export function valorMedicion(muestra: MuestraCalculo | undefined, codigo: Codigo, punto: string = GENERAL) {
  return muestra?.mediciones.find((item) => item.codigo === codigo && item.punto === punto)?.valor ?? null;
}

export function valorVistaPrevia(columna: Columna, muestra?: MuestraCalculo, borrador?: FilaBorrador) {
  const previo = valorMedicion(muestra, columna.codigo, columna.punto);
  const valor = parseValor(borrador?.valores[claveMedicion(columna)]);
  return valor === undefined || (columna.retirada && valor !== null) ? previo : valor;
}

export function coberturaOxigeno(columnas: readonly Columna[], muestra?: MuestraCalculo, borrador?: FilaBorrador) {
  const activos = columnas.filter(({ codigo, retirada }) => codigo === "O2" && !retirada);
  return { presentes: activos.filter((columna) => valorVistaPrevia(columna, muestra, borrador) !== null).length, total: activos.length };
}

// `undefined` en parseValor no equivale a borrar. Solo el blanco explícito de una celda editada produce null.
export function cambiosFila(
  sistema: Sistema, columnas: readonly Columna[], muestra?: MuestraCalculo, borrador?: FilaBorrador,
) {
  const flujoAbierto = flujoEfectivo(sistema, muestra, borrador);
  const conocidas = new Set(columnas.map(claveMedicion));
  const fueraDeGrilla = Object.keys(borrador?.valores ?? {}).filter((clave) => !conocidas.has(clave));
  const invalidas: string[] = [...fueraDeGrilla];
  const mediciones: MedicionInput[] = [];
  for (const columna of columnas) {
    const { codigo, punto, retirada } = columna;
    if (flujoAbierto && esDerivado(sistema, codigo)) continue;
    const clave = claveMedicion(columna);
    const texto = borrador?.valores[clave];
    if (texto === undefined) continue;
    const valor = parseValor(texto);
    const previo = valorMedicion(muestra, codigo, punto);
    if (valor === undefined || (retirada && valor !== null && valor !== previo)) {
      invalidas.push(clave);
    } else if (valor !== previo) {
      mediciones.push({ codigo, punto, valor });
    }
  }
  return {
    mediciones, invalidas, fueraDeGrilla,
    ...(sistema === "ONGROWING" && borrador?.flujoAbierto !== undefined ? { flujoAbierto } : {}),
  };
}

export function previsualizarDia(dia: JornadaParametrosDia, sistema: Sistema, filas: FilasBorrador, columnas: readonly Columna[]) {
  const muestras: MuestraCalculo[] = dia.muestras.filter((muestra) => muestra.sistema !== sistema);
  const persistidas = new Map(dia.muestras.filter((muestra) => muestra.sistema === sistema).map((m) => [m.hora, m]));
  const activosConfirmados = puntosConfigurados(dia.configuracion, sistema, "O2");
  const editables = columnas.map((columna) => columna.retirada && activosConfirmados.includes(columna.punto)
    ? { ...columna, retirada: false } : columna);
  for (const hora of HORAS) {
    const borrador = filas[hora];
    const muestra = persistidas.get(hora);
    if (!borrador) {
      if (muestra) muestras.push(muestra);
      continue;
    }
    const cambio = cambiosFila(sistema, editables, muestra, borrador);
    const flujoAbierto = cambio.flujoAbierto ?? muestra?.flujoAbierto ?? null;
    const mediciones = new Map(muestra?.mediciones.map(({ codigo, punto, valor }) => [claveMedicion({ codigo, punto }), { codigo, punto, valor }]));
    for (const { codigo, punto, valor } of cambio.mediciones) {
      const clave = claveMedicion({ codigo, punto });
      if (valor === null) mediciones.delete(clave);
      else mediciones.set(clave, { codigo, punto, valor });
    }
    muestras.push({ sistema, hora, flujoAbierto, mediciones: [...mediciones.values()] });
  }
  return calcularDia(muestras);
}

export function avanceSistema(parametros: JornadaParametrosDia["promedios"][number]["parametros"]) {
  return HORAS.filter((hora) => parametros.some((parametro) => parametro.horas.some((detalle) => detalle.hora === hora && detalle.lecturas > 0))).length;
}

export function motivosSoloLectura(dia: JornadaParametrosDia) {
  const motivos = dia.centro.activa ? [] : ["Santa Juana está inactiva."];
  for (const codigo of CODIGOS) {
    const parametro = dia.catalogo.find((item) => item.codigo === codigo);
    if (!parametro) motivos.push(`Falta ${parametroLabel[codigo]} en el catálogo.`);
    else if (!parametro.activo) motivos.push(`${parametroLabel[codigo]} está inactivo en el catálogo.`);
  }
  return motivos;
}

// Revisiones ISO UTC canónicas de igual longitud, monotónicas para la misma jornada.
export function aceptarLectura(actual: JornadaParametrosDia | undefined, nueva: JornadaParametrosDia, explicita = false) {
  if (!actual) return true;
  if (actual.fecha !== nueva.fecha) return false;
  if (actual.updatedAt === nueva.updatedAt) return explicita;
  return nueva.updatedAt !== null && (actual.updatedAt === null || nueva.updatedAt > actual.updatedAt);
}
