"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { buttonPrimary, buttonSecondary, inputClass } from "@/components/eventos/evento-styles";
import type { HistoricoFiltros, HistoricoTab } from "@/lib/historico/search";

type Props = {
  tab: HistoricoTab;
  filtros: HistoricoFiltros;
  rango: { desde: string; hasta: string };
  centros: readonly { id: string; nombre: string; activa: boolean }[];
  pageSize?: number;
};

const periodos = [
  ["7d", "Últimos 7 días"], ["30d", "Últimos 30 días"], ["90d", "Últimos 90 días"], ["personalizado", "Personalizado"],
] as const satisfies readonly [HistoricoFiltros["periodo"], string][];

const placeholders = {
  eventos: "Motivo, estanque, observación…",
  camaras: "Cámara, observación…",
  bitacora: "Personal, turno, actividades…",
  reportes: "Responsable, turno, novedades…",
} satisfies Record<HistoricoTab, string>;

function canonicalizarEnvio({ formData }: FormDataEvent) {
  const texto = formData.get("q");
  if (typeof texto === "string") formData.set("q", texto.trim().replace(/\s+/g, " "));
  for (const campo of ["pisciculturaId", "tipo", "tipoCamara", "q"]) {
    if (formData.get(campo) === "") formData.delete(campo);
  }
  if (formData.get("estado") === "todos") formData.delete("estado");
}

export function HistoricoFilters({ tab, filtros, rango, centros, pageSize }: Props) {
  const [periodo, setPeriodo] = useState(filtros.periodo);
  const formRef = useRef<HTMLFormElement | null>(null);
  const connectForm = useCallback((form: HTMLFormElement | null) => {
    if (!form) return;
    formRef.current = form;
    // Mantener el envío GET nativo: los filtros opcionales vacíos se omiten,
    // no se envían como valores que el contrato rechaza.
    form.addEventListener("formdata", canonicalizarEnvio);
    return () => {
      form.removeEventListener("formdata", canonicalizarEnvio);
      formRef.current = null;
    };
  }, []);
  const manual = periodo === "personalizado";
  const centroNoEncontrado = filtros.pisciculturaId && !centros.some(({ id }) => id === filtros.pisciculturaId);
  const eventos = tab === "eventos";

  return <form ref={connectForm} method="get" action="/historico" onReset={() => setPeriodo(filtros.periodo)} className="mt-4 space-y-4">
    <input type="hidden" name="tab" value={tab} />
    <fieldset>
      <legend className="mb-2 text-sm font-medium">Período</legend>
      <div className="flex flex-wrap gap-2">
        {periodos.map(([valor, nombre]) => <label key={valor} className="cursor-pointer">
          <input type="radio" name="periodo" value={valor} checked={periodo === valor} className="peer sr-only"
            onChange={() => setPeriodo(valor)} />
          <span className="inline-block rounded-full border border-border px-3 py-2 text-sm hover:bg-background
            peer-checked:border-accent peer-checked:bg-accent peer-checked:font-semibold peer-checked:text-white
            peer-checked:hover:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
            {nombre}
          </span>
        </label>)}
      </div>
    </fieldset>
    <div className={manual ? "grid gap-3 min-[420px]:grid-cols-2 sm:max-w-md" : "hidden"}>
      {(["desde", "hasta"] as const).map((campo) => <label key={campo} className="min-w-0 text-sm font-medium">
        {campo === "desde" ? "Desde" : "Hasta"}
        <input type="date" name={campo} className={inputClass} defaultValue={rango[campo]}
          required={manual} disabled={!manual} min="0001-01-01" max="9999-12-31" lang="es-CL" />
      </label>)}
    </div>
    <div className={`grid gap-3 sm:grid-cols-2 ${eventos || tab === "camaras" ? "xl:grid-cols-4" : ""}`}>
      <label className="min-w-0 text-sm font-medium">Piscicultura
        <select name="pisciculturaId" defaultValue={filtros.pisciculturaId ?? ""} className={inputClass}>
          <option value="">Todas</option>
          {centroNoEncontrado && <option value={filtros.pisciculturaId}>Centro no encontrado</option>}
          {centros.map(({ id, nombre, activa }) => <option key={id} value={id}>
            {nombre}{!activa && " (inactiva)"}
          </option>)}
        </select>
      </label>
      {(eventos || tab === "camaras") && <>
        <label className="min-w-0 text-sm font-medium">{eventos ? "Tipo de evento" : "Tipo de incidencia"}
          {eventos ? <select name="tipo" defaultValue={filtros.tipo ?? ""} className={inputClass}>
            <option value="">Todos</option>
            <option value="FALLA">Falla</option>
            <option value="ALARMA">Alarma</option>
            <option value="INCIDENCIA">Incidencia</option>
          </select> : <select name="tipoCamara" defaultValue={filtros.tipoCamara ?? ""} className={inputClass}>
            <option value="">Todos</option>
            <option value="FALLA">Falla</option>
            <option value="INTERMITENTE">Intermitente</option>
          </select>}
        </label>
        <label className="min-w-0 text-sm font-medium">Estado
          <select name="estado" defaultValue={filtros.estado} className={inputClass}>
            <option value="todos">{eventos ? "Todos" : "Todas"}</option>
            <option value="abierto">{eventos ? "En curso" : "Abierta"}</option>
            <option value="finalizado">{eventos ? "Finalizado" : "Cerrada"}</option>
          </select>
        </label>
      </>}
      <label className="min-w-0 text-sm font-medium">Buscar
        <input type="search" name="q" className={inputClass} placeholder={placeholders[tab]} maxLength={120} defaultValue={filtros.q ?? ""} />
      </label>
    </div>
    {pageSize !== undefined && <input type="hidden" name="pageSize" value={pageSize} />}
    <div className="flex flex-wrap gap-2 border-t border-border pt-3">
      <button type="submit" className={buttonPrimary}>Aplicar</button>
      <Link href={`/historico?tab=${tab}`} prefetch={false} className={buttonSecondary}
        onNavigate={() => formRef.current?.reset()}>Limpiar</Link>
    </div>
  </form>;
}
