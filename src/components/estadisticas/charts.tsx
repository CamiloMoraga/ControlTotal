"use client";

import { useEffect, useId, useState, type PointerEvent, type ReactNode } from "react";
import { chartScale, donutGeometry, groupedBarGeometry, lineGeometry, lineLabelIndices, reasonSliceKey } from "./chart-geometry";
import { chartNumber as num, chartPercent, civilDate, focusClass, noEvents, panelClass, tipoVisual } from "./presentation";

export type DailyPoint = { fecha: string; etiqueta: string; eventos: number; iniciados: number; horas: number };
export type CenterSeries = { pisciculturaId: string; nombre: string; activa: boolean; fallas: number;
  alarmas: number; incidencias: number; sinTipo: number; total: number; ocurrencias: number; horas: number };
export type ReasonSlice = { motivoId: string | null; nombre: string; esOtros: boolean;
  eventos: number; ocurrencias: number; porcentaje: number };

const pointOutline = "outline-none focus-visible:stroke-foreground focus-visible:stroke-2";
const graphicScroll = `overflow-x-auto rounded ${focusClass}`;
const detailClass = "flex min-h-16 items-center rounded-md border border-border bg-background px-3 py-2 text-sm wrap-anywhere";
const tableClass = "[&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3 [&_th]:py-1.5 w-full text-left tabular-nums text-sm";

function Empty() {
  return <p className="rounded-md border border-dashed border-border px-3 py-8 text-center text-sm text-muted">{noEvents}</p>;
}

function useChartDetail<Key>() {
  const id = useId();
  const [hover, setHover] = useState<Key | null>(null);
  const [focus, setFocus] = useState<Key | null>(null);
  const [source, setSource] = useState<"hover" | "focus">("hover");
  const active = source === "focus" ? focus ?? hover : hover ?? focus;
  const visible = active !== null;

  useEffect(() => {
    if (!visible) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setHover(null);
      setFocus(null);
    }
    // Escape también debe cerrar un detalle abierto solo por puntero, sin mover el foco.
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [visible]);

  return {
    id, active,
    // Las marcas y el panel comparten una sola superficie: salir de una marca
    // no cierra el detalle mientras el puntero va hacia el panel.
    leaveSurface: () => setHover(null),
    bind: (key: Key) => ({
      onPointerEnter: (event: PointerEvent) => {
        if (event.pointerType === "touch") return;
        setHover(key);
        setSource("hover");
      },
      onFocus: () => { setFocus(key); setSource("focus"); },
      onBlur: () => setFocus(null),
    }),
  };
}

// Solo se mide el lienzo: el SVG cambia su viewBox, no el ancho del elemento observado.
function usePlotWidth(minimum: number) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState(0);
  useEffect(() => {
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setMeasured(Math.floor(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return { measurePlot: setElement, plotWidth: Math.max(minimum, measured) };
}

function Detail({ id, children, fallback }: { id: string; children: ReactNode; fallback: string }) {
  return <div className={detailClass}>
    {children ? <div id={id} role="tooltip">{children}</div> : <p className="text-muted">{fallback}</p>}
  </div>;
}

function YAxis({ ticks, max, plot, suffix = "" }: {
  ticks: readonly number[]; max: number; plot: { x: number; y: number; width: number; height: number }; suffix?: string;
}) {
  return <g className="text-xs tabular-nums">
    {ticks.map((value) => {
      const y = plot.y + plot.height * (1 - value / max);
      return <g key={value}>
        <line x1={plot.x} x2={plot.x + plot.width} y1={y} y2={y} className={value === 0 ? "stroke-muted" : "stroke-border"} />
        <text x={plot.x - 8} y={y} textAnchor="end" dominantBaseline="middle" className="fill-muted">{num(value)}{suffix}</text>
      </g>;
    })}
  </g>;
}

function ChartTable({ name, children }: { name: string; children: ReactNode }) {
  return <details className="rounded-md border border-border">
    <summary className={`cursor-pointer rounded-md px-3 py-2 text-sm font-semibold ${focusClass}`}>Ver datos de {name}</summary>
    <div role="region" aria-label={`Tabla de ${name}`} tabIndex={0} className={`max-h-72 overflow-auto ${focusClass}`}>
      <table className={tableClass}>
        <caption className="sr-only">Datos de {name}</caption>
        {children}
      </table>
    </div>
  </details>;
}

export function EvolucionChart({ dias, totalEventos }: { dias: readonly DailyPoint[]; totalEventos: number }) {
  const [metrica, setMetrica] = useState<"eventos" | "horas">("eventos");
  const [foco, setFoco] = useState(0);
  const detalle = useChartDetail<number>();
  const { measurePlot, plotWidth } = usePlotWidth(460);
  const line = dias.map((dia) => dia[metrica]);
  const scale = chartScale(line, metrica === "eventos");
  const eje = Math.max(60, 12 + 8 * (`${num(scale.max)}${metrica === "horas" ? " h" : ""}`).length);
  const plot = { x: eje, y: 16, width: plotWidth - eje - 26, height: 178 };
  const { points, path } = lineGeometry(line, plot, scale.max);
  const labels = lineLabelIndices(dias.length, plot.width);
  const item = detalle.active === null ? null : dias[detalle.active];
  const empty = !totalEventos || dias.length === 0;
  const detailText = (dia: DailyPoint) =>
    `Eventos: ${num(dia.eventos)} · Iniciados: ${num(dia.iniciados)} · Horas: ${num(dia.horas)} h`;

  return <section className={`${panelClass} space-y-3`} aria-labelledby="estadisticas-evolucion"
    onPointerLeave={detalle.leaveSurface}>
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 id="estadisticas-evolucion" className="font-semibold">Evolución diaria</h2>
        <p className="text-sm text-muted">Eventos que intersectan cada día y horas de impacto en ese día.</p>
      </div>
      {!empty && <fieldset className="flex flex-wrap gap-1 rounded-md border border-border bg-background p-1">
        <legend className="sr-only">Métrica de evolución</legend>
        {(["eventos", "horas"] as const).map((value) => <button type="button" key={value} aria-pressed={value === metrica}
          onClick={() => setMetrica(value)}
          className={`rounded-md px-3 py-1.5 text-sm font-semibold ${focusClass} ${value === metrica ? "bg-accent text-white" : "hover:bg-surface"}`}>
          {value === "eventos" ? "Eventos" : "Horas"}
        </button>)}
      </fieldset>}
    </header>
    {empty ? <Empty /> : <>
      <div role="region" aria-label="Gráfico de evolución desplazable" tabIndex={0} className={graphicScroll}>
        <div ref={measurePlot} className="min-w-[460px]">
          <svg width="100%" height="224" viewBox={`0 0 ${plotWidth} 224`} role="img"
            aria-label={`Línea de ${metrica === "eventos" ? "eventos" : "horas de impacto"} por día`}>
            <YAxis {...scale} plot={plot} suffix={metrica === "horas" ? " h" : ""} />
            <path d={path} fill="none" className="stroke-accent" strokeWidth={2} />
            {points.map(({ x, y }, index) => <circle key={dias[index].fecha} cx={x} cy={y}
              r={detalle.active === index ? 5 : dias.length > 100 ? 2 : 3} className="fill-accent" />)}
            {labels.map((index) => <text key={dias[index].fecha} x={points[index].x} y={216}
              textAnchor="middle" className="fill-muted text-xs tabular-nums">{dias[index].etiqueta}</text>)}
            <g>
              {points.map(({ x }, index) => {
                const left = index === 0 ? plot.x - 12 : (points[index - 1].x + x) / 2;
                const right = index === points.length - 1 ? plot.x + plot.width + 12 : (x + points[index + 1].x) / 2;
                const { onFocus, ...bind } = detalle.bind(index);
                return <rect key={dias[index].fecha} x={left} y={plot.y - 8} width={right - left}
                  height={plot.height + 16} fill="transparent" tabIndex={index === foco ? 0 : -1}
                  aria-label={`${civilDate(dias[index].fecha)}. ${detailText(dias[index])}`}
                  aria-describedby={detalle.active === index ? detalle.id : undefined}
                  className={pointOutline} {...bind} onFocus={() => { setFoco(index); onFocus(); }}
                  onKeyDown={(event) => {
                    const siguiente = event.key === "ArrowLeft" ? index - 1 : event.key === "ArrowRight" ? index + 1
                      : event.key === "Home" ? 0 : event.key === "End" ? points.length - 1 : null;
                    if (siguiente === null) return;
                    event.preventDefault();
                    if (siguiente === index || siguiente < 0 || siguiente >= points.length) return;
                    event.currentTarget.parentElement?.querySelectorAll("rect")[siguiente]?.focus();
                  }} />;
              })}
            </g>
          </svg>
        </div>
      </div>
      <Detail id={detalle.id} fallback="Pasa por un punto o enfoca el gráfico y recorre los días con ← y →.">
        {item && <><strong>{civilDate(item.fecha)}</strong><br />{detailText(item)}</>}
      </Detail>
      <ChartTable name="evolución diaria">
        <thead className="bg-background"><tr>{["Fecha", "Eventos", "Iniciados", "Horas"].map((th) =>
          <th key={th} scope="col">{th}</th>)}</tr></thead>
        <tbody>{dias.map((dia) => <tr key={dia.fecha} className="border-t border-border">
          <th scope="row">{civilDate(dia.fecha)}</th><td>{num(dia.eventos)}</td><td>{num(dia.iniciados)}</td><td>{num(dia.horas)} h</td>
        </tr>)}</tbody>
      </ChartTable>
    </>}
  </section>;
}

export function PisciculturasChart({ centros }: { centros: readonly CenterSeries[] }) {
  const tipos = Object.values(tipoVisual).filter(({ conteo }) => conteo !== "sinTipo" || centros.some((centro) => centro.sinTipo > 0));
  const detalle = useChartDetail<string>();
  const groups = centros.map((centro) => tipos.map(({ conteo }) => centro[conteo]));
  const counts = groups.flat();
  const scale = chartScale(counts, true);
  const eje = Math.max(60, 12 + 8 * num(scale.max).length);
  const minimumWidth = eje + 16 + centros.length * (tipos.length * 38 + 26);
  const { measurePlot, plotWidth } = usePlotWidth(minimumWidth);
  const longLabel = counts.reduce((longest, value) => Math.max(longest, num(value).length), 0);
  const top = Math.max(18, 10 + (longLabel > 4 ? longLabel * 7 : 0));
  const plot = { x: eje, y: top, width: plotWidth - eje - 16, height: 166 };
  const svgHeight = top + plot.height + 42;
  const bars = groupedBarGeometry(groups, plot, scale.max);
  const current = centros.find((centro) => centro.pisciculturaId === detalle.active);
  const centerName = (centro: CenterSeries) => `${centro.nombre}${centro.activa ? "" : " (inactiva)"}`;
  const detailText = (centro: CenterSeries) => [
    ...tipos.map(({ nombre, conteo }) => `${nombre}: ${num(centro[conteo])}`),
    `Total: ${num(centro.total)} eventos`, `Ocurrencias: ${num(centro.ocurrencias)}`, `Horas: ${num(centro.horas)} h`,
  ].join(" · ");

  return <section className={`${panelClass} space-y-3`} aria-labelledby="estadisticas-centros"
    onPointerLeave={detalle.leaveSurface}>
    <header>
      <h2 id="estadisticas-centros" className="font-semibold">Eventos por piscicultura</h2>
      <p className="text-sm text-muted">Cantidad de eventos por tipo y centro.</p>
    </header>
    {centros.length === 0 ? <Empty /> : <>
      <ul aria-label="Tipos de evento en el gráfico" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {tipos.map(({ nombre, color }) => <li key={nombre} className="flex items-center gap-1.5">
          <Swatch color={color} />{nombre}
        </li>)}
      </ul>
      <div role="region" aria-label="Gráfico de centros desplazable" tabIndex={0} className={graphicScroll}>
        <div ref={measurePlot} style={{ minWidth: minimumWidth }}>
          <svg width="100%" height={svgHeight} viewBox={`0 0 ${plotWidth} ${svgHeight}`} role="img"
            aria-label="Barras verticales de eventos por piscicultura y tipo">
            <YAxis {...scale} plot={plot} />
            {centros.map((centro, index) => {
              const group = bars[index];
              const slot = plot.width / centros.length;
              return <g key={centro.pisciculturaId} tabIndex={0}
                className="group outline-none" aria-label={`${centerName(centro)}. ${detailText(centro)}`}
                aria-describedby={detalle.active === centro.pisciculturaId ? detalle.id : undefined}
                {...detalle.bind(centro.pisciculturaId)}>
                <rect x={group.center - slot / 2 + 1} y={1} width={slot - 2} height={svgHeight - 2}
                  className={`group-focus-visible:stroke-accent ${detalle.active === centro.pisciculturaId ? "fill-accent/5" : "fill-transparent"}`} />
                {group.bars.map(({ x, y, width, height }, serie) => {
                  const value = groups[index][serie];
                  if (value === 0) return null;
                  const visibleHeight = Math.max(1, height);
                  const topY = y + height - visibleHeight;
                  const text = num(value);
                  const textX = x + width / 2;
                  const textY = topY - 4;
                  return <g key={tipos[serie].nombre}>
                    <rect x={x} y={topY} width={width} height={visibleHeight} fill={tipos[serie].color} />
                    <text x={textX} y={textY} textAnchor={text.length > 4 ? "start" : "middle"}
                      transform={text.length > 4 ? `rotate(-90 ${textX} ${textY})` : undefined}
                      className="fill-foreground text-[11px] font-semibold tabular-nums">{text}</text>
                  </g>;
                })}
                <foreignObject x={group.center - slot / 2 + 3} y={top + plot.height + 5} width={slot - 6} height={34}>
                  <div className="line-clamp-2 text-center text-xs leading-4 wrap-anywhere">{centerName(centro)}</div>
                </foreignObject>
              </g>;
            })}
          </svg>
        </div>
      </div>
      <Detail id={detalle.id} fallback="Pasa por un grupo de barras o enfócalo para ver el detalle del centro.">
        {current && <><strong>{centerName(current)}</strong><br />{detailText(current)}</>}
      </Detail>
      <ChartTable name="pisciculturas">
        <thead className="bg-background"><tr>{["Piscicultura", ...tipos.map(({ nombre }) => nombre), "Total", "Ocurrencias", "Horas"]
          .map((th) => <th key={th} scope="col">{th}</th>)}</tr></thead>
        <tbody>{centros.map((centro) => <tr key={centro.pisciculturaId} className="border-t border-border">
          <th scope="row">{centerName(centro)}</th>
          {tipos.map(({ conteo }) => <td key={conteo}>{num(centro[conteo])}</td>)}
          <td>{num(centro.total)}</td><td>{num(centro.ocurrencias)}</td><td>{num(centro.horas)} h</td>
        </tr>)}</tbody>
      </ChartTable>
    </>}
  </section>;
}

const reasonColors = ["#146F75", "#3E6797", "#427A56", "#9A6535", "#765B91", "#A3485B", "#64748B"];

function Swatch({ color }: { color: string }) {
  return <span aria-hidden="true" className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: color }} />;
}

export function MotivosChart({ motivos, motivosCompletos }: {
  motivos: readonly ReasonSlice[];
  motivosCompletos?: readonly Omit<ReasonSlice, "esOtros">[];
}) {
  const detalle = useChartDetail<string>();
  const center = 100;
  const outer = 91;
  const inner = 54;
  const geometry = donutGeometry(motivos.map(({ ocurrencias }) => ocurrencias), center, outer, inner);
  const active = motivos.find((motivo) => reasonSliceKey(motivo) === detalle.active);
  const motivoName = (item: ReasonSlice) => item.esOtros ? "Otros (agrupados)" : item.nombre;
  const detailText = (item: ReasonSlice) =>
    `${num(item.ocurrencias)} ocurrencias · ${num(item.eventos)} eventos · ${chartPercent(item.porcentaje)}`;

  return <section className={`${panelClass} space-y-3`} aria-labelledby="estadisticas-motivos"
    onPointerLeave={detalle.leaveSurface}>
    <header>
      <h2 id="estadisticas-motivos" className="font-semibold">Ocurrencias por motivo</h2>
      <p className="text-sm text-muted">Participación de cada motivo en el total de ocurrencias.</p>
      {!!motivosCompletos?.length && motivos.some(({ esOtros }) => esOtros) && <p className="text-sm text-muted">
        La dona muestra los seis primeros motivos y agrupa el resto en «Otros». La tabla incluye cada motivo por separado.
      </p>}
    </header>
    {geometry.length === 0 ? <Empty /> : <>
      <div className="flex flex-col items-center gap-4 xl:flex-row">
        <svg role="img" aria-label="Dona proporcional de ocurrencias por motivo" viewBox="0 0 200 200"
          width="200" height="200" className="max-w-full shrink-0">
          {geometry.map(({ index, path }) => {
            const item = motivos[index];
            const key = reasonSliceKey(item);
            const color = reasonColors[index % reasonColors.length];
            const dimmed = detalle.active !== null && detalle.active !== key;
            const shared = {
              tabIndex: 0, "aria-label": `${motivoName(item)}. ${detailText(item)}`, opacity: dimmed ? 0.35 : 1,
              "aria-describedby": detalle.active === key ? detalle.id : undefined,
              ...detalle.bind(key),
            };
            return path === null
              ? <circle key={key} cx={center} cy={center} r={(outer + inner) / 2} fill="none" stroke={color}
                strokeWidth={outer - inner} {...shared} className="outline-none focus-visible:stroke-foreground" />
              : <path key={key} d={path} fill={color} {...shared} className={pointOutline} />;
          })}
        </svg>
        <ul aria-label="Motivos y valores" className="min-w-0 w-full divide-y divide-border">
          {motivos.map((item, index) => {
            const key = reasonSliceKey(item);
            return <li key={key} tabIndex={0} {...detalle.bind(key)} aria-describedby={detalle.active === key ? detalle.id : undefined}
              className={`rounded px-2 py-1.5 text-sm ${focusClass} ${detalle.active === key ? "bg-accent-soft" : ""}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="flex min-w-0 items-baseline gap-2 font-semibold wrap-anywhere">
                  <Swatch color={reasonColors[index % reasonColors.length]} />{motivoName(item)}
                </span>
                <span className="shrink-0 tabular-nums">{chartPercent(item.porcentaje)}</span>
              </div>
              <p className="ml-[1.125rem] text-xs tabular-nums text-muted">{num(item.ocurrencias)} ocurrencias · {num(item.eventos)} eventos</p>
            </li>;
          })}
        </ul>
      </div>
      <Detail id={detalle.id} fallback="Pasa por un sector o una fila, o enfócalos para destacar el motivo.">
        {active && <><strong>{motivoName(active)}</strong><br />{detailText(active)}</>}
      </Detail>
      {!!motivosCompletos?.length && <ChartTable name="todos los motivos">
        <thead className="bg-background"><tr>{["Motivo", "Ocurrencias", "Eventos", "Porcentaje"]
          .map((th) => <th key={th} scope="col">{th}</th>)}</tr></thead>
        <tbody>{motivosCompletos.map((item) => <tr key={reasonSliceKey({ motivoId: item.motivoId, esOtros: false })}
          className="border-t border-border">
          <th scope="row" className="wrap-anywhere">{item.nombre}</th>
          <td>{num(item.ocurrencias)}</td><td>{num(item.eventos)}</td><td>{chartPercent(item.porcentaje)}</td>
        </tr>)}</tbody>
      </ChartTable>}
    </>}
  </section>;
}
