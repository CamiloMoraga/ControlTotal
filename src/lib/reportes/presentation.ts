import {
  eventoDateValue,
  eventoSantiagoDia,
  sumarEventoDias,
} from "@/lib/eventos/datetime";
import { eventosHref } from "@/lib/eventos/search";
import type { ReporteDiarioConsolidado } from "./queries";

export type ReporteCentro = ReporteDiarioConsolidado["pisciculturas"][number];
export type ReporteEvento = ReporteCentro["eventos"][number];
export type ReporteCabecera = ReporteDiarioConsolidado["cabecera"];
export type ReporteLectura = {
  id: string;
  data: ReporteDiarioConsolidado | null;
};

export function fechaReporteValida(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value > "0001-01-01" &&
    sumarEventoDias(value, -1) !== null
  );
}

export function reporteHref(fecha?: string) {
  return fecha ? `/reportes?${new URLSearchParams({ fecha })}` : "/reportes";
}

export function fechaVisible(fecha: string) {
  return fecha.split("-").reverse().join("/");
}

export function horaVisible(iso: string) {
  return eventoDateValue(new Date(iso)).local.slice(11, 16);
}

export function instanteVisible(iso: string) {
  const local = eventoDateValue(new Date(iso)).local;
  return `${fechaVisible(local.slice(0, 10))} ${local.slice(11, 16)}`;
}

export const ETIQUETA_RANGO_REPORTE = "Rango confirmado";
export const ETIQUETA_FECHA_REPORTE = "Fecha de Emisión";

export function rangoReporte({
  ventana,
  fechaEmision,
  horaInicio,
  horaFin,
}: ReporteCabecera) {
  return `${fechaVisible(ventana.fechaInicioStr)} ${horaInicio} a ${fechaVisible(fechaEmision)} ${horaFin}`;
}

export function cabeceraExportacion(cabecera: ReporteCabecera) {
  return {
    titulo: `${TITULO_REPORTE} — ${SUBTITULO_REPORTE}`,
    fecha: fechaVisible(cabecera.fechaEmision),
    rango: rangoReporte(cabecera),
    responsables: RESPONSABLES_REPORTE.map(
      (label, i) => [label, cabecera.responsables[i] || SIN_ASIGNAR] as const,
    ),
  };
}

export function editarEventoHref(evento: ReporteEvento) {
  return eventosHref(
    {
      vista: "tarjetas",
      pisciculturaId: evento.pisciculturaId,
      dia: eventoSantiagoDia(new Date(evento.inicio)),
    },
    { panel: { mode: "editar", id: evento.id } },
  );
}

export function duracionAlCorte(minutos: number) {
  return `${Math.floor(minutos / 60)}h ${minutos % 60}m`;
}

export const sinDato = "—";
export const SIN_ASIGNAR = "Sin asignar";
export const TITULO_REPORTE = "Reporte Control Total";
export const SUBTITULO_REPORTE = "Novedades, Fallas y Alarmas";
export const EVENTOS_VACIO = "Sin fallas ni alarmas en el período.";
export const etiquetaFallas = (total: number) => `Fallas y Alarmas (${total})`;
export const TURNOS_REPORTE = [
  ["cabana", "Permanencia"],
  ["tarde", "Tarde"],
  ["noche", "Noche"],
] as const;
export const RESPONSABLES_REPORTE = [
  "Resp. 1 · Tarde",
  "Resp. 2 · Noche",
  "Resp. 3 · Encargado de monitoreo",
] as const;

export const paletaReporte = {
  primary: "#003441",
  container: "#0F4C5C",
  soft: "#DCF5FF",
  onSoft: "#001F28",
  surface: "#F8F9FF",
  white: "#FFFFFF",
  low: "#EFF4FF",
  on: "#0B1C30",
  variant: "#40484B",
  outline: "#C0C8CB",
  critical: "#BA1A1A",
  criticalBadge: "#FFDAD5",
  onCritical: "#410002",
  criticalSoft: "#FFEDEA",
} as const;

export const tonosReporte = {
  abierto: {
    fondo: "#FFF7ED",
    borde: "#C2410C",
    pill: "#FED7AA",
    texto: "#7C2D12",
  },
  cerrado: {
    fondo: "#ECFDF5",
    borde: "#047857",
    pill: "#A7F3D0",
    texto: "#064E3B",
  },
  sinFallas: {
    fondo: "#ECFDF5",
    borde: "#A7F3D0",
    pill: "#A7F3D0",
    texto: "#064E3B",
  },
} as const;

export const tonosBadgeCentroReporte = {
  abierto: {
    fondo: paletaReporte.criticalBadge,
    texto: paletaReporte.onCritical,
  },
  cerrado: {
    fondo: tonosReporte.cerrado.fondo,
    texto: tonosReporte.cerrado.texto,
  },
  sinFallas: {
    fondo: tonosReporte.sinFallas.fondo,
    texto: tonosReporte.sinFallas.texto,
  },
} as const;

export const tonosKpiReporte = {
  activos: tonosReporte.abierto,
  sinFallas: tonosReporte.cerrado,
} as const;

export const SUBTITULO_GENERAL =
  "Consolidado operacional multi-centro · Vista General";
export const SUBTITULO_INDIVIDUAL =
  "Detalle operacional por centro · Vista Individual";

export type FiltroReporte = "all" | "alert" | "ok";

export function coincideFiltroReporte(
  centro: ReporteCentro,
  filtro: FiltroReporte,
) {
  return (
    filtro === "all" ||
    (filtro === "alert"
      ? centro.eventos.length > 0
      : centro.eventos.length === 0)
  );
}

export function resumenCentrosReporte(centros: readonly ReporteCentro[]) {
  let activos = 0,
    conIncidencias = 0,
    novedades = 0;
  for (const centro of centros) {
    if (centro.eventos.length) conIncidencias++;
    if (centro.novedades?.trim()) novedades++;
    for (const evento of centro.eventos) if (evento.fin === null) activos++;
  }
  return {
    centros: centros.length,
    activos,
    conIncidencias,
    sinFallas: centros.length - conIncidencias,
    novedades,
  };
}

export function indicadoresReporte(centros: readonly ReporteCentro[]) {
  const resumen = resumenCentrosReporte(centros);
  return [
    { key: "centros", label: "Centros", valor: resumen.centros },
    { key: "activos", label: "Incidencias activas", valor: resumen.activos },
    { key: "sinFallas", label: "Centros sin fallas", valor: resumen.sinFallas },
    { key: "novedades", label: "Novedades", valor: resumen.novedades },
  ] as const;
}

export function estadoCentroReporte(centro: ReporteCentro, individual = false) {
  const activos = centro.eventos.filter(({ fin }) => fin === null).length;
  const total = centro.eventos.length;
  if (activos)
    return {
      estado: "abierto" as const,
      etiqueta: `${activos} ${activos === 1 ? "Incidencia" : "Incidencias"}${individual ? (activos === 1 ? " activa" : " activas") : ""}`,
    };
  if (total)
    return {
      estado: "cerrado" as const,
      etiqueta: `${total} ${total === 1 ? "Finalizada" : "Finalizadas"}`,
    };
  return { estado: "sinFallas" as const, etiqueta: "Sin fallas" };
}

function referencia(
  ref: { nombre: string; activo?: boolean; activa?: boolean } | null,
) {
  return ref
    ? `${ref.nombre}${(ref.activo ?? ref.activa) === false ? " (inactivo)" : ""}`
    : sinDato;
}

export function presentacionEvento(evento: ReporteEvento) {
  const tonos = {
    Falla: { borde: "#b91c1c", suave: "#fef2f2", tinta: "#991b1b" },
    Alarma: { borde: "#b45309", suave: "#fffbeb", tinta: "#92400e" },
    Incidencia: { borde: "#146f75", suave: "#eaf4f3", tinta: "#115e63" },
  };
  const {
    tipo,
    fin,
    area,
    valor,
    parametro,
    observacion,
    duracionMinutosAlCorte,
  } = evento;
  return {
    tipo: tipo || "Sin tipo",
    estado: fin ? "Finalizado" : "En curso",
    corte: `Duración: ${duracionAlCorte(duracionMinutosAlCorte)}`,
    tono:
      tipo === "Falla" || tipo === "Alarma" || tipo === "Incidencia"
        ? tonos[tipo]
        : { borde: "#647384", suave: "#f4f6f8", tinta: "#1e2b38" },
    titulo: tituloEvento(evento),
    area: area ? referencia(area) : null,
    valor: valor ? [valor, parametro?.unidad].filter(Boolean).join(" ") : null,
    comentario: observacion || null,
  };
}

export function parametroEvento({ parametro }: ReporteEvento) {
  return parametro?.unidad
    ? `${referencia(parametro)} (${parametro.unidad})`
    : referencia(parametro);
}

export function resumenEvento(evento: ReporteEvento) {
  return [
    ["Inicio", instanteVisible(evento.inicio)],
    ["Fin", evento.fin ? instanteVisible(evento.fin) : null],
    ["Personal atiende", evento.personal],
    ["Estanques", evento.estanques.join(", ") || null],
  ] as const;
}

// Tipo, duración, área, valor y comentario tienen lugar propio en la tarjeta.
export function camposEvento(evento: ReporteEvento) {
  return [
    ["Motivo Principal", evento.motivo ? referencia(evento.motivo) : null],
    ["Sub-motivo", evento.submotivo ? referencia(evento.submotivo) : null],
    ...resumenEvento(evento),
    [
      "Equipo / Categoría",
      evento.categoria ? referencia(evento.categoria) : null,
    ],
    ["Parámetro", evento.parametro ? parametroEvento(evento) : null],
    ["Condición", evento.condicion ? referencia(evento.condicion) : null],
    ["N° Ocurrencias", String(evento.ocurrencias)],
  ] as const;
}

export function detalleVisualReporte(evento: ReporteEvento) {
  const base = presentacionEvento(evento);
  const { fin } = evento;
  const abierto = fin === null;
  const total =
    fin === null
      ? null
      : duracionAlCorte(
          Math.max(
            0,
            Math.floor((Date.parse(fin) - Date.parse(evento.inicio)) / 60_000),
          ),
        );
  return {
    ...base,
    abierto,
    estadoVisual: abierto ? ("abierto" as const) : ("cerrado" as const),
    condicion: evento.condicion ? referencia(evento.condicion) : null,
    parametro: evento.parametro ? referencia(evento.parametro) : base.titulo,
    total,
  };
}

export function camposTecnicosReporte(evento: ReporteEvento) {
  return [
    ["Inicio", instanteVisible(evento.inicio)],
    ["Fin", evento.fin === null ? "En curso" : instanteVisible(evento.fin)],
    ["Personal atiende", evento.personal || sinDato],
    [
      "Equipo / Categoría",
      evento.categoria ? referencia(evento.categoria) : sinDato,
    ],
    ["Parámetro", parametroEvento(evento)],
    ["Condición", evento.condicion ? referencia(evento.condicion) : sinDato],
    ["Estanques", evento.estanques.join(", ") || null],
    [
      "Motivo / Sub-motivo",
      [evento.motivo, evento.submotivo]
        .filter((valor) => valor !== null)
        .map(referencia)
        .join(" / ") || null,
    ],
    ["N° Ocurrencias", String(evento.ocurrencias)],
  ] as const;
}

export function tituloEvento({ submotivo, motivo, tipo }: ReporteEvento) {
  return submotivo?.nombre || motivo?.nombre || tipo || "Evento operacional";
}
