import Link from "next/link";
import { lineasNovedades } from "@/lib/reportes/novedades-ui";
import {
  cabeceraExportacion, camposEvento, editarEventoHref, etiquetaFallas, ETIQUETA_FECHA_REPORTE,
  ETIQUETA_RANGO_REPORTE, EVENTOS_VACIO, parametroEvento, presentacionEvento, resumenEvento,
  SIN_ASIGNAR, sinDato, TURNOS_REPORTE, type ReporteCentro, type ReporteEvento,
} from "@/lib/reportes/presentation";
import type { ReporteDiarioConsolidado } from "@/lib/reportes/queries";

export const tarjetaTurno = "min-w-0 rounded-md border border-teal-100 bg-accent-soft/60 p-2.5";
export const etiquetaTurno = "text-xs font-bold uppercase tracking-wide text-[#115e63]";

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
  const { tipo, estado, corte, tono, titulo, area, valor, comentario } = presentacionEvento(evento);
  const campos = imprimir ? camposEvento(evento) : resumenEvento(evento);
  return <li className="reporte-evento min-w-0 space-y-2 rounded-md border border-border border-l-4 bg-surface p-3"
    style={{ borderLeftColor: tono.borde }}>
    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span className="min-w-0 rounded-full border border-current px-2 py-0.5 text-xs font-semibold wrap-anywhere"
          style={{ backgroundColor: tono.suave, color: tono.tinta }}>{tipo}</span>
        <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${evento.fin
          ? "border-slate-200 bg-slate-100 text-slate-700" : "border-teal-200 bg-accent-soft text-[#115e63]"}`}>{estado}</span>
      </div>
      <strong className="ml-auto text-right text-xs tabular-nums">{corte}</strong>
    </div>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 max-w-full">
        <h4 className="font-bold wrap-anywhere">{titulo}</h4>
        {area && <p className="text-sm font-semibold whitespace-pre-wrap wrap-anywhere text-[#115e63]">Área: {area}</p>}
        {!imprimir && evento.parametro && <p className="text-sm wrap-anywhere text-muted">Parámetro: {parametroEvento(evento)}</p>}
      </div>
      {valor && <p className="max-w-full rounded-md border border-teal-200 bg-accent-soft px-2.5 py-1 text-sm font-bold whitespace-pre-wrap wrap-anywhere text-[#115e63]">
        <span className="text-xs">VALOR:</span> {valor}
      </p>}
    </div>
    {comentario && <div className="rounded-md bg-slate-50 p-2.5 text-sm">
      <p className="font-semibold">Comentario</p>
      <p className="whitespace-pre-wrap wrap-anywhere">{comentario}</p>
    </div>}
    <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2 print:grid-cols-2">
      {campos.map(([label, dato]) => dato && <div key={label} className="min-w-0">
        <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
        <dd className="font-semibold whitespace-pre-wrap wrap-anywhere">{dato}</dd>
      </div>)}
    </dl>
    {!imprimir && <Link href={editarEventoHref(evento)} prefetch={false} aria-label={`Editar en Eventos: ${titulo}`}
      className="inline-block rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-[#115e63] hover:bg-accent-soft">
      Editar en Eventos
    </Link>}
  </li>;
}

export function ReporteEventos({ centro, imprimir = false }: { centro: ReporteCentro; imprimir?: boolean }) {
  return <section className="space-y-2">
    <h3 className="text-sm font-bold">{etiquetaFallas(centro.eventos.length)}</h3>
    {centro.eventos.length > 0 ? <ul className="space-y-2">{centro.eventos.map((evento) =>
      <ReporteEventoTarjeta key={evento.id} evento={evento} imprimir={imprimir} />)}</ul>
      : <p className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-sm text-muted">{EVENTOS_VACIO}</p>}
  </section>;
}

export function ReporteImpresion({ data }: { data: ReporteDiarioConsolidado }) {
  const { cabecera, pisciculturas } = data;
  const { titulo, fecha, rango, responsables } = cabeceraExportacion(cabecera);
  return <div className="reporte-solo-impresion">
    <header className="mb-4 space-y-1.5 border-b-2 border-accent pb-3">
      <h1 className="text-xl font-bold text-accent">{titulo}</h1>
      <p className="text-sm"><strong>{ETIQUETA_FECHA_REPORTE}:</strong> {fecha}</p>
      <p className="w-fit max-w-full rounded-full border border-teal-200 bg-accent-soft px-3 py-2 text-sm font-bold tabular-nums wrap-anywhere text-[#115e63]">{ETIQUETA_RANGO_REPORTE}: {rango}</p>
      <section className="rounded-md border border-teal-100 bg-accent-soft/60 p-2.5">
        <h2 className="mb-1 text-sm font-bold text-[#115e63]">Responsables</h2>
        <dl className="grid grid-cols-3 gap-2 text-sm">
          {responsables.map(([label, nombre]) => <div key={label} className="min-w-0">
            <dt className={etiquetaTurno}>{label}</dt><dd className="wrap-anywhere">{nombre}</dd>
          </div>)}
        </dl>
      </section>
    </header>
    {pisciculturas.length === 0 && <p>No hay pisciculturas para este período.</p>}
    {pisciculturas.map((centro) => <article key={centro.pisciculturaId}
      className="reporte-centro-impresion mb-4 rounded-md border border-border bg-surface">
      <header className="flex flex-wrap items-center gap-2 rounded-t-md bg-[#146f75] px-3 py-2 text-white">
        <h2 className="min-w-0 text-lg font-bold wrap-anywhere">{centro.nombre}</h2>
        {!centro.activa && <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-[#115e63]">Centro histórico (inactivo)</span>}
      </header>
      <div className="space-y-2 p-3">
        <dl className="grid grid-cols-3 gap-2 text-sm">
          {TURNOS_REPORTE.map(([campo, label]) => <div key={campo} className={tarjetaTurno}>
            <dt className={etiquetaTurno}>{label}</dt>
            <dd className={`whitespace-pre-wrap wrap-anywhere ${centro[campo] ? "" : "text-muted italic"}`}>{centro[campo] || SIN_ASIGNAR}</dd>
          </div>)}
        </dl>
        <section className="text-sm"><h3 className="font-bold">Novedades</h3><NovedadesFormateadas texto={centro.novedades} /></section>
        <ReporteEventos centro={centro} imprimir />
      </div>
    </article>)}
  </div>;
}
