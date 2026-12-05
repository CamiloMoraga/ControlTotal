import { eventoDateValue, eventoSantiagoDia, sumarEventoDias } from "@/lib/eventos/datetime";
import { eventosHref } from "@/lib/eventos/search";
import type { ReporteDiarioConsolidado } from "./queries";

export type ReporteCentro = ReporteDiarioConsolidado["pisciculturas"][number];
export type ReporteEvento = ReporteCentro["eventos"][number];
export type ReporteCabecera = ReporteDiarioConsolidado["cabecera"];
export type ReporteLectura = { id: string; data: ReporteDiarioConsolidado | null };

export function fechaReporteValida(value: unknown): value is string {
  return typeof value === "string" && value > "0001-01-01" && sumarEventoDias(value, -1) !== null;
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

export function rangoReporte({ ventana, fechaEmision, horaInicio, horaFin }: ReporteCabecera) {
  return `${fechaVisible(ventana.fechaInicioStr)} ${horaInicio} a ${fechaVisible(fechaEmision)} ${horaFin}`;
}

export function cabeceraExportacion(cabecera: ReporteCabecera) {
  return {
    titulo: `${TITULO_REPORTE} — ${SUBTITULO_REPORTE}`,
    fecha: fechaVisible(cabecera.fechaEmision),
    rango: rangoReporte(cabecera),
    responsables: RESPONSABLES_REPORTE.map((label, i) => [label, cabecera.responsables[i] || SIN_ASIGNAR] as const),
  };
}

export function editarEventoHref(evento: ReporteEvento) {
  return eventosHref({
    vista: "tarjetas", pisciculturaId: evento.pisciculturaId, dia: eventoSantiagoDia(new Date(evento.inicio)),
  }, { panel: { mode: "editar", id: evento.id } });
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
export const TURNOS_REPORTE = [["cabana", "Permanencia"], ["tarde", "Tarde"], ["noche", "Noche"]] as const;
export const RESPONSABLES_REPORTE = ["Resp. 1 · Tarde", "Resp. 2 · Noche", "Resp. 3 · Encargado de monitoreo"] as const;

function referencia(ref: { nombre: string; activo?: boolean; activa?: boolean } | null) {
  return ref ? `${ref.nombre}${(ref.activo ?? ref.activa) === false ? " (inactivo)" : ""}` : sinDato;
}

export function presentacionEvento(evento: ReporteEvento) {
  const tonos = {
    Falla: { borde: "#b91c1c", suave: "#fef2f2", tinta: "#991b1b" },
    Alarma: { borde: "#b45309", suave: "#fffbeb", tinta: "#92400e" },
    Incidencia: { borde: "#146f75", suave: "#eaf4f3", tinta: "#115e63" },
  };
  const { tipo, fin, area, valor, parametro, observacion, duracionMinutosAlCorte } = evento;
  return {
    tipo: tipo || "Sin tipo",
    estado: fin ? "Finalizado" : "En curso",
    corte: `Al corte: ${duracionAlCorte(duracionMinutosAlCorte)}`,
    tono: tipo === "Falla" || tipo === "Alarma" || tipo === "Incidencia"
      ? tonos[tipo] : { borde: "#647384", suave: "#f4f6f8", tinta: "#1e2b38" },
    titulo: tituloEvento(evento),
    area: area ? referencia(area) : null,
    valor: valor ? [valor, parametro?.unidad].filter(Boolean).join(" ") : null,
    comentario: observacion || null,
  };
}

export function parametroEvento({ parametro }: ReporteEvento) {
  return parametro?.unidad ? `${referencia(parametro)} (${parametro.unidad})` : referencia(parametro);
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
    ["Equipo / Categoría", evento.categoria ? referencia(evento.categoria) : null],
    ["Parámetro", evento.parametro ? parametroEvento(evento) : null],
    ["Condición", evento.condicion ? referencia(evento.condicion) : null],
    ["N° Ocurrencias", String(evento.ocurrencias)],
  ] as const;
}

export function tituloEvento({ submotivo, motivo, tipo }: ReporteEvento) {
  return submotivo?.nombre || motivo?.nombre || tipo || "Evento operacional";
}
