"use client";

import Form from "next/form";
import Link from "next/link";
import { useState } from "react";
import { buttonPrimary, buttonSecondary, inputClass } from "@/components/eventos/evento-styles";
import type { EstadisticasFiltros, EstadisticasPeriodo } from "@/lib/estadisticas/search";
import { civilDate, fieldLabels, panelClass, tipoVisual } from "./presentation";

const periodos = {
  "7d": "Últimos 7 días", "15d": "Últimos 15 días", mes: "Este mes", personalizado: "Personalizado",
} satisfies Record<EstadisticasPeriodo, string>;
type Preset = Exclude<EstadisticasPeriodo, "personalizado">;
export type DateRange = { desde: string; hasta: string };
type Option = { id: string; nombre: string; activo: boolean };
type Reference = Exclude<keyof EstadisticasFiltros, "tipo">;
export type FilterCatalogs = Record<Exclude<Reference, "submotivoId">, readonly Option[]> & {
  submotivoId: readonly (Option & { motivoId: string })[];
};
type Props = {
  periodoAplicado: EstadisticasPeriodo;
  rangoAplicado: DateRange;
  presets: Record<Preset, DateRange>;
  filtrosAplicados: EstadisticasFiltros;
  catalogos: FilterCatalogs;
};

const tipos = ["FALLA", "ALARMA", "INCIDENCIA"] as const;

export function EstadisticasFilters({ periodoAplicado, rangoAplicado, presets, filtrosAplicados, catalogos }: Props) {
  const [periodo, setPeriodo] = useState(periodoAplicado);
  const [personalizado, setPersonalizado] = useState<DateRange | null>(
    periodoAplicado === "personalizado" ? rangoAplicado : null,
  );
  const [filtros, setFiltros] = useState(filtrosAplicados);
  const manual = periodo === "personalizado";
  const rango = manual ? personalizado ?? rangoAplicado : presets[periodo];
  const submotivos = catalogos.submotivoId.filter(({ id, motivoId, activo }) => filtros.motivoId
    ? motivoId === filtros.motivoId && (activo || id === filtros.submotivoId)
    : id === filtros.submotivoId);

  function elegirPeriodo(siguiente: EstadisticasPeriodo) {
    if (siguiente === "personalizado" && !manual) setPersonalizado((borrador) => borrador ?? rango);
    setPeriodo(siguiente);
  }

  function referencia(campo: Reference, opciones: readonly Option[], todas = "Todos") {
    return <label key={campo} className="min-w-0 text-sm font-medium">
      {fieldLabels[campo]}
      <select className={inputClass} name={campo} value={filtros[campo] ?? ""}
        disabled={campo === "submotivoId" && !filtros.motivoId && !filtros.submotivoId}
        onChange={({ currentTarget: { value } }) => setFiltros((anterior) => ({
          ...anterior, [campo]: value || undefined,
          ...(campo === "motivoId" ? { submotivoId: undefined } : {}),
        }))}>
        <option value="">{todas}</option>
        {opciones.map(({ id, nombre, activo }) => <option key={id} value={id}>{nombre}{!activo && " (inactivo)"}</option>)}
      </select>
    </label>;
  }

  return <section className={panelClass} aria-labelledby="estadisticas-filtros">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="estadisticas-filtros" className="text-base font-semibold">Filtros</h2>
      <p className="rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold tabular-nums text-accent">
        <span className="sr-only">Rango aplicado: </span>{civilDate(rangoAplicado.desde)} al {civilDate(rangoAplicado.hasta)}
      </p>
    </div>
    <Form action="/estadisticas" className="mt-4 space-y-4">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Período</legend>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(periodos) as EstadisticasPeriodo[]).map((valor) => <label key={valor} className="cursor-pointer">
            <input className="peer sr-only" type="radio" name="periodo" value={valor} checked={periodo === valor}
              onChange={() => elegirPeriodo(valor)} />
            <span className={`inline-block rounded-full border border-border px-3 py-1.5 text-sm hover:bg-background
              peer-checked:border-accent peer-checked:bg-accent peer-checked:font-semibold peer-checked:text-white
              peer-checked:hover:bg-accent
              peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent`}>
              {periodos[valor]}
            </span>
          </label>)}
        </div>
      </fieldset>
      <div className="grid gap-3 min-[400px]:grid-cols-2 sm:max-w-md">
        {(["desde", "hasta"] as const).map((campo) => <label key={campo} className="min-w-0 text-sm font-medium">
          {fieldLabels[campo]}
          <input className={`${inputClass} disabled:bg-background`} type="date" lang="es-CL"
            name={campo} value={rango[campo]} disabled={!manual} required min={(campo === "hasta" && rango.desde) || "0001-01-01"}
            max="9999-12-31" onChange={({ currentTarget: { value } }) =>
              setPersonalizado((anterior) => ({ ...(anterior ?? rango), [campo]: value }))} />
        </label>)}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {referencia("pisciculturaId", catalogos.pisciculturaId, "Todas")}
        <label className="min-w-0 text-sm font-medium">
          Tipo
          <select className={inputClass} name="tipo" value={filtros.tipo ?? ""}
            onChange={({ currentTarget: { value } }) => setFiltros((anterior) => ({
              ...anterior, tipo: tipos.find((tipo) => tipo === value),
            }))}>
            <option value="">Todos</option>
            {tipos.map((tipo) => <option key={tipo} value={tipo}>{tipoVisual[tipo].nombre}</option>)}
          </select>
        </label>
        {referencia("areaId", catalogos.areaId, "Todas")}
        {referencia("parametroId", catalogos.parametroId)}
        {referencia("motivoId", catalogos.motivoId)}
        {referencia("submotivoId", submotivos)}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-border pt-3">
        <button type="submit" className={buttonPrimary}>Aplicar</button>
        <Link href="/estadisticas" prefetch={false} className={buttonSecondary}
          onNavigate={() => {
            setPeriodo(periodoAplicado);
            setPersonalizado(periodoAplicado === "personalizado" ? rangoAplicado : null);
            setFiltros(filtrosAplicados);
          }}>Limpiar</Link>
      </div>
    </Form>
  </section>;
}
