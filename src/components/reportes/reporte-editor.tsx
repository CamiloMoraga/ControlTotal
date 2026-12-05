"use client";

import { flushSync } from "react-dom";
import { useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { alertClass, buttonSecondary, inputClass } from "@/components/eventos/evento-styles";
import { sumarEventoDias } from "@/lib/eventos/datetime";
import { valorBorrador, valorConfirmado, type ColaReporte, type ReporteEdicion } from "@/lib/reportes/autosave-ui";
import { REPORTE_LIMITES, RESPONSABLES_MONITOREO } from "@/lib/reportes/constants";
import { entregarReportePng, generarReportePng, nombreReportePng } from "@/lib/reportes/export-png";
import { editarFormatoNovedades } from "@/lib/reportes/novedades-ui";
import {
  coincideFiltroReporte, estadoCentroReporte, fechaReporteValida, horaVisible, reporteHref, RESPONSABLES_REPORTE,
  resumenCentrosReporte, SIN_ASIGNAR, sinDato, TURNOS_REPORTE,
  type FiltroReporte, type ReporteCentro, type ReporteLectura,
} from "@/lib/reportes/presentation";
import type { ReporteDiarioConsolidado } from "@/lib/reportes/queries";
import {
  EstadoCentroReporte, etiquetaTurno, IdentidadReporte, IndicadoresReporte, NovedadesFormateadas,
  ReporteEventos, ReporteImpresion, tarjetaTurno,
} from "./reporte-contenido";
import { useReporte } from "./use-reporte";

type Estado = ReturnType<ColaReporte["snapshot"]>;
type Editor = { cola: ColaReporte; estado: Estado; ocupado: boolean };
type Novedad = { centro: string; campo: "novedades"; valor: string };
type Formato = "negrita" | "vineta";
type FormatoNovedades = {
  registrar: (control: HTMLTextAreaElement, centro: string) => void;
  aplicar: (tipo: Formato) => void;
  esBarra: (control: EventTarget | null) => boolean;
};

const panel = "reporte-panel min-w-0 space-y-4 rounded-xl border p-4 sm:p-5";
const posiciones = [0, 1, 2] as const;
const botonReporte = "rounded-md border px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60";
const botonBlanco = `${botonReporte} reporte-boton`;
const botonCopiar = `${botonBlanco} reporte-boton-principal`;
const botonDescargar = `${botonBlanco} reporte-boton-descarga`;
const botonPdf = `${botonBlanco} reporte-boton-pdf`;

function AccionesPng({ exportar, disabled, centro }: {
  exportar: (copiar: boolean, centro?: string) => void; disabled: boolean; centro?: ReporteCentro;
}) {
  return <div role="group" aria-label={centro ? `PNG de ${centro.nombre}` : "PNG general"} className="flex flex-wrap gap-2">
    <button type="button" className={botonCopiar} disabled={disabled}
      onClick={() => exportar(true, centro?.pisciculturaId)}>Copiar PNG{centro ? "" : " general"}</button>
    <button type="button" className={botonDescargar} disabled={disabled}
      onClick={() => exportar(false, centro?.pisciculturaId)}>Descargar PNG{centro ? "" : " general"}</button>
  </div>;
}

function NovedadesEditor({ edicion, editor, formato }: { edicion: Novedad; editor: Editor; formato: FormatoNovedades }) {
  const id = useId();
  const valor = valorBorrador(editor.estado, edicion);

  return <div className={tarjetaTurno}>
    <label htmlFor={id} className={etiquetaTurno}>Novedades</label>
    <textarea id={id} aria-describedby={`${id}-ayuda`} aria-keyshortcuts="Alt+Shift+B Alt+Shift+L"
      rows={4} maxLength={REPORTE_LIMITES.novedades} className={inputClass} value={valor}
      onFocus={(event) => formato.registrar(event.currentTarget, edicion.centro)}
      onSelect={(event) => formato.registrar(event.currentTarget, edicion.centro)}
      onChange={(event) => {
        formato.registrar(event.currentTarget, edicion.centro);
        editor.cola.editar({ ...edicion, valor: event.currentTarget.value });
      }}
      onKeyDown={(event) => {
        const tecla = event.code === "KeyB" ? "b" : event.code === "KeyL" ? "l" : event.key.toLowerCase();
        if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || !["b", "l"].includes(tecla)) return;
        event.preventDefault();
        formato.registrar(event.currentTarget, edicion.centro);
        formato.aplicar(tecla === "b" ? "negrita" : "vineta");
      }}
      onBlur={(event) => {
        formato.registrar(event.currentTarget, edicion.centro);
        if (!formato.esBarra(event.relatedTarget)) editor.cola.blur(edicion);
      }} />
    <p id={`${id}-ayuda`} className="reporte-secundario text-xs">Formato: Alt+Mayús+B para negrita; Alt+Mayús+L para viñetas.</p>
    {valor && <div className="reporte-panel mt-2 rounded border p-2 text-sm">
      <p className="reporte-secundario mb-1 text-xs font-semibold">Vista previa</p>
      <NovedadesFormateadas texto={valor} />
    </div>}
  </div>;
}

function CentroReporte({ centro, editor, disabled, acciones, formato }: {
  centro: ReporteCentro; editor: Editor; disabled: boolean; acciones: ReactNode; formato: FormatoNovedades;
}) {
  const editable = centro.activa || centro.id !== null;
  return <article data-tono={estadoCentroReporte(centro).estado} className="reporte-centro min-w-0 rounded-xl border">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b p-4 sm:p-6">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="reporte-titulo text-lg font-bold wrap-anywhere">{centro.nombre}</h3>
        <EstadoCentroReporte centro={centro} />
        {!centro.activa && <span className="reporte-pill">Centro histórico (inactivo)</span>}
      </div>
      {acciones}
    </header>
    <div className="space-y-4 p-3 sm:p-6">
      {editable ? <fieldset disabled={disabled} className="min-w-0 space-y-3">
        <legend className="sr-only">Turnos y novedades de {centro.nombre}</legend>
        <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
          {TURNOS_REPORTE.map(([campo, label]) => {
            const edicion = { centro: centro.pisciculturaId, campo, valor: "" } as const;
            return <label key={campo} className={`${tarjetaTurno} max-sm:p-1.5 wrap-anywhere`}>
              <span className={etiquetaTurno}>{label}</span>
              <input className={`${inputClass} reporte-turno-input placeholder:italic`} placeholder={SIN_ASIGNAR} maxLength={REPORTE_LIMITES[campo]}
                value={valorBorrador(editor.estado, edicion)}
                onChange={(event) => editor.cola.editar({ ...edicion, valor: event.currentTarget.value })}
                onBlur={() => editor.cola.blur(edicion)} />
            </label>;
          })}
        </div>
        <NovedadesEditor editor={editor} formato={formato} edicion={{ centro: centro.pisciculturaId, campo: "novedades", valor: "" }} />
      </fieldset> : <p className="text-sm text-muted">Solo lectura: este centro inactivo no tiene detalle guardado.</p>}
      <ReporteEventos centro={centro} />
    </div>
  </article>;
}

function CabeceraReporte({ editor, data, disabled, ir }: {
  editor: Editor; data: ReporteDiarioConsolidado; disabled: boolean; ir: (href: string) => void;
}) {
  const { cabecera } = data;
  const { fechaEmision } = cabecera;
  const anterior = sumarEventoDias(fechaEmision, -1);
  const siguiente = sumarEventoDias(fechaEmision, 1);
  const noNavegar = editor.ocupado || editor.estado.refrescando || !!editor.estado.fallo;
  return <header className={panel}>
    <IdentidadReporte cabecera={cabecera} />
    <div className="flex flex-wrap items-end gap-2">
      <label className="text-sm font-medium">Fecha de cierre
        <input className={`${inputClass} reporte-mono`} type="date" min="0001-01-02" max="9999-12-31" value={fechaEmision} disabled={noNavegar}
          onChange={(event) => {
            const fecha = event.currentTarget.value;
            if (fechaReporteValida(fecha) && fecha !== fechaEmision) ir(reporteHref(fecha));
          }} />
      </label>
      <button className={botonBlanco} type="button" disabled={noNavegar || !fechaReporteValida(anterior)}
        onClick={() => { if (anterior) ir(reporteHref(anterior)); }}>Día anterior</button>
      <button className={botonBlanco} type="button" disabled={noNavegar || !siguiente}
        onClick={() => { if (siguiente) ir(reporteHref(siguiente)); }}>Día siguiente</button>
      <button className={botonBlanco} type="button" disabled={noNavegar}
        onClick={() => ir(reporteHref())}>Cierre vigente</button>
    </div>
    <fieldset disabled={disabled} className="grid gap-2 sm:grid-cols-2">
      <legend className="sr-only">Horarios</legend>
      {(["horaInicio", "horaFin"] as const).map((campo) => {
        const edicion = { campo, valor: "" };
        const valor = valorBorrador(editor.estado, edicion);
        const fallo = editor.estado.fallo;
        const envio = fallo?.plan?.entrada;
        const error = !valor ? "Ingresa una hora válida."
          : fallo?.campo === campo && envio && !("pisciculturaId" in envio) && envio.patch[campo] === valor
            ? fallo.mensaje : undefined;
        return <label key={campo} className="min-w-0 text-sm font-medium">{campo === "horaInicio" ? "Hora de inicio" : "Hora de cierre"}
          <input className={`${inputClass} reporte-mono`} type="time" required value={valor} aria-invalid={!!error || undefined}
            aria-describedby={error ? `reporte-${campo}-error` : undefined}
            onChange={(event) => editor.cola.editar({ ...edicion, valor: event.currentTarget.value })}
            onBlur={() => editor.cola.blur(edicion)} />
          {error && <span id={`reporte-${campo}-error`} className="mt-1 block text-xs text-red-800">{error}</span>}
        </label>;
      })}
    </fieldset>
    <fieldset disabled={disabled} className={`${tarjetaTurno} grid gap-3 sm:grid-cols-3 xl:grid-cols-[auto_repeat(3,minmax(0,1fr))] xl:items-center`}>
      <legend className="sr-only">Responsables</legend>
      <span aria-hidden="true" className={`${etiquetaTurno} sm:col-span-3 xl:col-span-1`}>Responsables</span>
      {posiciones.map((slot) => {
        const edicion = { campo: "responsables", slot, valor: "" } as const;
        const valor = valorBorrador(editor.estado, edicion);
        return <label key={slot} className="min-w-0 text-sm font-medium">{RESPONSABLES_REPORTE[slot]}{slot === 2 && " · opcional"}
          <select className={inputClass} value={valor}
            onChange={(event) => editor.cola.editar({ ...edicion, valor: event.currentTarget.value }, true)}>
            <option value="">{SIN_ASIGNAR}{slot === 2 && " (opcional)"}</option>
            {valor && !RESPONSABLES_MONITOREO.some((nombre) => nombre === valor) &&
              <option value={valor}>{valor} (histórico)</option>}
            {RESPONSABLES_MONITOREO.map((nombre) => <option key={nombre} value={nombre}>{nombre}</option>)}
          </select>
        </label>;
      })}
    </fieldset>
  </header>;
}

function etiquetaBorrador(edicion: ReporteEdicion, data: ReporteDiarioConsolidado) {
  if ("centro" in edicion) {
    const centro = data.pisciculturas.find(({ pisciculturaId }) => pisciculturaId === edicion.centro);
    return `${centro?.nombre ?? "Centro fuera del período"} · ${TURNOS_REPORTE.find(([campo]) => campo === edicion.campo)?.[1] ?? "Novedades"}`;
  }
  if ("slot" in edicion) return RESPONSABLES_REPORTE[edicion.slot];
  return edicion.campo === "horaInicio" ? "Hora de inicio" : "Hora de cierre";
}

function EstadoGuardado({ editor }: { editor: Editor }) {
  const { estado, cola, ocupado } = editor;
  const { data, fallo, guardando, refrescando, guardado, borradores } = estado;
  return <div className="space-y-2">
    <p role="status" className="text-sm font-medium text-muted">
      {refrescando ? "Actualizando la lectura…" : fallo ? "Guardado en pausa" : guardando ? "Guardando…"
        : borradores.size ? "Cambios pendientes" : guardado ? `Guardado ${horaVisible(guardado)}` : "Sin cambios pendientes"}
    </p>
    {fallo && <div className={alertClass}>
      <p role="alert">{fallo.mensaje}</p>
      {fallo.tipo === "revision" && data && borradores.size > 0 && <dl className="my-2 space-y-2">
        {[...borradores].map(([clave, { edicion }]) => <div key={clave} className="rounded border border-red-200 bg-surface p-2">
          <dt className="font-semibold">{etiquetaBorrador(edicion, data)}</dt>
          <dd className="whitespace-pre-wrap wrap-anywhere"><strong>Vigente:</strong> {valorConfirmado(data, edicion) || sinDato}</dd>
          <dd className="whitespace-pre-wrap wrap-anywhere"><strong>Tu borrador:</strong> {edicion.valor || sinDato}</dd>
        </div>)}
      </dl>}
      <div className="mt-2 flex flex-wrap gap-2">
        {fallo.tipo === "reintento" || fallo.tipo === "revision" ? <>
          <button className={buttonSecondary} disabled={ocupado || guardando || refrescando} type="button" onClick={cola.reintentar}>
            {fallo.tipo === "reintento" ? "Reintentar guardado" : borradores.size ? "Aplicar mis borradores" : "Continuar con la revisión vigente"}
          </button>
          {borradores.size > 0 && <button className={buttonSecondary} disabled={ocupado || guardando || refrescando}
            type="button" onClick={cola.descartar}>Descartar borradores</button>}
        </> : <button className={buttonSecondary} disabled={ocupado || guardando || refrescando} type="button"
          onClick={() => void cola.recargar()}>{fallo.tipo === "incierto" ? "Recargar antes de reintentar" : "Recargar reporte"}</button>}
      </div>
    </div>}
  </div>;
}

export function ReporteEditor({ fecha, lectura, fechaInvalida = false }: {
  fecha: string; lectura: ReporteLectura; fechaInvalida?: boolean;
}) {
  const editor = useReporte(fecha, lectura);
  const { cola, estado, ocupado, usarConfirmado, ir } = editor;
  const { data, refrescando, fallo } = estado;
  const [aviso, setAviso] = useState<{ error?: boolean; texto: string }>();
  const [impresion, setImpresion] = useState<ReporteDiarioConsolidado | null>(null);
  const [filtro, setFiltro] = useState<FiltroReporte>("all");
  const [centroFormato, setCentroFormato] = useState<string>();
  const [avisoFormato, setAvisoFormato] = useState("");
  const barra = useRef<HTMLDivElement>(null);
  const seleccion = useRef<{ control: HTMLTextAreaElement; centro: string; inicio: number; fin: number } | null>(null);
  const exportando = useRef(false);
  const noExportar = ocupado || refrescando || !!fallo;
  const noEditar = ocupado || refrescando || (!!fallo && fallo.tipo !== "reintento");
  const centroElegido = data?.pisciculturas.find(({ activa, id, pisciculturaId }) =>
    (activa || id !== null) && pisciculturaId === centroFormato);
  const centroFormatoVisible = centroElegido && coincideFiltroReporte(centroElegido, filtro) ? centroElegido : null;

  function cambiarFiltro(siguiente: FiltroReporte) {
    const actual = seleccion.current;
    if (actual && (!centroElegido || !coincideFiltroReporte(centroElegido, siguiente))) {
      cola.blur({ centro: actual.centro, campo: "novedades", valor: "" });
      seleccion.current = null;
      setCentroFormato(undefined);
      setAvisoFormato("");
    }
    setFiltro(siguiente);
  }

  const formato: FormatoNovedades = {
    registrar(control, centro) {
      seleccion.current = { control, centro, inicio: control.selectionStart, fin: control.selectionEnd };
      setCentroFormato(centro);
    },
    esBarra: (control) => control instanceof Node && !!barra.current?.contains(control),
    aplicar(tipo) {
      const actual = seleccion.current;
      if (!actual || noEditar || !actual.control.isConnected || actual.control.matches(":disabled")) return;
      const { control, inicio, fin, centro } = actual;
      const cambio = editarFormatoNovedades(control.value, Math.min(inicio, control.value.length), Math.min(fin, control.value.length), tipo);
      if (cambio.texto.length > REPORTE_LIMITES.novedades) {
        setAvisoFormato("El formato supera el máximo de 4000 caracteres.");
        return;
      }
      setAvisoFormato("");
      flushSync(() => cola.editar({ centro, campo: "novedades", valor: cambio.texto }));
      control.focus();
      control.setSelectionRange(cambio.inicio, cambio.fin);
      formato.registrar(control, centro);
    },
  };
  const avisoFecha = fechaInvalida && <p role="status" className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-muted">
    La fecha solicitada no es válida. Se muestra el cierre vigente al abrir el reporte.{" "}
    <Link className="font-medium text-accent underline" href={reporteHref(fecha)}>Abrir este día</Link>.
  </p>;

  function exportar(copiar: boolean, centroId?: string) {
    if (exportando.current || ocupado || refrescando || fallo) return;
    exportando.current = true;
    setAviso(undefined);
    const archivo = usarConfirmado(async (confirmado) => {
      const centro = confirmado.pisciculturas.find(({ pisciculturaId }) => pisciculturaId === centroId);
      if (centroId && !centro) throw new Error("Centro fuera del período confirmado.");
      return { nombre: nombreReportePng(confirmado.cabecera.fechaEmision, centro), blob: await generarReportePng(confirmado, centroId) };
    }).then((resultado) => {
      if (!resultado) throw new Error("No hay una lectura confirmada.");
      return resultado;
    });
    void entregarReportePng(archivo, copiar).then((resultado) => setAviso({ texto:
      resultado === "copiado" ? "PNG copiado al portapapeles."
        : resultado === "fallback" ? "No se pudo copiar el PNG. Se inició la descarga." : "Se inició la descarga del PNG.",
    })).catch(() => setAviso({ error: true, texto:
      "No se pudo exportar el PNG completo. Si el problema persiste, usa un PNG por piscicultura o exporta a PDF.",
    })).finally(() => { exportando.current = false; });
  }

  function imprimir() {
    if (exportando.current) return;
    void usarConfirmado((confirmado) => {
      flushSync(() => setImpresion(confirmado));
      try {
        window.print();
      } finally {
        setImpresion(null);
      }
    });
  }

  if (!data) return <div className="reporte"><div className={panel}>
    <IdentidadReporte />
    {avisoFecha}
    {!fallo && <div className={alertClass}>
      <p role="alert">No se pudo cargar el reporte.</p>
      <button type="button" className={`${buttonSecondary} mt-2`} disabled={refrescando}
        onClick={() => void cola.recargar()}>Reintentar consulta</button>
    </div>}
    <EstadoGuardado editor={editor} />
    <Link href={reporteHref()} prefetch={false} className="text-sm text-accent underline">Ir al cierre vigente</Link>
  </div></div>;

  const paraImprimir = impresion ?? (!noExportar && !estado.guardando && !estado.borradores.size ? data : null);
  const resumen = resumenCentrosReporte(data.pisciculturas);
  const centrosVisibles = data.pisciculturas.filter((centro) => coincideFiltroReporte(centro, filtro));
  const filtros = [
    ["all", "Todos", resumen.centros],
    ["alert", "Con incidencias", resumen.conIncidencias],
    ["ok", "Sin fallas", resumen.sinFallas],
  ] as const;
  return <div className="reporte">
    <div className="reporte-solo-pantalla space-y-4">
      {avisoFecha}
      <CabeceraReporte editor={editor} data={data} disabled={noEditar} ir={ir} />
      <IndicadoresReporte centros={data.pisciculturas} />
      {aviso && <p role={aviso.error ? "alert" : "status"} className={aviso.error ? alertClass : "text-sm text-accent"}>{aviso.texto}</p>}
      {(refrescando || fallo?.tipo === "refresco") && <p className="text-sm text-muted">
        Los eventos y centros corresponden a la última consulta completa hasta que se actualice la lectura.
      </p>}
      <section aria-labelledby="reporte-estado-centros" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
            <h2 id="reporte-estado-centros" className="reporte-titulo text-lg font-bold">Estado por centro</h2>
            <div role="group" aria-label="Filtrar centros en pantalla" className="flex flex-wrap gap-2">
              {filtros.map(([key, etiqueta, conteo]) => <button key={key} type="button" className={botonBlanco}
                aria-pressed={filtro === key} onClick={() => cambiarFiltro(key)}>
                {etiqueta} (<span className="reporte-mono">{conteo}</span>)
              </button>)}
            </div>
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            <AccionesPng exportar={exportar} disabled={noExportar} />
            <button type="button" className={botonPdf} disabled={noExportar} onClick={imprimir}>Exportar PDF</button>
          </div>
        </div>
        <div className="reporte-panel flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
          <div ref={barra} role="group" aria-label="Formato de novedades" className="flex flex-wrap items-center gap-2"
            onBlur={(event) => {
              const actual = seleccion.current;
              if (actual && event.relatedTarget !== actual.control && !formato.esBarra(event.relatedTarget)) {
                cola.blur({ centro: actual.centro, campo: "novedades", valor: "" });
              }
            }}>
            <button type="button" className={botonBlanco} disabled={noEditar || !centroFormatoVisible}
              onMouseDown={(event) => event.preventDefault()} onClick={() => formato.aplicar("negrita")}>
              <span aria-hidden="true" className="mr-1 font-bold">B</span>
              <strong>Negrita</strong>
            </button>
            <button type="button" className={botonBlanco} disabled={noEditar || !centroFormatoVisible}
              onMouseDown={(event) => event.preventDefault()} onClick={() => formato.aplicar("vineta")}>
              <span aria-hidden="true">• </span>Viñetas
            </button>
            <span className="min-w-0 text-sm wrap-anywhere text-muted">
              {centroFormatoVisible ? `Novedades: ${centroFormatoVisible.nombre}` : "Enfoca las novedades de un centro para aplicar formato."}
            </span>
            {avisoFormato && <p role="alert" className="text-sm text-red-800">{avisoFormato}</p>}
          </div>
          <EstadoGuardado editor={editor} />
        </div>
        <div className="grid items-start gap-6 lg:grid-cols-2">
          {centrosVisibles.map((centro) => <CentroReporte key={centro.pisciculturaId} centro={centro} editor={editor} disabled={noEditar}
            formato={formato} acciones={<AccionesPng exportar={exportar} disabled={noExportar} centro={centro} />} />)}
        </div>
        {!centrosVisibles.length && <p className={panel} role="status">{resumen.centros
          ? "No hay centros que coincidan con este filtro." : "No hay pisciculturas para este período."}</p>}
      </section>
    </div>
    {paraImprimir ? <ReporteImpresion data={paraImprimir} /> : <p className="reporte-solo-impresion">
      La impresión no está disponible hasta confirmar todos los cambios del reporte.
    </p>}
  </div>;
}
