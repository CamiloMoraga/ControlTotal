import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { EventoDetail } from "@/components/eventos/evento-detail";
import type { EventoCatalogs, EventoEditorSource } from "@/components/eventos/evento-editor-types";
import { EventoFilters } from "@/components/eventos/evento-filters";
import { EventoList } from "@/components/eventos/evento-list";
import { EventoMutationPanel } from "@/components/eventos/evento-mutation-panel";
import { EventoDeletionFeedback } from "@/components/eventos/evento-mutation-panel.feedback";
import { alertClass, buttonPrimary, buttonSecondary } from "@/components/eventos/evento-styles";
import { requireAuthorizedUser } from "@/lib/auth";
import { eventoDateValue } from "@/lib/eventos/datetime";
import {
  queryCatalogosActivosEvento, queryEventoDetalle, queryEventos, queryPisciculturasFiltroEvento,
} from "@/lib/eventos/queries";
import { EVENTO_VISTAS, eventosHref, lastEventoPage, parseEventoSearch, type EventoSearchParams } from "@/lib/eventos/search";
import { modules } from "@/lib/navigation";

export const metadata = { title: `${modules.eventos.title} | Control Total` };

type Search = ReturnType<typeof parseEventoSearch>;
type Detail = NonNullable<Awaited<ReturnType<typeof queryEventoDetalle>>>;
type Catalogs = Awaited<ReturnType<typeof queryCatalogosActivosEvento>>;

async function readPage({ data, panel }: Search) {
  const { prisma } = await import("@/lib/prisma");
  const result = await prisma.$transaction(async (tx) => {
    const pisciculturas = await queryPisciculturasFiltroEvento(tx);
    if (!data) return { pisciculturas, list: null, detail: null, catalogs: null };

    const list = await queryEventos(tx, data);
    const detail = panel && panel.mode !== "nuevo" ? await queryEventoDetalle(tx, panel.id) : null;
    const catalogs = panel?.mode === "nuevo" ? await queryCatalogosActivosEvento(tx)
      : panel?.mode === "editar" && detail
        ? await queryCatalogosActivosEvento(tx, detail.motivo?.activo === false ? detail.motivo.id : undefined)
        : null;
    return { pisciculturas, list, detail, catalogs };
  }, { isolationLevel: "RepeatableRead" });
  return { ...result, asOf: Date.now() };
}

function editorCatalogs(catalogs: Catalogs): EventoCatalogs {
  return {
    pisciculturaId: catalogs.pisciculturas,
    parametroId: catalogs.parametros.map(({ id, nombre, unidad }) => ({ id, nombre, unidad })),
    categoriaId: catalogs.categorias, condicionId: catalogs.condiciones, areaId: catalogs.areas,
    motivoId: catalogs.motivos, submotivoId: catalogs.submotivos,
  };
}

function editorSource(panel: Search["panel"], detail: Detail | null, catalogs: Catalogs | null): EventoEditorSource | null {
  if (!panel || panel.mode === "detalle") return null;
  if (panel.mode === "nuevo") return catalogs ? { mode: "nuevo", catalogs: editorCatalogs(catalogs) } : null;
  if (!detail) return null;
  const context = {
    id: detail.id, expectedUpdatedAt: detail.updatedAt.toISOString(), piscicultura: detail.piscicultura.nombre,
    inicio: eventoDateValue(detail.inicio), fin: detail.fin && eventoDateValue(detail.fin),
  };
  if (panel.mode === "cerrar" || panel.mode === "reabrir") return { mode: panel.mode, event: context };
  if (panel.mode === "eliminar") {
    const subject = detail.parametro ? { label: "Parámetro" as const, name: detail.parametro.nombre }
      : detail.motivo ? { label: "Motivo" as const, name: detail.motivo.nombre } : null;
    return { mode: panel.mode, event: { ...context, tipo: detail.tipo, subject } };
  }
  if (!catalogs) return null;
  return {
    mode: "editar", catalogs: editorCatalogs(catalogs),
    event: {
      ...context, tipo: detail.tipo, ocurrencias: detail.ocurrencias, personal: detail.personal, observacion: detail.observacion,
      valor: detail.valor, estanques: detail.estanques,
      references: {
        pisciculturaId: detail.piscicultura, parametroId: detail.parametro, categoriaId: detail.categoria,
        condicionId: detail.condicion, areaId: detail.area, motivoId: detail.motivo, submotivoId: detail.submotivo,
      },
    },
  };
}

export default async function Page({ searchParams }: { searchParams: Promise<EventoSearchParams> }) {
  await requireAuthorizedUser();
  const search = parseEventoSearch(await searchParams);
  const { values, data, panel, panelError } = search;
  const page = data?.page ?? 1;
  const location = data ? values : { vista: values.vista };
  const listHref = eventosHref(location, { page });
  let view: Awaited<ReturnType<typeof readPage>> | null = null;
  try {
    view = await readPage(search);
  } catch {
    // No mostrar valores de conexión ni detalles internos de Prisma en esta ruta.
  }
  // Una sola lectura de reloj para la página; el modal sin datos no muestra duración.
  const asOf = view?.asOf ?? 0;
  // Después de confirmar una eliminación no usar el total de una lectura que aún contiene el evento.
  // El listado y la ausencia del detalle corresponden a la misma transacción RepeatableRead.
  const deleteReturnHref = panel?.mode === "eliminar" && view?.list && !view.detail
    ? eventosHref(location, { page: Math.min(page, lastEventoPage(view.list.total, view.list.pageSize)) })
    : undefined;

  return <>
    <PageHeader title={modules.eventos.title} description={modules.eventos.description} />
    <EventoDeletionFeedback className="space-y-5" listHref={data && !panel && !panelError ? listHref : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav className="flex flex-wrap gap-2" aria-label="Vista de eventos">
          {EVENTO_VISTAS.map((vista) => <Link key={vista}
            aria-current={vista === values.vista ? "true" : undefined}
            className={vista === values.vista ? buttonPrimary : buttonSecondary}
            href={eventosHref({ ...location, vista }, { page, panel: data && panel?.mode === "detalle" ? panel : undefined })}>
            {vista === "tarjetas" ? "Tarjetas" : "Tabla"}
          </Link>)}
        </nav>
        <Link href={eventosHref(location, {
          page, panel: { mode: "nuevo" },
        })} prefetch={false} className={buttonPrimary}>Nuevo evento</Link>
      </div>
      <EventoFilters search={search} pisciculturas={view?.pisciculturas ?? []} />
      {panelError && <p role="alert" className={alertClass}>{panelError} <Link href={listHref} className="underline">Quitar acción</Link>.</p>}
      {!view && <p role="alert" className={alertClass}>
        No se pudieron cargar los eventos. <a href={eventosHref(location, { page, panel: data ? panel : undefined })} className="underline">Reintentar</a>.
      </p>}
      {view && data && panel?.mode === "detalle" && (view.detail
        ? <EventoDetail event={view.detail} values={values} page={page} asOf={asOf} />
        : <p id="evento-detalle" role="alert" className={alertClass}>El evento solicitado no existe. <Link href={listHref} className="underline">Volver al listado</Link>.</p>)}
      {view?.list && <EventoList result={view.list} values={values} panel={panel} asOf={asOf} />}
      {data && panel && panel.mode !== "detalle" && <EventoMutationPanel
        key={panel.mode === "nuevo" ? panel.mode : `${panel.mode}:${panel.id}`}
        mode={panel.mode}
        latest={editorSource(panel, view?.detail ?? null, view?.catalogs ?? null)}
        readFailed={!view}
        asOf={asOf}
        values={values}
        page={page}
        listHref={listHref}
        deleteReturnHref={deleteReturnHref}
        detailHref={panel.mode !== "nuevo" ? eventosHref(values, { page, panel: { mode: "detalle", id: panel.id } }) : undefined}
      />}
    </EventoDeletionFeedback>
  </>;
}
