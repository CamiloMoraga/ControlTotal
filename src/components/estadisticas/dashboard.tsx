import Link from "next/link";
import { EventoEstanques, EventoTime } from "@/components/eventos/evento-display";
import { formatEstadisticasNumero as num } from "@/lib/estadisticas/aggregations";
import type { EstadisticasResultado } from "@/lib/estadisticas/queries";
import { estadisticasEventosHref, estadisticasHref, parseEstadisticasSearch } from "@/lib/estadisticas/search";
import { EvolucionChart, MotivosChart, PisciculturasChart } from "./charts";
import { EstadisticasFilters, type DateRange, type FilterCatalogs } from "./filters";
import { focusClass, noEvents, panelClass, tipoVisual } from "./presentation";

type Lectura = Extract<EstadisticasResultado, { ok: true }>;
type Resumen = Lectura["resumen"];
const types = Object.entries(tipoVisual) as [keyof typeof tipoVisual, (typeof tipoVisual)[keyof typeof tipoVisual]][];

function rango(dias: readonly string[]): DateRange {
  return { desde: dias[0], hasta: dias[dias.length - 1] };
}

function Indicadores({ kpis, enCursoPorTipo }: Pick<Resumen, "kpis" | "enCursoPorTipo">) {
  const data = [
    { label: "Total eventos", value: num(kpis.totalEventos),
      note: `${num(kpis.centrosAfectados)} ${kpis.centrosAfectados === 1 ? "centro afectado" : "centros afectados"}` },
    { label: "Ocurrencias", value: num(kpis.totalOcurrencias), note: "Suma sin prorratear" },
    { label: "Horas de impacto", value: `${num(kpis.horasImpacto)} h`, note: "Dentro del rango aplicado" },
    { label: "En curso", value: num(kpis.enCurso), note: null },
  ];
  return <section aria-label="Indicadores operacionales">
    <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {data.map(({ label, value, note }) => <div key={label} className={panelClass}>
        <dt className="text-sm font-semibold">{label}</dt>
        <dd className="mt-1 text-xl leading-tight font-semibold tracking-tight tabular-nums wrap-anywhere sm:text-2xl">{value}</dd>
        <dd className="mt-2 text-xs text-muted">
          {note ?? <ul aria-label="Eventos en curso por tipo" className="flex flex-wrap gap-x-3 gap-y-1">
            {types.filter(([tipo]) => tipo !== "SIN_TIPO" || enCursoPorTipo[tipo] > 0).map(([tipo, { color, nombre }]) =>
              <li key={tipo} className="flex items-center gap-1 tabular-nums">
                <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                {nombre}: {num(enCursoPorTipo[tipo])}
              </li>)}
          </ul>}
        </dd>
      </div>)}
    </dl>
  </section>;
}

function Ranking({ filas }: { filas: Resumen["rankingParametros"] }) {
  const max = filas.reduce((mayor, fila) => Math.max(mayor, fila.eventos), 1);
  return <section aria-labelledby="estadisticas-ranking" className={`${panelClass} space-y-3`}>
    <header>
      <h2 id="estadisticas-ranking" className="font-semibold">Ranking de parámetros</h2>
      <p className="text-sm text-muted">Solo eventos con parámetro asociado, ordenados por cantidad de eventos.</p>
    </header>
    {filas.length === 0 ? <p className="text-sm text-muted">Sin eventos con parámetro en el período seleccionado</p>
      : <div role="region" aria-label="Tabla de ranking de parámetros" tabIndex={0}
        className={`overflow-x-auto rounded-md border border-border ${focusClass}`}>
        <table className="w-full min-w-[22rem] text-left text-sm tabular-nums [&_td]:px-2 [&_td]:py-2 [&_th]:px-2 [&_th]:py-2">
          <caption className="sr-only">Parámetros, cantidad de eventos, ocurrencias y horas de impacto</caption>
          <thead className="bg-background"><tr>
            <th scope="col">Parámetro</th><th scope="col" className="text-right">Eventos</th>
            <th scope="col" className="text-right">Ocurrencias</th><th scope="col" className="text-right">Horas</th>
          </tr></thead>
          <tbody>{filas.map((fila) => <tr key={fila.parametroId} className="border-t border-border align-top">
            <th scope="row" className="min-w-24 font-semibold wrap-anywhere">
              {fila.nombre}
              {(fila.unidad || !fila.activo) && <span className="block text-xs font-normal text-muted">
                {[fila.unidad, !fila.activo ? "(inactivo)" : null].filter(Boolean).join(" · ")}
              </span>}
            </th>
            <td className="text-right">
              {num(fila.eventos)}
              <span aria-hidden="true" className="mt-1 block h-1.5 overflow-hidden rounded-full bg-accent-soft">
                <span className="block h-full rounded-full bg-accent/75" style={{ width: `${100 * fila.eventos / max}%` }} />
              </span>
            </td>
            <td className="text-right">{num(fila.ocurrencias)}</td>
            <td className="text-right whitespace-nowrap">{num(fila.horas)} h</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </section>;
}

function EnCurso({ filas, centros, search }: {
  filas: Resumen["enCurso"]; centros: number; search: Lectura["search"];
}) {
  return <section aria-labelledby="estadisticas-encurso" className={`${panelClass} space-y-3`}>
    <header>
      <h2 id="estadisticas-encurso" className="font-semibold">En curso</h2>
      <p className="text-sm text-muted">{num(centros)} {centros === 1 ? "centro con eventos en curso" : "centros con eventos en curso"}</p>
    </header>
    {filas.length === 0 ? <p className="text-sm text-muted">Sin eventos en curso en el período seleccionado</p>
      : <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">
        {filas.map((fila) => {
          const { nombre, color } = tipoVisual[fila.tipo];
          const motivo = [fila.motivo?.nombre, fila.submotivo?.nombre].filter(Boolean).join(" / ");
          return <li key={fila.id} className="space-y-2 p-3 text-sm wrap-anywhere">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2 py-0.5 text-xs font-semibold">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />{nombre}
                </span>
                <h3 className="font-semibold">{fila.piscicultura.nombre}</h3>
              </div>
              <Link href={estadisticasEventosHref(search, fila.id)} prefetch={false}
                aria-label={`Ver en Eventos: ${fila.piscicultura.nombre}, ${motivo || nombre}`}
                className="font-semibold text-accent underline-offset-4 hover:underline">Ver en Eventos <span aria-hidden="true">→</span></Link>
            </div>
            <p>{motivo || "Sin motivo"}{fila.area && <span className="text-muted"> · {fila.area.nombre}</span>}</p>
            {fila.parametro && <p>
              {fila.parametro.nombre}{!fila.parametro.activo && <span className="text-xs text-muted"> (inactivo)</span>}
              {fila.valor && <>: {fila.valor}</>}
              {fila.parametro.unidad && <> {fila.parametro.unidad}</>}
            </p>}
            {fila.estanques.length > 0 && <EventoEstanques labels={[...fila.estanques]} />}
            <p className="text-xs tabular-nums text-muted">
              Inicio: <EventoTime date={fila.inicio} />
            </p>
            <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-muted">
              <div className="flex gap-1"><dt>Horas transcurridas:</dt><dd>{num(fila.horasTranscurridas)} h</dd></div>
              <div className="flex gap-1"><dt>Horas de impacto en el período:</dt><dd>{num(fila.horasEnPeriodo)} h</dd></div>
            </dl>
            {(fila.personal || fila.observacion || (fila.tipo === "SIN_TIPO" && fila.tipoOriginal))
              && <details className="space-y-1 text-xs text-muted">
                <summary className={`w-fit cursor-pointer font-semibold ${focusClass}`}>Más detalles</summary>
                {fila.tipo === "SIN_TIPO" && fila.tipoOriginal && <p>Tipo original: {fila.tipoOriginal}</p>}
                {fila.personal && <p>Personal: {fila.personal}</p>}
                {fila.observacion && <p className="whitespace-pre-wrap">Observación: {fila.observacion}</p>}
              </details>}
          </li>;
        })}
      </ul>}
  </section>;
}

export function EstadisticasDashboard({ data, appliedUrlKey = "" }: { data: Lectura; appliedUrlKey?: string }) {
  const { search, resumen, catalogos, asOf } = data;
  const rangoAplicado = rango(search.ventana.dias);
  const preset = (periodo: "7d" | "15d" | "mes") => {
    if (periodo === search.periodo) return rangoAplicado;
    const result = parseEstadisticasSearch({ periodo }, asOf);
    return result.ok ? rango(result.data.ventana.dias) : rangoAplicado;
  };
  const filters: FilterCatalogs = {
    pisciculturaId: catalogos.pisciculturas.map(({ id, nombre, activa }) => ({ id, nombre, activo: activa })),
    areaId: catalogos.areas.map(({ id, nombre, activa }) => ({ id, nombre, activo: activa })),
    parametroId: catalogos.parametros.map(({ id, nombre, activo }) => ({ id, nombre, activo })),
    motivoId: catalogos.motivos,
    submotivoId: catalogos.submotivos,
  };
  return <div key={JSON.stringify([appliedUrlKey, estadisticasHref(search), rangoAplicado])} className="space-y-4">
    <EstadisticasFilters periodoAplicado={search.periodo} rangoAplicado={rangoAplicado} filtrosAplicados={search.filtros}
      presets={{ "7d": preset("7d"), "15d": preset("15d"), mes: preset("mes") }} catalogos={filters} />
    <Indicadores kpis={resumen.kpis} enCursoPorTipo={resumen.enCursoPorTipo} />
    {resumen.kpis.totalEventos === 0 && <p role="status" className="sr-only">{noEvents}</p>}
    <EvolucionChart dias={resumen.evolucion} totalEventos={resumen.kpis.totalEventos} />
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <PisciculturasChart centros={resumen.porPiscicultura} />
      <MotivosChart motivos={resumen.tortaMotivos} motivosCompletos={resumen.motivosCompletos} />
    </div>
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <Ranking filas={resumen.rankingParametros} />
      <EnCurso filas={resumen.enCurso} centros={resumen.centrosEnCurso} search={search} />
    </div>
  </div>;
}
