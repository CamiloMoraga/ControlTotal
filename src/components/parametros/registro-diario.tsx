"use client";

import Link from "next/link";
import { alertClass, buttonPrimary, buttonSecondary } from "@/components/eventos/evento-styles";
import { HORAS, SISTEMAS } from "@/lib/parametros-rutina/constants";
import { ConfigurarPuntos, NavegacionFecha, ResponsableJornada, panel } from "./cabecera-jornada";
import { avanceSistema, columnasJornada, previsualizarDia, sistemasLabel, type JornadaRead } from "./modelo";
import { registroHref, type parseParametrosSearch } from "./ruta";
import { TablaJornada } from "./tabla-jornada";
import { useJornada } from "./use-jornada";

const aviso = "rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900";

export function RegistroDiario({ search: searchServidor, lectura }: {
  search: ReturnType<typeof parseParametrosSearch>; lectura: JornadaRead;
}) {
  const editor = useJornada(searchServidor, lectura);
  const { dia, filas, configuracion, search } = editor;
  const { fecha, hoy, sistema, fechaInvalida, sistemaInvalido } = search;
  const columnas = dia ? columnasJornada(dia, sistema, configuracion, filas) : [];
  const puntos = columnas.filter(({ codigo }) => codigo === "O2");
  const hayFilasEditadas = Object.keys(filas).length > 0;
  const calculos = dia && (hayFilasEditadas ? previsualizarDia(dia, sistema, filas, columnas) : dia.promedios);
  const resumen = calculos && calculos.find((item) => item.sistema === sistema)?.parametros;
  const retirados = puntos.filter(({ retirada, punto }) => retirada && dia?.muestras.some((m) =>
    m.sistema === sistema && m.mediciones.some((medicion) => medicion.codigo === "O2" && medicion.punto === punto))).length;
  return <div className="min-w-0 space-y-4">
    <section aria-label="Fecha y consulta de la jornada" className={panel}>
      <NavegacionFecha key={fecha} fecha={fecha} hoy={hoy} sistema={sistema} editor={editor} />
      <p role="status" className="mt-2 text-sm text-muted">{editor.esperandoSalida ? "Esperando el guardado automático…" : editor.navegando ? "Cargando jornada…" : ""}</p>
    </section>
    {(fechaInvalida || sistemaInvalido) && <p role="status" className={aviso}>
      {fechaInvalida && `La fecha de la URL no es válida. Se muestra hoy (${hoy}) en Santiago. `}
      {sistemaInvalido && "El sistema de la URL no es válido. Se muestra Hatchery. "}
      <Link href={registroHref(fecha, sistema)} className="font-semibold underline">Corregir URL</Link>
    </p>}
    {fecha !== hoy && <p className={aviso}>Consultas el día {fecha}, distinto de hoy en Santiago ({hoy}). Verifica la fecha antes de guardar.</p>}
    {editor.lecturaFallida && <p role="alert" className={alertClass}>{editor.lecturaFallida} {dia && "Se muestra la última lectura disponible de esta jornada."}</p>}
    {editor.soloLectura.length > 0 && <div role="status" className={aviso}>
      <p className="font-semibold">Solo lectura. Puedes consultar el histórico, pero no guardar.</p>
      <ul className="ml-5 list-disc">{editor.soloLectura.map((motivo) => <li key={motivo}>{motivo}</li>)}</ul>
    </div>}
    {editor.fallo && <div className={`${alertClass} flex flex-wrap items-center gap-2`}>
      <p role="alert">{editor.fallo.mensaje} {editor.fallo.tipo === "conflicto" && "El guardado de este día está en pausa hasta recargar."}</p>
      {editor.fallo.tipo === "error" && <button type="button" className={`${buttonSecondary} px-2 py-1`}
        disabled={editor.noReintentar} onClick={editor.reintentar}>Reintentar</button>}
    </div>}
    {editor.avisoGuardado && <p role="status" className={aviso}>{editor.avisoGuardado}</p>}
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={buttonSecondary} onClick={editor.recargar} disabled={editor.noRecargar}>
        {editor.lecturaFallida && !dia ? "Reintentar consulta" : "Recargar jornada"}
      </button>
      {editor.recargaEnCurso && <p role="status" className="text-sm text-muted">Actualizando jornada…</p>}
      {editor.avisoRecarga && <p role={editor.avisoRecarga.tipo === "error" ? "alert" : "status"}
        className={`text-sm ${editor.avisoRecarga.tipo === "error" ? "text-red-800" : "text-accent"}`}>{editor.avisoRecarga.mensaje}</p>}
    </div>
    <nav className="flex flex-wrap gap-2" aria-label="Sistemas del registro diario">
      {SISTEMAS.map((id) => {
        const activo = sistema === id;
        const detalle = (activo ? calculos : dia?.promedios)?.find((item) => item.sistema === id);
        return <Link key={id} href={registroHref(fecha, id)} prefetch={false} aria-current={activo ? "page" : undefined}
          className={`inline-flex items-baseline gap-2 ${activo ? buttonPrimary : buttonSecondary}`}>
          {sistemasLabel[id]}
          {detalle && <span className="text-xs tabular-nums"><span className="sr-only">Horarios con lecturas: </span>{avanceSistema(detalle.parametros)}/{HORAS.length}</span>}
        </Link>;
      })}
    </nav>
    {dia && resumen && <>
      <ResponsableJornada key={`resp:${fecha}`} editor={editor} />
      {sistema !== "HATCHERY" && <ConfigurarPuntos key={`config:${fecha}:${sistema}`} sistema={sistema} editor={editor} retirados={retirados} />}
      <TablaJornada key={`tabla:${fecha}:${sistema}`} sistema={sistema} editor={editor} puntos={puntos} resumen={resumen} />
    </>}
    {editor.quedanBorradores && <p className="text-xs text-muted">Usa los enlaces del registro para que el guardado pueda terminar antes de salir.</p>}
  </div>;
}
