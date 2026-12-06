"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  actualizarNotaCamaraAction, actualizarNotaCentroCamarasAction, cambiarEstadoCamaraAction,
} from "@/app/(app)/camaras/actions";
import {
  fechaHoraCamarasSantiago, generarPngCamarasGeneral, generarPngCamarasPiscicultura,
} from "@/lib/camaras/export-png";
import type { MonitorCamaras as Snapshot } from "@/lib/camaras/queries";
import { duracionCamaraMinutos, formatearDuracionCamara, type ResumenCamaras } from "@/lib/camaras/stats";
import type { EstadoCamara } from "@/lib/camaras/validation";
import { BotonesPngCamaras } from "./botones-png";
import { AvisoEscrituraCamara, inputCamara, useEscrituraCamara, type AvisoCamara } from "./controles-camaras";
import { filtrarMonitorCamaras } from "./filtros-monitor";
import { NotaCamara } from "./nota-camara";

type Centro = Snapshot["pisciculturas"][number];
type Camara = Centro["camaras"][number];

const estados = {
  OK: { etiqueta: "OK", control: "OK", color: "bg-emerald-50 text-emerald-900" },
  INTERMITENTE: { etiqueta: "Intermitente", control: "Interm.", color: "bg-amber-100 text-amber-950" },
  FALLA: { etiqueta: "Falla", control: "Falla", color: "bg-rose-100 text-rose-900" },
} satisfies Record<EstadoCamara, { etiqueta: string; control: string; color: string }>;
const opcionesEstado = ["OK", "INTERMITENTE", "FALLA"] as const;

function useReloj(serverNowIso: string) {
  const [tick, setTick] = useState<{ base: string; ms: number }>();
  useEffect(() => {
    const base = Date.parse(serverNowIso);
    const inicio = performance.now();
    const id = window.setInterval(() => setTick({ base: serverNowIso, ms: base + performance.now() - inicio }), 60_000);
    return () => window.clearInterval(id);
  }, [serverNowIso]);
  return tick?.base === serverNowIso ? new Date(tick.ms) : new Date(serverNowIso);
}

function Resumen({ datos, global = false }: { datos: ResumenCamaras; global?: boolean }) {
  const metricas = [
    ...(global ? [["Total activas", datos.totalActivas]] : []),
    ["OK", datos.ok],
    [global ? "Intermitentes" : "Interm.", datos.intermitentes],
    ["Fallas", datos.fallas],
    [global ? "% Afectación" : "Afectación", `${datos.porcentajeAfectacion}%`],
  ];
  return <dl aria-label={global ? "Resumen global" : "Resumen de la piscicultura"} className="flex flex-wrap gap-x-5 gap-y-2">
    {metricas.map(([etiqueta, valor], indice) => <div key={etiqueta} className={
      indice === metricas.length - 1 && datos.porcentajeAfectacion > 0 ? "rounded-md bg-amber-100 px-2 text-amber-950" : ""
    }>
      <dt className="text-xs">{etiqueta}</dt>
      <dd className="text-sm font-bold tabular-nums">{valor}</dd>
    </div>)}
  </dl>;
}

function FilaCamara({ camara, ahora, oculta, onCambio }: {
  camara: Camara; ahora: Date; oculta: boolean; onCambio: (aviso: AvisoCamara) => void;
}) {
  const { ocupado, aviso, ejecutar } = useEscrituraCamara();
  const incidencia = camara.incidenciaActiva;

  async function cambiar(estado: EstadoCamara) {
    if (ocupado || estado === camara.estado) return;
    await ejecutar(() => cambiarEstadoCamaraAction({ camaraId: camara.id, estado }),
      `Estado actualizado para ${camara.nombre}.`, onCambio);
  }

  return <li hidden={oculta} className="py-2 px-3">
    <NotaCamara nota={camara.nota} etiqueta={`nota de ${camara.nombre}`} ocupado={ocupado} invalida={aviso?.field === "nota"}
      onSave={(nota) => ejecutar(() => actualizarNotaCamaraAction({ camaraId: camara.id, nota }), "Nota de cámara guardada.")}
      disponerEnFila={(resumen, editor) => <>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{camara.nombre}</h3>
              <span className={`max-w-full rounded-full px-2 py-0.5 text-xs font-bold [overflow-wrap:anywhere] ${estados[camara.estado].color}`}>
                {estados[camara.estado].etiqueta}
              </span>
            </div>
            {incidencia && <p className="mt-0.5 text-xs text-muted tabular-nums">
              Desde <time dateTime={incidencia.inicio}>{fechaHoraCamarasSantiago(new Date(incidencia.inicio), false)}</time>
              {" · Duración "}{formatearDuracionCamara(duracionCamaraMinutos(incidencia.inicio, ahora))}
            </p>}
            {resumen}
          </div>
          <div aria-label={`Estado de ${camara.nombre}`} role="group" aria-busy={ocupado}
            className="inline-flex shrink-0 divide-x divide-border rounded-md border border-border bg-surface">
            {opcionesEstado.map((estado) => <button type="button" key={estado} aria-label={estados[estado].etiqueta}
              aria-pressed={camara.estado === estado} aria-disabled={camara.estado === estado} disabled={ocupado}
              className={`py-1 px-2 text-xs font-semibold focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-accent ${
                camara.estado === estado ? estados[estado].color : "enabled:hover:bg-background"
              } disabled:opacity-60`} onClick={() => cambiar(estado)}>{estados[estado].control}</button>)}
          </div>
        </div>
        {editor}
      </>} />
    <p role="status" className={ocupado ? "mt-1 text-xs text-muted" : "sr-only"}>
      {ocupado ? "Guardando cámara…" : ""}
    </p>
    <AvisoEscrituraCamara aviso={aviso} />
  </li>;
}

function TarjetaCentro({ centro, ahora, visibles, onCambio }: {
  centro: Centro; ahora: Date; visibles: Set<string> | undefined; onCambio: (aviso: AvisoCamara) => void;
}) {
  const { ocupado, aviso, ejecutar } = useEscrituraCamara();
  return <article hidden={!visibles} aria-labelledby={`centro-${centro.id}`} className="min-w-0 rounded-lg border border-border bg-surface">
    <header className="flex flex-wrap items-start justify-between gap-2 rounded-t-lg bg-[#003441] p-3 text-white sm:p-4">
      <h2 id={`centro-${centro.id}`} className="min-w-0 self-center font-bold [overflow-wrap:anywhere]">{centro.nombre}</h2>
      <BotonesPngCamaras centro={centro.nombre} generar={(corte) => generarPngCamarasPiscicultura(centro, corte)} />
    </header>
    <div className="space-y-3 border-b border-border p-3 sm:p-4">
      <Resumen datos={centro.resumen} />
      <div className={`space-y-1 rounded-md border px-3 py-2 ${centro.notaCamaras ? "border-amber-300 bg-amber-50 text-amber-950" : "border-border text-muted"}`}>
        <p className="text-xs font-semibold">Nota de la piscicultura</p>
        <NotaCamara nota={centro.notaCamaras} etiqueta={`nota de la piscicultura ${centro.nombre}`} ocupado={ocupado}
          invalida={aviso?.field === "notaCamaras"}
          onSave={(notaCamaras) => ejecutar(() => actualizarNotaCentroCamarasAction({ pisciculturaId: centro.id, notaCamaras }), "Nota de la piscicultura guardada.")} />
        <AvisoEscrituraCamara aviso={aviso} />
      </div>
    </div>
    {centro.camaras.length ? <ul className="divide-y divide-border">
      {centro.camaras.map((camara) => <FilaCamara key={camara.id} camara={camara} ahora={ahora}
        oculta={!visibles?.has(camara.id)} onCambio={onCambio} />)}
    </ul> : <p className="p-4 text-sm text-muted">Sin cámaras activas.{" "}
      <Link href="/configuracion?seccion=camaras" prefetch={false} className="font-semibold text-accent underline">Ir a Configuración de Cámaras</Link>.
    </p>}
  </article>;
}

export function MonitorCamaras({ snapshot, serverNowIso }: { snapshot: Snapshot; serverNowIso: string }) {
  const ahora = useReloj(serverNowIso);
  const [soloAfectadas, setSoloAfectadas] = useState(false);
  const [pisciculturaId, setPisciculturaId] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [avisoEstado, setAvisoEstado] = useState<AvisoCamara | null>(null);
  const centroSeleccionado = snapshot.pisciculturas.some(({ id }) => id === pisciculturaId) ? pisciculturaId : "";
  const visibles = useMemo(() => new Map(filtrarMonitorCamaras(snapshot, {
    soloAfectadas, pisciculturaId: centroSeleccionado, busqueda,
  }).map(({ id, camaras }) => [id, new Set(camaras.map((camara) => camara.id))])), [snapshot, soloAfectadas, centroSeleccionado, busqueda]);

  return <section className="space-y-5" aria-labelledby="monitor-camaras-titulo">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 id="monitor-camaras-titulo" className="text-2xl font-semibold tracking-tight">Reporte de Cámaras</h1>
        <p className="mt-1 text-sm text-muted tabular-nums">
          <time dateTime={ahora.toISOString()}>{fechaHoraCamarasSantiago(ahora)}</time> · America/Santiago
        </p>
      </div>
      <BotonesPngCamaras generar={(corte) => generarPngCamarasGeneral(snapshot, corte)} />
    </div>
    <div className="rounded-lg border border-border bg-surface p-4"><Resumen datos={snapshot.totales} global /></div>

    <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
      <label className="grid min-w-0 gap-1 text-sm">
        Mostrar
        <select className={inputCamara} value={soloAfectadas ? "afectadas" : "todas"} onChange={(event) => setSoloAfectadas(event.target.value === "afectadas")}>
          <option value="todas">Todas</option><option value="afectadas">Solo fallas e intermitentes</option>
        </select>
      </label>
      <label className="grid min-w-0 gap-1 text-sm">
        Piscicultura
        <select className={`${inputCamara} max-w-64`} value={centroSeleccionado} onChange={(event) => setPisciculturaId(event.target.value)}>
          <option value="">Todas las pisciculturas</option>
          {snapshot.pisciculturas.map(({ id, nombre }) => <option key={id} value={id}>{nombre}</option>)}
        </select>
      </label>
      <label className="grid min-w-0 flex-1 gap-1 text-sm">
        Buscar por nombre de cámara
        <input type="search" value={busqueda} onChange={(event) => setBusqueda(event.target.value)} className={inputCamara} />
      </label>
    </div>
    {avisoEstado && <div className="[overflow-wrap:anywhere]"><AvisoEscrituraCamara aviso={avisoEstado} /></div>}
    {snapshot.totales.totalActivas === 0
      ? <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">
        No hay cámaras activas. <Link href="/configuracion?seccion=camaras" prefetch={false} className="font-semibold text-accent underline">Ir a Configuración de Cámaras</Link>.
      </p>
      : ![...visibles.values()].some((ids) => ids.size > 0) && <p role="status" className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">
        No hay cámaras que coincidan con estos filtros.
      </p>}
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2 2xl:grid-cols-3">
      {/* Ocultar en lugar de desmontar: un filtro no descarta borradores ni escrituras en curso. */}
      {snapshot.pisciculturas.map((centro) => <TarjetaCentro key={centro.id} centro={centro} ahora={ahora}
        visibles={visibles.get(centro.id)} onCambio={setAvisoEstado} />)}
    </div>
  </section>;
}
