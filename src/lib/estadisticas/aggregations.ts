import { eventoDiaWindow } from "@/lib/eventos/datetime";
import { clasificarTipoEstadisticas, type EstadisticasTipo, type EstadisticasVentana } from "./search";

type Tipo = EstadisticasTipo | "SIN_TIPO";
type Nombre = { id: string; nombre: string };
type Centro = Nombre & { activa: boolean; orden: number };
type Area = Nombre & { activa: boolean };
type Motivo = Nombre & { activo: boolean };
type Submotivo = Motivo & { motivoId: string };
type Parametro = Nombre & { unidad: string | null; activo: boolean };

export type EstadisticasEvento = {
  id: string;
  inicio: Date;
  fin: Date | null;
  tipo: string | null;
  ocurrencias: number;
  piscicultura: Centro;
  area: Area | null;
  motivo: Motivo | null;
  submotivo: Submotivo | null;
  parametro: Parametro | null;
  valor: string | null;
  personal: string | null;
  observacion: string | null;
  estanques: readonly string[];
};

type Totales = { eventos: number; ocurrencias: number; ms: number };
type MotivoGrupo = { motivoId: string | null; nombre: string; eventos: number; ocurrencias: number; porcentaje: number };
type DetalleEnCurso = Omit<EstadisticasEvento, "fin" | "tipo"> & {
  tipo: Tipo; tipoOriginal: string | null; horasTranscurridas: number; horasEnPeriodo: number;
};

const horaMs = 3_600_000;
const numero = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });
const nombres = new Intl.Collator("es-CL");
const totales = (): Totales => ({ eventos: 0, ocurrencias: 0, ms: 0 });
const tipos = (): Record<Tipo, number> => ({ FALLA: 0, ALARMA: 0, INCIDENCIA: 0, SIN_TIPO: 0 });

export function formatEstadisticasNumero(valor: number) {
  return numero.format(valor);
}

export function estaEnCursoEstadisticas(evento: Pick<EstadisticasEvento, "inicio" | "fin">, now: Date) {
  return evento.fin === null && evento.inicio.getTime() <= now.getTime();
}

function acumular(total: Totales, ocurrencias: number, ms: number) {
  total.eventos++;
  total.ocurrencias += ocurrencias;
  total.ms += ms;
}

function grupo<K, V>(map: Map<K, V>, key: K, crear: () => V) {
  const actual = map.get(key);
  if (actual !== undefined) return actual;
  const nuevo = crear();
  map.set(key, nuevo);
  return nuevo;
}

function compararId(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Primer índice que cumple el predicado monótono sobre los días de la ventana.
function limite(dias: number, cumple: (indice: number) => boolean) {
  let inicio = 0;
  let fin = dias;
  while (inicio < fin) {
    const medio = inicio + Math.floor((fin - inicio) / 2);
    if (cumple(medio)) fin = medio;
    else inicio = medio + 1;
  }
  return inicio;
}

function acumuladorDiario(ventana: EstadisticasVentana) {
  const dias = ventana.dias.map((fecha) => {
    const dia = eventoDiaWindow(fecha);
    if (!dia) throw new RangeError("La ventana contiene una fecha civil inválida.");
    return { fecha, inicio: dia.desde.getTime(), fin: dia.hasta.getTime(), iniciados: 0, msExtremos: 0 };
  });
  const diferenciaEventos = Array<number>(dias.length + 1).fill(0);
  const diferenciaDiasCompletos = Array<number>(dias.length + 1).fill(0);
  return {
    agregar(inicio: number, fin: number, finEfectivo: number) {
      const primero = limite(dias.length, (i) => dias[i].fin > inicio);
      const finExclusivo = limite(dias.length, (i) => dias[i].inicio >= fin);
      if (primero >= finExclusivo) return;
      const primerDia = dias[primero];
      if (inicio >= primerDia.inicio) primerDia.iniciados++;
      diferenciaEventos[primero]++;
      diferenciaEventos[finExclusivo]--;

      const desde = Math.max(inicio, primerDia.inicio);
      if (finEfectivo <= desde) return; // Abierto a futuro: cuenta, pero no suma horas.
      const ultimo = limite(finExclusivo, (i) => dias[i].inicio >= finEfectivo) - 1;
      primerDia.msExtremos += Math.min(finEfectivo, primerDia.fin) - desde;
      if (ultimo <= primero) return;
      const ultimoDia = dias[ultimo];
      ultimoDia.msExtremos += Math.min(finEfectivo, ultimoDia.fin) - ultimoDia.inicio;
      // Los días interiores acumulan su duración real (23/24/25 h), no un día fijo.
      diferenciaDiasCompletos[primero + 1]++;
      diferenciaDiasCompletos[ultimo]--;
    },
    resultado() {
      let eventos = 0;
      let diasCompletos = 0;
      return dias.map(({ fecha, inicio, fin, iniciados, msExtremos }, i) => {
        eventos += diferenciaEventos[i];
        diasCompletos += diferenciaDiasCompletos[i];
        return {
          fecha, etiqueta: `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`, eventos, iniciados,
          horas: (msExtremos + diasCompletos * (fin - inicio)) / horaMs,
        };
      });
    },
  };
}

// La fuente provee exactamente una fila por evento ya filtrado por la ventana.
export function aggregateEstadisticasOperacionales(
  eventos: readonly EstadisticasEvento[], ventana: EstadisticasVentana, now: Date,
) {
  const desde = ventana.desde.getTime();
  const hasta = ventana.hasta.getTime();
  const ahora = now.getTime();
  const global = totales();
  const porTipo = tipos();
  const enCursoPorTipo = tipos();
  const centrosEnCurso = new Set<string>();
  const diarios = acumuladorDiario(ventana);
  const centros = new Map<string, { centro: Centro; totales: Totales; tipos: Record<Tipo, number> }>();
  const motivos = new Map<string | null, { nombre: string; eventos: number; ocurrencias: number }>();
  const parametros = new Map<string, { parametro: Parametro; totales: Totales }>();
  const enCurso: DetalleEnCurso[] = [];

  for (const evento of eventos) {
    const { inicio, fin, tipo: tipoOriginal, piscicultura, parametro, motivo, ocurrencias, ...detalle } = evento;
    const inicioMs = inicio.getTime();
    const finMs = fin?.getTime();
    const finEfectivo = finMs ?? ahora;
    const ms = Math.max(0, Math.min(hasta, finEfectivo) - Math.max(desde, inicioMs));
    const tipo = clasificarTipoEstadisticas(tipoOriginal);
    acumular(global, ocurrencias, ms);
    porTipo[tipo]++;
    diarios.agregar(inicioMs, finMs ?? Infinity, finEfectivo);

    const centro = grupo(centros, piscicultura.id, () => ({ centro: piscicultura, totales: totales(), tipos: tipos() }));
    acumular(centro.totales, ocurrencias, ms);
    centro.tipos[tipo]++;
    const grupoMotivo = grupo(motivos, motivo?.id ?? null, () =>
      ({ nombre: motivo?.nombre ?? "Sin motivo", eventos: 0, ocurrencias: 0 }));
    grupoMotivo.eventos++;
    grupoMotivo.ocurrencias += ocurrencias;
    if (parametro) {
      const fila = grupo(parametros, parametro.id, () => ({ parametro, totales: totales() }));
      acumular(fila.totales, ocurrencias, ms);
    }
    if (estaEnCursoEstadisticas(evento, now)) {
      enCursoPorTipo[tipo]++;
      centrosEnCurso.add(piscicultura.id);
      enCurso.push({
        ...detalle, inicio, tipo, tipoOriginal, piscicultura, parametro, motivo, ocurrencias,
        horasTranscurridas: (ahora - inicioMs) / horaMs, horasEnPeriodo: ms / horaMs,
      });
    }
  }

  const porPiscicultura = [...centros.values()]
    .sort((a, b) => b.totales.eventos - a.totales.eventos || a.centro.orden - b.centro.orden
      || nombres.compare(a.centro.nombre, b.centro.nombre) || compararId(a.centro.id, b.centro.id))
    .map(({ centro, totales, tipos }) => ({
      pisciculturaId: centro.id, nombre: centro.nombre, activa: centro.activa,
      fallas: tipos.FALLA, alarmas: tipos.ALARMA, incidencias: tipos.INCIDENCIA, sinTipo: tipos.SIN_TIPO,
      total: totales.eventos, ocurrencias: totales.ocurrencias, horas: totales.ms / horaMs,
    }));

  const porcentaje = (ocurrencias: number) => global.ocurrencias === 0 ? 0 : 100 * ocurrencias / global.ocurrencias;
  const motivosCompletos: MotivoGrupo[] = [...motivos].map(([motivoId, fila]) => ({
    motivoId, ...fila, porcentaje: porcentaje(fila.ocurrencias),
  })).sort((a, b) => b.ocurrencias - a.ocurrencias || b.eventos - a.eventos
    || nombres.compare(a.nombre, b.nombre) || compararId(a.motivoId ?? "", b.motivoId ?? ""));
  const tortaMotivos = motivosCompletos.slice(0, 6).map((fila) => ({ ...fila, esOtros: false }));
  if (motivosCompletos.length > 6) {
    const resto = motivosCompletos.slice(6).reduce((total, fila) => {
      total.eventos += fila.eventos;
      total.ocurrencias += fila.ocurrencias;
      return total;
    }, { eventos: 0, ocurrencias: 0 });
    tortaMotivos.push({ motivoId: null, nombre: "Otros", ...resto, porcentaje: porcentaje(resto.ocurrencias), esOtros: true });
  }
  const rankingParametros = [...parametros.values()]
    .sort((a, b) => b.totales.eventos - a.totales.eventos || b.totales.ms - a.totales.ms
      || nombres.compare(a.parametro.nombre, b.parametro.nombre) || compararId(a.parametro.id, b.parametro.id))
    .map(({ parametro, totales }) => ({
      parametroId: parametro.id, nombre: parametro.nombre, unidad: parametro.unidad, activo: parametro.activo,
      eventos: totales.eventos, ocurrencias: totales.ocurrencias, horas: totales.ms / horaMs,
    }));
  enCurso.sort((a, b) => b.inicio.getTime() - a.inicio.getTime() || compararId(b.id, a.id));
  return {
    kpis: {
      totalEventos: global.eventos, totalOcurrencias: global.ocurrencias, horasImpacto: global.ms / horaMs,
      enCurso: enCurso.length, centrosAfectados: centros.size,
    },
    porTipo, enCursoPorTipo, centrosEnCurso: centrosEnCurso.size, evolucion: diarios.resultado(),
    porPiscicultura, motivosCompletos, tortaMotivos, rankingParametros, enCurso,
  };
}
