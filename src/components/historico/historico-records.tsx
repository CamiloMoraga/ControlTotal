import Link from "next/link";
import type { ReactNode } from "react";
import { limpiarFormatoBitacora } from "@/components/bitacora/format-bitacora";
import { formatFechaCivil, shiftFechaCivil } from "@/lib/bitacora/dates";
import { eventoDateValue } from "@/lib/eventos/datetime";
import type { HistoricoResultado } from "@/lib/historico/queries";

type Resultado = Extract<HistoricoResultado, { ok: true }>;
type Item<Tab extends Resultado["tab"]> = Extract<Resultado, { tab: Tab }>["items"][number];

const cell = "px-4 py-3 align-top";
const nameCell = `${cell} text-left font-semibold`;
const textWrap = "whitespace-pre-wrap wrap-anywhere";
const badges = {
  red: "border-red-200 bg-red-50 text-red-900",
  amber: "border-amber-200 bg-amber-50 text-amber-900",
  teal: "border-teal-200 bg-teal-50 text-teal-900",
  gray: "border-border bg-background text-foreground",
} as const;

function Badge({ tone = "gray", children }: { tone?: keyof typeof badges; children: ReactNode }) {
  return <span className={`inline-block max-w-full rounded-full border px-2 py-0.5 text-xs font-semibold wrap-anywhere ${badges[tone]}`}>
    {children}
  </span>;
}

function Centro({ nombre, activa }: { nombre: string; activa: boolean }) {
  return <>
    <span className="wrap-anywhere">{nombre}</span>
    {!activa && <span className="ml-2"><Badge>Inactiva</Badge></span>}
  </>;
}

function Campo({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return <div className={`min-w-0 ${className}`}>
    <dt className="text-xs font-semibold text-muted">{label}</dt>
    <dd className={textWrap}>{children}</dd>
  </div>;
}

function texto(value: string | null | undefined) {
  return value?.trim() ? value : "—";
}

function fechaHoraLabel(value: Date) {
  const { local } = eventoDateValue(value);
  return `${formatFechaCivil(local.slice(0, 10))} ${local.slice(11, 16)}`;
}

function fechaHora(value: Date) {
  return <time dateTime={value.toISOString()}>{fechaHoraLabel(value)}</time>;
}

function Fecha({ fecha }: { fecha: string }) {
  return <time dateTime={fecha} className="whitespace-nowrap tabular-nums">{formatFechaCivil(fecha)}</time>;
}

function duracion(ms: number) {
  if (ms === 0) return "0 s";
  if (ms < 1_000) return "< 1 s";
  let segundos = Math.floor(ms / 1_000);
  const partes: string[] = [];
  for (const [unidad, abreviatura] of [[86_400, "d"], [3_600, "h"], [60, "min"], [1, "s"]] as const) {
    const cantidad = Math.floor(segundos / unidad);
    if (cantidad) partes.push(`${cantidad} ${abreviatura}`);
    segundos %= unidad;
  }
  return partes.join(" ");
}

function Intervalo({ inicio, fin, duracionMs }: { inicio: Date; fin: Date | null; duracionMs: number }) {
  return <dl className="space-y-2 tabular-nums">
    <Campo label="Inicio">{fechaHora(inicio)}</Campo>
    <Campo label="Fin">{fin ? fechaHora(fin) : "—"}</Campo>
    <Campo label="Duración">{duracion(duracionMs)}</Campo>
  </dl>;
}

function AbrirOrigen({ href, label, contexto }: { href: string; label: string; contexto: string }) {
  return <Link href={href} prefetch={false} className="inline-block font-semibold text-accent underline underline-offset-2 hover:text-foreground">
    {label}<span className="sr-only">: {contexto}</span>
  </Link>;
}

function Tabla({ columns, label, children }: { columns: readonly string[]; label: string; children: ReactNode }) {
  return <>
    <p className="px-4 py-2 text-xs text-muted xl:hidden">Desplaza la tabla horizontalmente para ver todas las columnas.</p>
    <div tabIndex={0} role="region" aria-label={label}
      className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
      <table className="w-full min-w-[46rem] text-left text-sm">
        <thead className="bg-background text-xs text-muted">
          <tr>{columns.map((columna) => <th key={columna} scope="col" className={`${cell} font-semibold`}>{columna}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
    </div>
  </>;
}

function tipoEvento(tipo: string | null): keyof typeof badges {
  switch (tipo) {
    case "Falla": return "red";
    case "Alarma": return "amber";
    case "Incidencia": return "teal";
    default: return "gray";
  }
}

function EventoRow({ item }: { item: Item<"eventos"> }) {
  const { piscicultura, tipo, estado, motivo, submotivo, area, parametro, valor, estanques } = item;
  return <tr>
    <th scope="row" className={nameCell}><Centro {...piscicultura} /></th>
    <td className={cell}><div className="flex min-w-24 max-w-40 flex-wrap gap-1.5">
      <Badge tone={tipoEvento(tipo)}>{tipo?.trim() ? tipo : "Sin tipo"}</Badge>
      <Badge tone={estado === "abierto" ? "amber" : "gray"}>{estado === "abierto" ? "En curso" : "Finalizado"}</Badge>
    </div></td>
    <td className={`${cell} min-w-36`}><Intervalo {...item} /></td>
    <td className={`${cell} min-w-44`}>
      <dl className="space-y-2">
        <Campo label="Motivo">{texto(motivo?.nombre)}</Campo>
        {submotivo && <Campo label="Submotivo">{submotivo.nombre}</Campo>}
        {area && <Campo label="Área">{area.nombre}</Campo>}
        {parametro && <Campo label="Parámetro">{parametro.nombre}{parametro.unidad ? ` (${parametro.unidad})` : ""}</Campo>}
        {valor?.trim() && <Campo label="Valor">{valor}</Campo>}
        {estanques.length > 0 && <Campo label="Estanques">
          <ul className="mt-1 flex flex-wrap gap-1">{estanques.map((estanque) => <li key={estanque}><Badge>{estanque}</Badge></li>)}</ul>
        </Campo>}
      </dl>
    </td>
    <td className={`${cell} min-w-40`}>
      <dl className="space-y-2">
        <Campo label="Personal">{texto(item.personal)}</Campo>
        <Campo label="Observación">{texto(item.observacion)}</Campo>
      </dl>
    </td>
    <td className={cell}><AbrirOrigen href={item.href} label="Ver en Eventos"
      contexto={`${piscicultura.nombre}, ${motivo?.nombre ?? tipo ?? "evento"}, ${fechaHoraLabel(item.inicio)}`} /></td>
  </tr>;
}

function CamaraRow({ item }: { item: Item<"camaras"> }) {
  const { camara, piscicultura, tipo, estado } = item;
  return <tr>
    <th scope="row" className={nameCell}>
      <div className="wrap-anywhere">{camara.nombre}{!item.camaraActiva && <span className="ml-2"><Badge>Inactiva</Badge></span>}</div>
      <div className="mt-1 font-normal text-muted"><Centro nombre={piscicultura.nombre} activa={item.pisciculturaActiva} /></div>
    </th>
    <td className={cell}><div className="flex min-w-26 flex-wrap gap-1.5">
      <Badge tone={tipo === "FALLA" ? "red" : "amber"}>{tipo === "FALLA" ? "Falla" : "Intermitente"}</Badge>
      <Badge tone={estado === "abierto" ? "amber" : "gray"}>{estado === "abierto" ? "Abierta" : "Cerrada"}</Badge>
    </div></td>
    <td className={`${cell} min-w-36`}><Intervalo {...item} /></td>
    <td className={`${cell} min-w-40 ${textWrap}`}>{texto(item.observacion)}</td>
    <td className={cell}><AbrirOrigen href={item.href} label="Ir al monitor" contexto={`${camara.nombre}, ${piscicultura.nombre}`} /></td>
  </tr>;
}

function extractoActividades(contenido: string | null) {
  if (contenido === null) return "—";
  // La bitácora preserva literalmente las marcas sin pareja; en este extracto
  // no se muestran, aunque hayan quedado así en el registro original.
  const plano = limpiarFormatoBitacora(contenido).replace(/^- /gm, "").replace(/\*\*|\[\/?rojo\]/g, "").trim();
  if (!plano) return "—";
  const lineas = plano.split("\n", 6);
  const caracteres = [...lineas.slice(0, 5).join("\n")];
  return lineas.length > 5 || caracteres.length > 280 ? `${caracteres.slice(0, 280).join("").trimEnd()}…` : plano;
}

function BitacoraRow({ item }: { item: Item<"bitacora"> }) {
  return <tr>
    <th scope="row" className={nameCell}>
      <Fecha fecha={item.fecha} />
      <div className="mt-1"><Centro {...item.piscicultura} /></div>
    </th>
    <td className={`${cell} ${textWrap}`}>{texto(item.cabana)}</td>
    <td className={`${cell} ${textWrap}`}>{texto(item.tarde)}</td>
    <td className={`${cell} ${textWrap}`}>{texto(item.noche)}</td>
    <td className={`${cell} min-w-48 ${textWrap}`}>{extractoActividades(item.contenido)}</td>
    <td className={cell}><AbrirOrigen href={item.href} label="Abrir Bitácora"
      contexto={`${item.piscicultura.nombre}, ${formatFechaCivil(item.fecha)}`} /></td>
  </tr>;
}

function ReporteCard({ item, centroId }: { item: Item<"reportes">; centroId?: string }) {
  const diaAnterior = shiftFechaCivil(item.fechaEmision, -1);
  return <article className="min-w-0 rounded-md border border-border">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-4 py-3">
      <h3 className="font-semibold">Emisión: <Fecha fecha={item.fechaEmision} /></h3>
      <AbrirOrigen href={item.href} label="Abrir Reporte" contexto={formatFechaCivil(item.fechaEmision)} />
    </header>
    <div className="space-y-3 p-4">
      <dl className="grid gap-3 sm:grid-cols-2">
        <Campo label="Ventana horaria">
          <span className="tabular-nums">
            {diaAnterior ? <Fecha fecha={diaAnterior} /> : "Día anterior"} {item.horaInicio.slice(0, 5)}
            {" a "}<Fecha fecha={item.fechaEmision} /> {item.horaFin.slice(0, 5)}
          </span>
        </Campo>
        <Campo label="Responsables">{item.responsables.length > 0 ? item.responsables.join(", ") : "—"}</Campo>
      </dl>
      {item.centros.length === 0 ? <p className="text-sm text-muted">Sin detalles de pisciculturas.</p> :
        <ul aria-label="Pisciculturas del reporte" className="grid gap-3 xl:grid-cols-2">
          {item.centros.map((centro) => {
            const seleccionado = centro.id === centroId;
            return <li key={centro.detalleId} className={`min-w-0 rounded-md border p-3 ${
              seleccionado ? "border-accent bg-accent-soft" : "border-border"
            }`}>
              <h4 className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm font-semibold">
                <span><Centro {...centro} /></span>
                {seleccionado && <Badge tone="teal">Centro filtrado</Badge>}
              </h4>
              <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
                <Campo label="Cabaña / Permanencia">{texto(centro.cabana)}</Campo>
                <Campo label="Tarde">{texto(centro.tarde)}</Campo>
                <Campo label="Noche">{texto(centro.noche)}</Campo>
                <Campo label="Novedades" className="sm:col-span-3">{texto(centro.novedades)}</Campo>
              </dl>
            </li>;
          })}
        </ul>}
    </div>
  </article>;
}

export function HistoricoRecords({ data }: { data: Resultado }) {
  switch (data.tab) {
    case "eventos": return <Tabla label="Tabla de eventos"
      columns={["Piscicultura", "Tipo y estado", "Intervalo", "Clasificación", "Registro", "Origen"]}>
      {data.items.map((item) => <EventoRow key={item.id} item={item} />)}
    </Tabla>;
    case "camaras": return <Tabla label="Tabla de incidencias de cámaras"
      columns={["Cámara y piscicultura", "Tipo y estado", "Intervalo", "Observación", "Origen"]}>
      {data.items.map((item) => <CamaraRow key={item.id} item={item} />)}
    </Tabla>;
    case "bitacora": return <Tabla label="Tabla de bitácoras"
      columns={["Fecha y piscicultura", "Cabaña / Permanencia", "Tarde", "Noche", "Actividades (extracto)", "Origen"]}>
      {data.items.map((item) => <BitacoraRow key={item.id} item={item} />)}
    </Tabla>;
    case "reportes": return <div className="space-y-3 p-4">
      {data.items.map((item) => <ReporteCard key={item.id} item={item} centroId={data.filtros.pisciculturaId} />)}
    </div>;
  }
}
