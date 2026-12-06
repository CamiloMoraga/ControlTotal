import Link from "next/link";
import type { ReactNode } from "react";
import { ModuleIcon } from "@/components/layout/module-icon";
import { sistemasLabel } from "@/components/parametros/modelo";
import { formatFechaCivil } from "@/lib/bitacora/dates";
import type { ResumenInicio } from "@/lib/inicio/queries";
import { modules, parametrosNavigation, type ModuleId } from "@/lib/navigation";

const eventosAbiertos = `${modules.eventos.href}?estado=abierto`;
const ficha = parametrosNavigation[1];
const tarjeta = "min-w-0 rounded-lg border border-border bg-surface";
const enlace = "inline-block font-semibold text-accent underline decoration-transparent underline-offset-4 hover:decoration-current focus-visible:decoration-current";
const tipoEvento = {
  fallas: { label: "Falla", tone: "bg-red-50 text-red-800" },
  alarmas: { label: "Alarma", tone: "bg-amber-50 text-amber-900" },
  incidencias: { label: "Incidencia", tone: "bg-teal-50 text-teal-900" },
  sinTipo: { label: "Sin tipo", tone: "bg-background text-foreground" },
} as const;
const tipos = ["fallas", "alarmas", "incidencias", "sinTipo"] as const;
const badge = "inline-block rounded px-1.5 py-0.5 text-xs font-semibold";

function Kpi({ module, title, href = modules[module].href, value, children }: {
  module: ModuleId; title: string; href?: string; value: ReactNode; children: ReactNode;
}) {
  return (
    <Link href={href} prefetch={false} className={`${tarjeta} block p-3 hover:border-accent sm:p-4`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        <ModuleIcon module={module} className="size-4 shrink-0 text-accent" />
      </div>
      <p className="mt-2 text-lg leading-tight font-semibold tracking-tight tabular-nums sm:text-xl">{value}</p>
      <div className="mt-2 text-xs leading-5 text-muted">{children}</div>
    </Link>
  );
}

function Panel({ id, title, children, actions }: {
  id: string; title: string; children: ReactNode; actions: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={`${tarjeta} flex flex-col`}>
      <h2 id={id} className="border-b border-border px-4 py-3 text-sm font-semibold">{title}</h2>
      <div className="flex-1 px-4 py-3 text-sm [overflow-wrap:anywhere]">{children}</div>
      <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border px-4 py-3 text-xs">{actions}</div>
    </section>
  );
}

function EventosPanel({ recientes }: { recientes: ResumenInicio["eventos"]["recientes"] }) {
  return (
    <Panel id="inicio-eventos" title="Eventos en curso más recientes"
      actions={<Link href={eventosAbiertos} prefetch={false} className={enlace}>Ver todos en Eventos</Link>}>
      {recientes.length === 0 ? <p className="text-muted">Sin eventos en curso</p> : (
        <ul className="divide-y divide-border">
          {recientes.map((evento) => {
            const tipo = evento.tipo === "Falla" ? tipoEvento.fallas
              : evento.tipo === "Alarma" ? tipoEvento.alarmas
              : evento.tipo === "Incidencia" ? tipoEvento.incidencias : tipoEvento.sinTipo;
            const motivo = [evento.motivo?.nombre, evento.submotivo?.nombre].filter(Boolean).join(" / ");
            const valor = evento.valor?.trim();
            return (
              <li key={evento.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-[1_1_11rem]">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className={`${badge} ${tipo.tone}`}>{tipo.label}</span>
                    <span className="font-semibold">{evento.piscicultura.nombre}</span>
                  </p>
                  <p className="mt-1 text-xs text-muted">{motivo || "Sin motivo"}</p>
                  {(evento.parametro || valor) && (
                    <p className="mt-0.5 text-xs text-muted">
                      {evento.parametro?.nombre ?? "Valor"}{valor && `: ${valor}${evento.parametro?.unidad ? ` ${evento.parametro.unidad}` : ""}`}
                    </p>
                  )}
                </div>
                <div className="text-xs leading-5 text-muted">
                  {evento.duracion && <p className="tabular-nums">{evento.duracion}</p>}
                  <Link href={evento.href} prefetch={false} className={enlace}>
                    Ver detalle<span className="sr-only">: {tipo.label} en {evento.piscicultura.nombre}{motivo && `, ${motivo}`}</span>
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function CamarasPanel({ centros }: { centros: ResumenInicio["camaras"]["centrosAfectados"] }) {
  return (
    <Panel id="inicio-camaras" title="Centros con cámaras afectadas"
      actions={<Link href={modules.camaras.href} prefetch={false} className={enlace}>Abrir monitor de Cámaras</Link>}>
      {centros.length === 0 ? <p className="text-muted">Todas las cámaras activas están operativas</p> : (
        <ul className="divide-y divide-border">
          {centros.map((centro) => (
            <li key={centro.pisciculturaId} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0">
              <div>
                <p className="font-semibold">{centro.nombre}</p>
                <p className="mt-0.5 text-xs text-muted">
                  {centro.fallas} {centro.fallas === 1 ? "falla" : "fallas"} · {centro.intermitentes} intermitentes
                </p>
              </div>
              <p className="text-xs font-semibold text-foreground tabular-nums">{centro.porcentajeAfectacion}% de afectación</p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function ReportePanel({ reporte }: { reporte: ResumenInicio["reporte"] }) {
  const responsables = reporte.responsables.map((nombre) => nombre.trim()).filter(Boolean);

  return (
    <Panel id="inicio-reporte" title="Reporte de cierre vigente"
      actions={<Link href={modules.diario.href} prefetch={false} className={enlace}>Abrir Reporte</Link>}>
      <dl className="space-y-2">
        <div>
          <dt className="font-medium">Rango</dt>
          <dd className="text-muted tabular-nums">{reporte.rango}</dd>
        </div>
        <div>
          <dt className="font-medium">Responsables</dt>
          <dd className="text-muted">{responsables.join(" · ") || "Sin responsables asignados"}</dd>
        </div>
        <div>
          <dt className="font-medium">Centros con novedades</dt>
          <dd className="text-muted tabular-nums">{reporte.centrosConNovedades}</dd>
        </div>
      </dl>
    </Panel>
  );
}

function BitacoraPanel({ bitacora }: { bitacora: ResumenInicio["bitacora"] }) {
  return (
    <Panel id="inicio-bitacora" title="Bitácora de hoy"
      actions={<Link href={modules.bitacora.href} prefetch={false} className={enlace}>Abrir Bitácora</Link>}>
      <dl className="space-y-2">
        {bitacora.map(({ codigo, nombre, personal, tieneRegistro }) => (
          <div key={codigo}>
            <dt className="font-medium">{nombre}</dt>
            <dd className="text-muted">{!tieneRegistro ? "Sin registro hoy" : personal || "Registro sin personal"}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

function ParametrosPanel({ parametros }: { parametros: ResumenInicio["parametros"] }) {
  const responsable = parametros.responsable?.trim();

  return (
    <Panel id="inicio-parametros" title="Parámetros · Santa Juana (hoy)"
      actions={
        <>
          <Link href={modules.parametros.href} prefetch={false} className={enlace}>Abrir Parámetros</Link>
          <Link href={ficha.href} prefetch={false} className={enlace}>Abrir Ficha de Crianza</Link>
        </>
      }>
      <p className="mb-2 text-xs text-muted">
        {!parametros.existeJornada ? "Sin jornada registrada" : responsable ? `Responsable: ${responsable}` : "Sin responsable asignado"}
      </p>
      <dl className="space-y-0.5">
        {parametros.sistemas.map(({ sistema, horariosCompletados, horariosTotales }) => (
          <div key={sistema} className="flex justify-between gap-2">
            <dt>{sistemasLabel[sistema]}</dt>
            <dd className="text-muted tabular-nums">{horariosCompletados}/{horariosTotales}</dd>
          </div>
        ))}
        <div className="mt-2 flex justify-between gap-2 border-t border-border pt-2 font-semibold">
          <dt>Total de horarios registrados</dt>
          <dd className="tabular-nums">{parametros.horariosCompletados}/{parametros.horariosTotales}</dd>
        </div>
      </dl>
    </Panel>
  );
}

export function ResumenInicioView({ resumen }: { resumen: ResumenInicio }) {
  const { eventos, camaras, reporte, bitacora, parametros } = resumen;
  const { fallas, intermitentes, afectadas, porcentajeAfectacion, totalActivas } = camaras.totales;
  const estadoCamaras = afectadas || !totalActivas ? `${porcentajeAfectacion}% de afectación` : "100% OK";
  const registros = bitacora.filter(({ tieneRegistro }) => tieneRegistro).length;

  return (
    <div className="space-y-4">
      <section aria-label="Indicadores operacionales" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi module="eventos" title="Eventos en curso" href={eventosAbiertos} value={eventos.totalEnCurso}>
          <ul className="flex flex-wrap gap-1">
            {tipos.filter((tipo) => tipo !== "sinTipo" || eventos.porTipo[tipo] > 0).map((tipo) => (
              <li key={tipo} className={`${badge} ${tipoEvento[tipo].tone}`}>
                {eventos.porTipo[tipo]} {tipoEvento[tipo].label}
              </li>
            ))}
          </ul>
        </Kpi>
        <Kpi module="camaras" title={modules.camaras.title} value={estadoCamaras}>
          {fallas} {fallas === 1 ? "falla" : "fallas"} · <span title="Intermitentes">{intermitentes} interm.</span> de {totalActivas} activas
        </Kpi>
        <Kpi module="diario" title={modules.diario.title}
          value={<time dateTime={reporte.fechaEmision}>{formatFechaCivil(reporte.fechaEmision)}</time>}>
          <span className={reporte.existe ? "font-semibold text-accent" : ""}>{reporte.existe ? "Guardado" : "Sin iniciar"}</span>
          {" · "}{reporte.eventosEnVentana} {reporte.eventosEnVentana === 1 ? "evento" : "eventos"}
        </Kpi>
        <Kpi module="bitacora" title={modules.bitacora.title} value={`${registros}/${bitacora.length}`}>
          Centros con registro hoy
        </Kpi>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <EventosPanel recientes={eventos.recientes} />
        <CamarasPanel centros={camaras.centrosAfectados} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <ReportePanel reporte={reporte} />
        <BitacoraPanel bitacora={bitacora} />
        <ParametrosPanel parametros={parametros} />
      </div>
    </div>
  );
}
