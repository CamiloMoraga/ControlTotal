import {
  CATALOGO_ESTANQUES, GRUPOS_PUNTOS, puntosConfigurados,
  type Codigo, type ConfiguracionParametros, type FrySensor, type Hora, type Sistema, type SistemaEstanques,
} from "@/lib/parametros-rutina/constants";
import type { JornadaParametrosDia } from "@/lib/parametros-rutina/queries";
import {
  fryEstanquesSchema, parseConfiguracion, parseValor, responsableSchema, type MedicionInput,
} from "@/lib/parametros-rutina/validation";
import { aceptarLectura, claveMedicion, esDerivado, motivosSoloLectura, valorMedicion, type FilasBorrador, type JornadaRead } from "./modelo";

export const DEBOUNCE_JORNADA = 600;
export type Destino = "responsable" | "configuracion" | `${Sistema}:${Hora}`;
export const destinoFila = (sistema: Sistema, hora: Hora): Destino => `${sistema}:${hora}`;

export type Edicion =
  | { tipo: "responsable"; valor: string }
  | { tipo: "fry"; sensor: FrySensor; valor: string }
  | { tipo: "estanque"; sistema: SistemaEstanques; punto: string; valor: boolean }
  | { tipo: "flujo"; sistema: "ONGROWING"; hora: Hora; valor: boolean }
  | { tipo: "medicion"; sistema: Sistema; hora: Hora; codigo: Codigo; punto: string; valor: string };
type EdicionFila = Extract<Edicion, { tipo: "flujo" | "medicion" }>;
type EdicionConfig = Extract<Edicion, { tipo: "fry" | "estanque" }>;
type Trabajo = { destino: Destino; ediciones: readonly Edicion[]; vence: number };

export type Escritura = { fecha: string; expectedUpdatedAt: string | null } & (
  { responsable: string | null } | { configuracion: ConfiguracionParametros } |
  { sistema: Sistema; hora: Hora; flujoAbierto?: boolean; mediciones: MedicionInput[] }
);
export type PlanAutosave = { destino: Destino; consumidas: Edicion[]; botones: Edicion[]; escritura?: Escritura };
type LecturaJornada = Extract<JornadaRead, { dia: JornadaParametrosDia }>;
export type JornadaAutosave = {
  dia: JornadaParametrosDia;
  trabajos: readonly Trabajo[];
  vuelo?: PlanAutosave;
  fallo?: { tipo: "error" | "conflicto"; mensaje: string; plan?: PlanAutosave };
  advertencia?: { mensaje: string };
  reciente?: LecturaJornada;
  guardado?: boolean;
};

export function destinoEdicion(edicion: Edicion): Destino {
  if (edicion.tipo === "responsable") return "responsable";
  if (edicion.tipo === "fry" || edicion.tipo === "estanque") return "configuracion";
  return destinoFila(edicion.sistema, edicion.hora);
}

function claveEdicion(edicion: Edicion) {
  switch (edicion.tipo) {
    case "medicion": return claveMedicion(edicion);
    case "fry": return edicion.sensor;
    case "estanque": return `${edicion.sistema}:${edicion.punto}`;
    default: return edicion.tipo;
  }
}

export function editarTrabajo(jornada: JornadaAutosave, edicion: Edicion, vence: number): JornadaAutosave {
  const destino = destinoEdicion(edicion);
  const anterior = jornada.trabajos.find((trabajo) => trabajo.destino === destino);
  const ediciones = (anterior?.ediciones ?? []).filter((previa) => (
    claveEdicion(previa) !== claveEdicion(edicion)
    && !(edicion.tipo === "flujo" && edicion.valor && previa.tipo === "medicion" && esDerivado("ONGROWING", previa.codigo)
      // Ya se envió: el resultado debe decidir si esta identidad sigue pendiente.
      && !jornada.vuelo?.consumidas.includes(previa))
  ));
  const trabajo = { destino, vence, ediciones: [...ediciones, edicion] };
  let trabajos = anterior
    ? jornada.trabajos.map((item) => item === anterior ? trabajo : item)
    : [...jornada.trabajos, trabajo];
  if (edicion.tipo === "estanque" && !edicion.valor) {
    trabajos = trabajos.map((item) => item.ediciones.some((pendiente) => pendiente.tipo === "medicion"
      && pendiente.sistema === edicion.sistema && pendiente.codigo === "O2" && pendiente.punto === `ESTANQUE_${edicion.punto}`)
      ? { ...item, vence: 0 } : item);
  }
  return { ...jornada, trabajos };
}

export function hacerInmediato(jornada: JornadaAutosave, destino?: Destino): JornadaAutosave {
  if (!jornada.trabajos.some((trabajo) => trabajo.vence !== 0 && (!destino || trabajo.destino === destino))) return jornada;
  return { ...jornada, trabajos: jornada.trabajos.map((trabajo) => !destino || trabajo.destino === destino
    ? { ...trabajo, vence: 0 } : trabajo) };
}

function esConfig(edicion: Edicion): edicion is EdicionConfig {
  return edicion.tipo === "fry" || edicion.tipo === "estanque";
}

export function aplicarConfiguracion(base: ConfiguracionParametros, ediciones: readonly EdicionConfig[]): ConfiguracionParametros {
  if (ediciones.length === 0) return base;
  const config = { ...base, fryEstanques: { ...base.fryEstanques } };
  for (const edicion of ediciones) {
    if (edicion.tipo === "fry") config.fryEstanques[edicion.sensor] = edicion.valor;
    else {
      const grupo = GRUPOS_PUNTOS[edicion.sistema];
      const activos = new Set(config[grupo]);
      if (edicion.valor) activos.add(edicion.punto);
      else activos.delete(edicion.punto);
      config[grupo] = CATALOGO_ESTANQUES[edicion.sistema].filter((punto) => activos.has(punto));
    }
  }
  return config;
}

export function configuracionVisible(jornada: JornadaAutosave) {
  return aplicarConfiguracion(jornada.dia.configuracion,
    (jornada.trabajos.find(({ destino }) => destino === "configuracion")?.ediciones ?? [])
      .filter(esConfig).filter((edicion) => !jornada.fallo?.plan?.botones.includes(edicion)));
}

export function borradorSistema(jornada: JornadaAutosave, sistema: Sistema): FilasBorrador {
  const filas: FilasBorrador = {};
  for (const { ediciones } of jornada.trabajos) {
    for (const edicion of ediciones) {
      if ((edicion.tipo !== "medicion" && edicion.tipo !== "flujo") || edicion.sistema !== sistema) continue;
      const fila = filas[edicion.hora] ??= { valores: {} };
      if (edicion.tipo === "medicion") fila.valores[claveMedicion(edicion)] = edicion.valor;
      else if (!jornada.fallo?.plan?.botones.includes(edicion)) fila.flujoAbierto = edicion.valor;
    }
  }
  return filas;
}

function planConfig(jornada: JornadaAutosave, trabajo: Trabajo, plan: PlanAutosave, base: Pick<Escritura, "fecha" | "expectedUpdatedAt">) {
  const config = jornada.dia.configuracion;
  const cambios: EdicionConfig[] = [];
  for (const edicion of trabajo.ediciones.filter(esConfig)) {
    if (edicion.tipo === "fry") {
      const texto = fryEstanquesSchema.shape[edicion.sensor].safeParse(edicion.valor);
      if (!texto.success) continue;
      if (texto.data !== config.fryEstanques[edicion.sensor]) cambios.push({ ...edicion, valor: texto.data });
    } else {
      if (!CATALOGO_ESTANQUES[edicion.sistema].includes(edicion.punto)) continue;
      const activo = config[GRUPOS_PUNTOS[edicion.sistema]].includes(edicion.punto);
      if (activo !== edicion.valor) {
        // Si se está retirando un estanque, primero guarda lo válido que se escribió mientras estaba activo.
        if (!edicion.valor && tieneLecturaPendiente(jornada, edicion.sistema, `ESTANQUE_${edicion.punto}`)) continue;
        cambios.push(edicion);
        plan.botones.push(edicion);
      }
    }
    plan.consumidas.push(edicion);
  }
  if (cambios.length) {
    const parsed = parseConfiguracion(aplicarConfiguracion(config, cambios));
    if (parsed.ok) plan.escritura = { ...base, configuracion: parsed.data };
    else return { ...plan, consumidas: [], botones: [] };
  }
  return plan;
}

function tieneLecturaPendiente(jornada: JornadaAutosave, sistema: SistemaEstanques, punto: string) {
  return jornada.trabajos.some(({ ediciones }) => ediciones.some((edicion) => {
    if (edicion.tipo !== "medicion" || edicion.sistema !== sistema || edicion.codigo !== "O2" || edicion.punto !== punto) return false;
    const valor = parseValor(edicion.valor);
    const muestra = jornada.dia.muestras.find((m) => m.sistema === sistema && m.hora === edicion.hora);
    return valor !== undefined && valor !== valorMedicion(muestra, "O2", punto);
  }));
}

// El plan se construye al despachar, no al editar: para un campo que rebota A→B→A
// importa si B llegó a confirmarse, no si A coincidía con la base al teclear.
export function planificarAutosave(jornada: JornadaAutosave, trabajo: Trabajo): PlanAutosave {
  const plan: PlanAutosave = { destino: trabajo.destino, consumidas: [], botones: [] };
  const { dia } = jornada;
  const base = { fecha: dia.fecha, expectedUpdatedAt: dia.updatedAt };
  if (trabajo.destino === "configuracion") return planConfig(jornada, trabajo, plan, base);
  if (trabajo.destino === "responsable") {
    const edicion = trabajo.ediciones.find((item) => item.tipo === "responsable");
    if (!edicion) return plan;
    const parsed = responsableSchema.safeParse(edicion.valor);
    if (parsed.success && parsed.data !== undefined) {
      plan.consumidas.push(edicion);
      if (parsed.data !== dia.responsable) plan.escritura = { ...base, responsable: parsed.data };
    }
    return plan;
  }

  const ediciones = trabajo.ediciones.filter((edicion): edicion is EdicionFila => edicion.tipo === "medicion" || edicion.tipo === "flujo");
  if (!ediciones.length) return plan;
  const { sistema, hora } = ediciones[0];
  const muestra = dia.muestras.find((m) => m.sistema === sistema && m.hora === hora);
  const previoFlujo = muestra?.flujoAbierto === true;
  const flujo = ediciones.find((edicion) => edicion.tipo === "flujo");
  const flujoAbierto = flujo?.valor ?? previoFlujo;
  const cambioFlujo = flujo && flujoAbierto !== previoFlujo;
  if (flujo) plan.consumidas.push(flujo);
  if (cambioFlujo) plan.botones.push(flujo);
  const mediciones: MedicionInput[] = [];
  for (const edicion of ediciones) {
    if (edicion.tipo !== "medicion") continue;
    const { codigo, punto } = edicion;
    if (flujoAbierto && esDerivado(sistema, codigo)) {
      // Cubre también la edición hecha mientras se mostraba el rollback de
      // una activación fallida. Solo se descarta al confirmar el flujo.
      plan.consumidas.push(edicion);
      continue;
    }
    const valor = parseValor(edicion.valor);
    if (valor === undefined) continue;
    const previo = valorMedicion(muestra, codigo, punto);
    if (valor !== previo) {
      // Un estanque recién activado en UI espera a que se confirme el snapshot.
      if (valor !== null && !puntosConfigurados(dia.configuracion, sistema, codigo).includes(punto)) continue;
      if (mediciones.length === 256) continue;
      mediciones.push({ codigo, punto, valor });
    }
    plan.consumidas.push(edicion);
  }
  if (mediciones.length || cambioFlujo) {
    plan.escritura = { ...base, sistema, hora, mediciones, ...(cambioFlujo ? { flujoAbierto } : {}) };
  }
  return plan;
}

export function siguientePlan(jornada: JornadaAutosave, ahora: number) {
  if (jornada.fallo || jornada.vuelo || motivosSoloLectura(jornada.dia).length) return;
  for (const trabajo of jornada.trabajos) {
    if (trabajo.vence > ahora) continue;
    const plan = planificarAutosave(jornada, trabajo);
    if (plan.consumidas.length) return plan;
  }
}

function conMetadatos(dia: JornadaParametrosDia, { centro, catalogo }: JornadaParametrosDia): JornadaParametrosDia {
  return { ...dia, centro, catalogo };
}

export function confirmarPlan(
  jornada: JornadaAutosave, plan: PlanAutosave, dia?: JornadaParametrosDia, lecturaAlDespachar?: LecturaJornada,
): JornadaAutosave {
  const trabajos = jornada.trabajos.flatMap((trabajo) => {
    if (trabajo.destino !== plan.destino) return [trabajo];
    // La identidad de la edición funciona como versión por campo, no por fila.
    const ediciones = trabajo.ediciones.filter((edicion) => !plan.consumidas.includes(edicion));
    return ediciones.length ? [{ ...trabajo, ediciones }] : [];
  });
  const confirmada = dia && aceptarLectura(jornada.dia, dia, true) ? dia : undefined;
  const { reciente } = jornada;
  // El token del día no ordena cambios en centro o catálogo. Si una lectura entró
  // en vuelo, su disponibilidad prevalece aunque el éxito avance la revisión.
  const conservarLectura = reciente && (!confirmada || reciente !== lecturaAlDespachar || aceptarLectura(confirmada, reciente.dia));
  return adoptarLecturaPendiente({
    ...jornada, trabajos, vuelo: undefined, guardado: jornada.guardado || !!dia,
    dia: confirmada ? (conservarLectura ? conMetadatos(confirmada, reciente.dia) : confirmada) : jornada.dia,
    reciente: conservarLectura ? reciente : undefined,
  });
}

export function incorporarLectura(jornada: JornadaAutosave, lectura: LecturaJornada): JornadaAutosave {
  // Disponibilidad y metadatos sí se incorporan con borradores. Una revisión
  // remota distinta no se convierte en su base de edición silenciosamente.
  return adoptarLecturaPendiente({ ...jornada, dia: conMetadatos(jornada.dia, lectura.dia), reciente: lectura });
}

function adoptarLecturaPendiente(jornada: JornadaAutosave): JornadaAutosave {
  if (jornada.trabajos.length || jornada.vuelo || jornada.fallo || !jornada.reciente) return jornada;
  const { dia } = jornada.reciente;
  return { ...jornada, dia: aceptarLectura(jornada.dia, dia, true) ? dia : jornada.dia, reciente: undefined };
}
