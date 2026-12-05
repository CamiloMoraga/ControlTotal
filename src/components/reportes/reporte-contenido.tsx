import Link from "next/link";
import { lineasNovedades } from "@/lib/reportes/novedades-ui";
import {
  cabeceraExportacion, camposEvento, detalleVisualReporte, editarEventoHref, estadoCentroReporte, etiquetaFallas,
  ETIQUETA_RANGO_REPORTE, EVENTOS_VACIO, indicadoresReporte, resumenEvento,
  SIN_ASIGNAR, sinDato, SUBTITULO_GENERAL, SUBTITULO_REPORTE, TITULO_REPORTE, TURNOS_REPORTE,
  type ReporteCentro, type ReporteEvento,
} from "@/lib/reportes/presentation";
import type { ReporteDiarioConsolidado } from "@/lib/reportes/queries";

export const tarjetaTurno = "reporte-bloque min-w-0 rounded-lg border p-2.5";
export const etiquetaTurno = "reporte-etiqueta text-xs font-bold uppercase tracking-wide";

const iconos = {
  monitoreo: "M2 12h4l3-6 4 12 3-6h6",
  centros: "M3 20h18M5 20V8l7-4 7 4v12M10 20v-5h4v5",
  activos: "M12 4 3 20h18L12 4Zm0 6v4m0 3h.01",
  sinFallas: "M3 12l6 6L21 6",
  novedades: "M5 3h11l3 3v15H5zM8 10h8m-8 4h8m-8 4h5",
} as const;

function IconoReporte({ tipo }: { tipo: keyof typeof iconos }) {
  const tamano = 20;
  return <svg aria-hidden="true" width={tamano} height={tamano} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d={iconos[tipo]} />
  </svg>;
}

export function IdentidadReporte({ cabecera }: { cabecera?: ReporteDiarioConsolidado["cabecera"] }) {
  const datos = cabecera ? cabeceraExportacion(cabecera) : null;
  return <div className="reporte-identidad flex flex-wrap items-start justify-between gap-x-5 gap-y-3">
    <div className="flex min-w-0 items-start gap-3">
      <span className="reporte-insignia grid size-8 shrink-0 place-items-center rounded-md"><IconoReporte tipo="monitoreo" /></span>
      <div className="min-w-0">
        <h1 className="reporte-titulo text-xl font-bold tracking-tight wrap-anywhere sm:text-2xl">{TITULO_REPORTE} — {SUBTITULO_REPORTE}</h1>
        <p className="reporte-secundario text-sm">{SUBTITULO_GENERAL}</p>
      </div>
    </div>
    {datos && <div className="flex min-w-0 flex-wrap gap-2">
      <p className="reporte-pill reporte-pill-emision reporte-mono">Emisión: {datos.fecha}</p>
      <p className="reporte-pill reporte-pill-rango reporte-mono">{ETIQUETA_RANGO_REPORTE}: {datos.rango}</p>
    </div>}
  </div>;
}

export function IndicadoresReporte({ centros }: { centros: readonly ReporteCentro[] }) {
  return <dl aria-label="Indicadores del consolidado" className="grid grid-cols-2 gap-4 lg:grid-cols-4 print:grid-cols-4 print:gap-2">
    {indicadoresReporte(centros).map(({ key, label, valor }) => <div key={key} data-kpi={key}
      className="reporte-kpi min-w-0 rounded-lg border p-3">
      <dt className="flex items-center gap-2 text-sm font-semibold wrap-anywhere">
        <span className="reporte-kpi-icono grid size-8 shrink-0 place-items-center rounded-md"><IconoReporte tipo={key} /></span>
        <span className="min-w-0">{label}</span>
      </dt>
      <dd className="reporte-mono mt-1 text-2xl font-bold">{valor}</dd>
    </div>)}
  </dl>;
}

export function EstadoCentroReporte({ centro }: { centro: ReporteCentro }) {
  const { estado, etiqueta } = estadoCentroReporte(centro);
  return <span className="reporte-estado-pill reporte-badge-centro" data-tono={estado}>{etiqueta}</span>;
}

export function NovedadesFormateadas({ texto }: { texto: string | null }) {
  const lineas = lineasNovedades(texto || sinDato);
  const bloques: (typeof lineas)[] = [];
  for (const linea of lineas) {
    const previo = bloques.at(-1);
    if (linea.vineta && previo?.[0].vineta) previo.push(linea);
    else bloques.push([linea]);
  }
  function mostrarPartes(linea: (typeof lineas)[number]) {
    return linea.partes.map(({ texto, negrita }, i) => negrita ? <strong key={i}>{texto}</strong> : texto);
  }
  return <div className="whitespace-pre-wrap wrap-anywhere">
    {bloques.map((bloque, i) => bloque[0].vineta
      ? <ul key={i} className="list-disc pl-5">{bloque.map((linea, j) => <li key={j}>{mostrarPartes(linea)}</li>)}</ul>
      : <p key={i}>{bloque[0].partes.some(({ texto }) => texto) ? mostrarPartes(bloque[0]) : <br />}</p>)}
  </div>;
}

export function ReporteEventoTarjeta({ evento, imprimir = false }: { evento: ReporteEvento; imprimir?: boolean }) {
  const { tipo, estado, corte, estadoVisual, titulo, area, valor, comentario, parametro, total } = detalleVisualReporte(evento);
  const campos = imprimir ? camposEvento(evento) : resumenEvento(evento);
  return <li data-tono={estadoVisual} className="reporte-evento min-w-0 space-y-3 rounded-lg border border-l-4 p-3 sm:p-4 print:p-3">
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="reporte-tipo reporte-pill" data-critico={evento.tipo === "Falla"}>{tipo}</span>
        <span className="reporte-estado-pill">{estado}</span>
        {area && <span className="reporte-evento-blanco rounded-md border px-2 py-0.5 text-xs font-semibold wrap-anywhere">Área: {area}</span>}
      </div>
      <div className="reporte-corte reporte-mono ml-auto max-w-full rounded-md border px-2 py-1 text-right text-xs wrap-anywhere">
        <strong>{corte}</strong>
        {total && <p>Duración total: {total}</p>}
      </div>
    </div>
    <div className="reporte-evento-blanco reporte-focal flex flex-wrap items-start gap-x-4 gap-y-2 rounded-md border p-3">
      <div className="min-w-0 flex-[1_1_10rem]">
        <p className={etiquetaTurno}>Parámetro</p>
        <h5 className="text-base font-bold whitespace-pre-wrap wrap-anywhere">{parametro}</h5>
        {titulo !== parametro && titulo !== tipo && <p className="text-sm whitespace-pre-wrap wrap-anywhere">{titulo}</p>}
      </div>
      {valor && <p className="reporte-valor reporte-mono min-w-0 flex-[0_1_9rem] text-xl font-bold whitespace-pre-wrap wrap-anywhere">
        <span className={`${etiquetaTurno} block`}>Valor medido</span>{valor}
      </p>}
    </div>
    {comentario && <div className="reporte-evento-blanco rounded-md border p-2.5 text-sm">
      <p className="font-semibold">Comentario</p>
      <p className="whitespace-pre-wrap wrap-anywhere">{comentario}</p>
    </div>}
    <dl className="reporte-metadatos grid grid-cols-2 gap-x-4 gap-y-2 border-t pt-2.5 text-sm">
      {campos.map(([label, dato]) => dato && <div key={label} className="min-w-0">
        <dt className="text-xs font-semibold uppercase tracking-wide">{label}</dt>
        <dd className={`font-semibold whitespace-pre-wrap wrap-anywhere ${label === "Inicio" || label === "Fin" ? "reporte-mono" : ""}`}>{dato}</dd>
      </div>)}
    </dl>
    {!imprimir && <Link href={editarEventoHref(evento)} prefetch={false} aria-label={`Editar en Eventos: ${titulo}`}
      className="reporte-boton inline-block rounded-md border px-3 py-1.5 text-sm font-semibold">
      Editar en Eventos
    </Link>}
  </li>;
}

export function ReporteEventos({ centro, imprimir = false }: { centro: ReporteCentro; imprimir?: boolean }) {
  return <section className="space-y-2">
    <h4 className="text-sm font-bold">{etiquetaFallas(centro.eventos.length)}</h4>
    {centro.eventos.length > 0 ? <ul className="space-y-2">{centro.eventos.map((evento) =>
      <ReporteEventoTarjeta key={evento.id} evento={evento} imprimir={imprimir} />)}</ul>
      : <p data-tono="sinFallas" className="reporte-eventos-vacio rounded-md border p-2.5 text-sm">{EVENTOS_VACIO}</p>}
  </section>;
}

export function ReporteImpresion({ data }: { data: ReporteDiarioConsolidado }) {
  const { cabecera, pisciculturas } = data;
  const { responsables } = cabeceraExportacion(cabecera);
  return <div className="reporte-solo-impresion">
    <header className="reporte-panel mb-3 space-y-3 rounded-lg border p-3">
      <IdentidadReporte cabecera={cabecera} />
      <section className={`${tarjetaTurno} space-y-1`}>
        <h2 className={etiquetaTurno}>Responsables</h2>
        <dl className="grid grid-cols-3 gap-2 text-sm">
          {responsables.map(([label, nombre]) => <div key={label} className="min-w-0">
            <dt className={etiquetaTurno}>{label}</dt><dd className="wrap-anywhere">{nombre}</dd>
          </div>)}
        </dl>
      </section>
    </header>
    <div className="mb-3"><IndicadoresReporte centros={pisciculturas} /></div>
    <h2 className="mb-2 font-bold">Estado por centro</h2>
    {pisciculturas.length === 0 && <p>No hay pisciculturas para este período.</p>}
    {pisciculturas.map((centro) => <article key={centro.pisciculturaId} data-tono={estadoCentroReporte(centro).estado}
      className="reporte-centro reporte-centro-impresion mb-4 rounded-lg border">
      <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <h3 className="reporte-titulo min-w-0 text-lg font-bold wrap-anywhere">{centro.nombre}</h3>
        <EstadoCentroReporte centro={centro} />
        {!centro.activa && <span className="reporte-pill">Centro histórico (inactivo)</span>}
      </header>
      <div className="space-y-2 p-3">
        <dl className="grid grid-cols-3 gap-2 text-sm">
          {TURNOS_REPORTE.map(([campo, label]) => <div key={campo} className={tarjetaTurno}>
            <dt className={etiquetaTurno}>{label}</dt>
            <dd className={`whitespace-pre-wrap wrap-anywhere ${centro[campo] ? "" : "text-muted italic"}`}>{centro[campo] || SIN_ASIGNAR}</dd>
          </div>)}
        </dl>
        <section className={`${tarjetaTurno} text-sm`}>
          <h4 className={etiquetaTurno}>Novedades</h4>
          <NovedadesFormateadas texto={centro.novedades?.trim() ? centro.novedades : null} />
        </section>
        <ReporteEventos centro={centro} imprimir />
      </div>
    </article>)}
  </div>;
}
