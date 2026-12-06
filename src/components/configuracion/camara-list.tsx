"use client";

import { useEffect, useRef, useState } from "react";
import {
  cambiarEstadoActivoCamaraAction, crearCamaraAction, editarCamaraAction,
} from "@/app/(app)/configuracion/camaras-actions";
import type { CamaraConfiguracion } from "@/lib/camaras/queries";
import { AvisoEscrituraCamara, botonCamara, botonCamaraPrincipal, inputCamara, useEscrituraCamara } from "@/components/camaras/controles-camaras";
import { CamaraForm, type CamposCamara, type CentroCatalogoCamara } from "./camara-form";

export function CamaraList({ rows, centros }: { rows: CamaraConfiguracion[]; centros: CentroCatalogoCamara[] }) {
  const [centroId, setCentroId] = useState("");
  const [estado, setEstado] = useState("todas");
  const [panel, setPanel] = useState<{ row: CamaraConfiguracion | null } | null>(null);
  const [cambiando, setCambiando] = useState<string | null>(null);
  const retorno = useRef<HTMLButtonElement | null>(null);
  const nuevo = useRef<HTMLButtonElement>(null);
  const filtro = useRef<HTMLSelectElement>(null);
  const { aviso, setAviso, ocupado, ejecutar } = useEscrituraCamara();
  const centrosActivos = centros.filter((centro) => centro.activa);
  const visibles = rows.filter((row) => (!centroId || row.pisciculturaId === centroId)
    && (estado === "todas" || row.activa === (estado === "activas")));

  useEffect(() => {
    if (!panel && retorno.current) {
      const boton = retorno.current;
      retorno.current = null;
      if (boton.isConnected && !boton.disabled) boton.focus();
      else if (nuevo.current && !nuevo.current.disabled) nuevo.current.focus();
      else filtro.current?.focus();
    }
  }, [panel]);

  function abrir(row: CamaraConfiguracion | null, boton: HTMLButtonElement) {
    retorno.current = boton;
    setAviso(null);
    setPanel({ row });
  }

  async function guardar({ pisciculturaId, ...campos }: CamposCamara) {
    if (!panel) return;
    const row = panel.row;
    const ok = await ejecutar(
      () => row ? editarCamaraAction({ camaraId: row.id, ...campos }) : crearCamaraAction({ pisciculturaId, ...campos }),
      row ? "Cambios de la cámara guardados." : "Cámara creada.",
    );
    if (ok) setPanel(null);
  }

  async function cambiar(row: CamaraConfiguracion) {
    if (ocupado || panel) return;
    if (row.activa && !window.confirm(`¿Desactivar ${row.nombre} en ${row.piscicultura.nombre}? ${
      row.tieneIncidenciaAbierta
        ? "La incidencia abierta se cerrará automáticamente."
        : "Si hay una incidencia abierta, se cerrará automáticamente."
    } El historial se conservará.`)) return;
    await ejecutar(async () => {
      setCambiando(row.id);
      try {
        return await cambiarEstadoActivoCamaraAction({ camaraId: row.id, activa: !row.activa });
      } finally {
        setCambiando(null);
      }
    }, row.activa ? "Cámara desactivada." : "Cámara reactivada.");
  }

  return <section aria-labelledby="catalogo-camaras-titulo" className="space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-border bg-surface p-5">
      <div>
        <h2 id="catalogo-camaras-titulo" className="text-lg font-semibold">Cámaras</h2>
        <p className="mt-1 text-sm text-muted">Administra las cámaras de cada piscicultura sin eliminar su historial.</p>
        {!centrosActivos.length && <p className="mt-1 text-sm text-muted">Necesitas una piscicultura activa para crear una cámara.</p>}
      </div>
      <button type="button" ref={nuevo} className={botonCamaraPrincipal} disabled={!!panel || ocupado || !centrosActivos.length}
        onClick={(event) => abrir(null, event.currentTarget)}>Nueva cámara</button>
    </div>

    {panel
      ? <CamaraForm row={panel.row} centros={centrosActivos} ocupado={ocupado} aviso={aviso} onSave={guardar}
        onClose={() => { setAviso(null); setPanel(null); }} />
      : <AvisoEscrituraCamara aviso={aviso} />}

    <div className="rounded-lg border border-border bg-surface">
      <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
        <h3 className="mr-auto self-center text-sm font-semibold">Registros ({visibles.length})</h3>
        <label className="grid min-w-0 gap-1 text-sm">
          Piscicultura
          <select ref={filtro} className={`${inputCamara} max-w-64`} value={centroId} onChange={(event) => setCentroId(event.target.value)}>
            <option value="">Todas las pisciculturas</option>
            {centros.map((centro) => <option key={centro.id} value={centro.id}>{centro.nombre}{centro.activa ? "" : " (inactiva)"}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Estado
          <select className={inputCamara} value={estado} onChange={(event) => setEstado(event.target.value)}>
            <option value="todas">Todas</option><option value="activas">Activas</option><option value="inactivas">Inactivas</option>
          </select>
        </label>
      </div>
      {!visibles.length
        ? <p className="p-8 text-center text-sm text-muted">{rows.length ? "No hay cámaras para estos filtros." : "Aún no hay cámaras registradas."}</p>
        : <div className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-accent" tabIndex={0} role="region" aria-label="Tabla del catálogo de cámaras">
          <table className="w-full min-w-[690px] text-left text-sm">
            <thead className="bg-background text-xs text-muted"><tr>
              {["Piscicultura", "Nombre", "Orden", "Nota", "Estado", "Acciones"].map((titulo) =>
                <th key={titulo} scope="col" className="px-4 py-3 font-semibold">{titulo}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-border">{visibles.map((row) => <tr key={row.id} aria-busy={cambiando === row.id}>
              <td className="max-w-40 px-4 py-3 [overflow-wrap:anywhere]">{row.piscicultura.nombre}</td>
              <th scope="row" className="max-w-48 px-4 py-3 font-medium [overflow-wrap:anywhere]">{row.nombre}</th>
              <td className="px-4 py-3 tabular-nums">{row.orden}</td>
              <td className="max-w-64 px-4 py-3 whitespace-pre-wrap text-muted [overflow-wrap:anywhere]">{row.nota ?? "—"}</td>
              <td className="min-w-32 px-4 py-3">
                <span className={`rounded-full px-2 py-1 text-xs font-semibold ${row.activa ? "bg-accent-soft text-accent" : "bg-background text-muted"}`}>
                  {row.activa ? "Activa" : "Inactiva"}
                </span>
                {row.tieneIncidenciaAbierta && <span className="mt-2 block w-fit rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900">Incidencia abierta</span>}
              </td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={botonCamara} disabled={!!panel || ocupado}
                    aria-label={`Editar ${row.nombre}`} onClick={(event) => abrir(row, event.currentTarget)}>Editar</button>
                  <button type="button" className={botonCamara} disabled={!!panel || ocupado || (!row.activa && !row.piscicultura.activa)}
                    aria-label={`${row.activa ? "Desactivar" : "Reactivar"} ${row.nombre}`} onClick={() => cambiar(row)}>
                    {cambiando === row.id ? "Procesando…" : row.activa ? "Desactivar" : "Reactivar"}
                  </button>
                </div>
                {!row.activa && !row.piscicultura.activa && <p className="mt-1 text-xs text-muted">Piscicultura inactiva.</p>}
              </td>
            </tr>)}</tbody>
          </table>
        </div>}
    </div>
  </section>;
}
