"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useContext, useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import {
  closeEventoAction, createEventoAction, deleteEventoAction, reopenEventoAction, updateEventoAction, type EventoActionState,
} from "@/app/(app)/eventos/actions";
import { eventoDateLabel, eventoDuration } from "@/lib/eventos/datetime";
import { collectEstanqueChips } from "@/lib/eventos/estanque-chips";
import { eventosHref, type EventoFilterValues, type EventoOperation } from "@/lib/eventos/search";
import { parseEventoId } from "@/lib/eventos/validation";
import { EventoStatus, EventoTipoBadge } from "./evento-display";
import type { EventoEditorSource } from "./evento-editor-types";
import { EventoCloseFields, EventoFormFields } from "./evento-form";
import { EventoDeletionNoticeContext } from "./evento-mutation-panel.feedback";
import { alertClass, buttonDestructive, buttonPrimary, buttonSecondary, eventLabelClass } from "./evento-styles";

type PanelActionState = EventoActionState & { outcomeUncertain?: true };
const initial: PanelActionState = { ok: null, message: "", errors: {} };
const labels = {
  nuevo: { title: "Nuevo evento", submit: "Crear evento" },
  editar: { title: "Editar evento", submit: "Guardar cambios" },
  cerrar: { title: "Cerrar evento", submit: "Confirmar cierre" },
  reabrir: { title: "Reabrir evento", submit: "Confirmar reapertura" },
  eliminar: { title: "Eliminar evento", submit: "Eliminar evento" },
} satisfies Record<EventoOperation, { title: string; submit: string }>;

function openable(source: EventoEditorSource | null) {
  if (!source) return false;
  if (source.mode === "nuevo") return source.catalogs.pisciculturaId.length > 0;
  if (source.mode === "cerrar") return !source.event.fin;
  if (source.mode === "reabrir") return !!source.event.fin;
  return true;
}

async function save(source: EventoEditorSource, state: EventoActionState, form: FormData) {
  switch (source.mode) {
    case "nuevo": return createEventoAction(state, form);
    case "editar": return updateEventoAction(source.event.id, state, form);
    case "cerrar": return closeEventoAction(source.event.id, state, form);
    case "reabrir": return reopenEventoAction(source.event.id, state, form);
    case "eliminar": return deleteEventoAction(source.event.id, state, form);
  }
}

export function EventoMutationPanel({ mode, latest, readFailed, listHref, detailHref, deleteReturnHref, values, page, asOf }: {
  mode: EventoOperation; latest: EventoEditorSource | null; readFailed: boolean; listHref: string; detailHref?: string;
  deleteReturnHref?: string; values: EventoFilterValues; page: number; asOf: number;
}) {
  // La sesión se identifica por operación e ID en la página, nunca por la revisión.
  // Un nuevo payload RSC no rehidrata el borrador ni modifica su precondición.
  const [opened, setOpened] = useState(() => openable(latest) ? latest : null);
  const [dirty, setDirty] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const inFlight = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const readError = useRef<HTMLParagraphElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const router = useRouter();
  const deleting = mode === "eliminar";
  const announceDeletion = useContext(EventoDeletionNoticeContext);
  const navigatedAfterDeletion = useRef(false);

  const [state, action, pending] = useActionState<PanelActionState, FormData>(async (previous, form) => {
    try {
      if (opened?.mode === "nuevo" || opened?.mode === "editar") collectEstanqueChips(form);
      return opened ? await save(opened, previous, form) : initial;
    } catch {
      if (deleting) return {
        ok: false, message: "No se pudo confirmar si el evento se eliminó. Consulta el listado antes de iniciar otra confirmación.",
        errors: {}, outcomeUncertain: true,
      };
      return {
        ok: false, message: "No se pudo confirmar el resultado. Consulta el listado antes de volver a enviar.",
        errors: {},
      };
    } finally {
      inFlight.current = false;
    }
  }, initial);

  const original = opened && opened.mode !== "nuevo" ? opened.event : null;
  const current = latest && latest.mode !== "nuevo" ? latest.event : null;
  const versionChanged = !!original && !!current && original.expectedUpdatedAt !== current.expectedUpdatedAt;
  const missing = !!original && !current && !readFailed;
  const deletionSucceeded = deleting && state.ok === true;
  const deletionMissing = deleting && !deletionSucceeded && (missing || state.code === "NOT_FOUND");
  const conflict = !deletionMissing && (state.code === "CONFLICT" || versionChanged);
  const canSubmit = !conflict && !missing && state.code !== "NOT_FOUND" && !state.errors.expectedUpdatedAt
    && (!deleting || (!readFailed && !refreshing && state.ok === null));
  const deletionDestination = deletionSucceeded ? deleteReturnHref ?? (readFailed ? listHref : undefined) : undefined;
  const deleteFailureMessage = state.outcomeUncertain ? state.message
    : deletionMissing ? "El evento ya no está disponible. No se confirmó una eliminación con esta solicitud."
    : state.code === "UNAVAILABLE" ? "No se pudo eliminar el evento. Vuelve al listado para verificar su estado."
    : state.message;
  const mustConfirmLeave = dirty && state.ok !== true;
  const createdId = mode === "nuevo" && state.ok ? parseEventoId(state.id) : null;
  const savedDetailHref = createdId ? eventosHref(values, { page, panel: { mode: "detalle", id: createdId } }) : detailHref;
  const headerEvent = state.ok === true || !original ? current ?? original : original;
  const headerFinalizado = state.ok === true && (mode === "cerrar" || mode === "reabrir")
    ? mode === "cerrar" : !!headerEvent?.fin;

  useEffect(() => {
    const element = dialog.current;
    if (!element || element.open) return;
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element.showModal();
    heading.current?.focus();
  }, []);

  useEffect(() => {
    if ((state.ok !== null || conflict || missing || (deleting && readFailed)) && !pending) {
      (feedback.current ?? readError.current)?.focus();
    }
  }, [state, pending, conflict, missing, deleting, readFailed]);

  useEffect(() => {
    if (!deletionDestination || pending || navigatedAfterDeletion.current) return;
    navigatedAfterDeletion.current = true;
    announceDeletion?.({ href: deletionDestination, message: state.message });
    dialog.current?.close();
    router.replace(deletionDestination, { scroll: false });
  }, [announceDeletion, deletionDestination, pending, router, state.message]);

  useEffect(() => {
    if (!mustConfirmLeave) return;
    const confirmBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", confirmBeforeUnload);
    return () => window.removeEventListener("beforeunload", confirmBeforeUnload);
  }, [mustConfirmLeave]);

  function leave(href: string) {
    if (pending || inFlight.current || deletionSucceeded) return;
    if (mustConfirmLeave && !window.confirm("¿Salir del formulario y descartar tus cambios sin guardar?")) return;
    dialog.current?.close();
    if (returnFocus.current?.isConnected && returnFocus.current !== document.body) returnFocus.current.focus();
    else document.getElementById("eventos-listado")?.focus();
    router.replace(href, { scroll: href !== listHref });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    if (pending || inFlight.current || !canSubmit) event.preventDefault();
    else inFlight.current = true;
  }

  function refresh() {
    setReviewing(true);
    startRefresh(() => router.refresh());
  }

  const noFormMessage = readFailed ? "No se pudieron cargar los datos del formulario."
    : !latest ? "El evento solicitado no existe."
    : latest.mode === "nuevo" ? "No hay pisciculturas activas para registrar un evento."
    : latest.mode === "cerrar" ? "El evento ya está finalizado."
    : "El evento ya está abierto.";

  return <dialog ref={dialog} aria-labelledby="evento-dialog-title"
    onCancel={(event) => { event.preventDefault(); leave(listHref); }}
    className={`fixed inset-0 m-auto max-h-[calc(100dvh_-_1rem)] w-[calc(100%_-_1rem)] overflow-hidden rounded-xl border border-border bg-surface p-0 text-foreground shadow-xl backdrop:bg-foreground/45 sm:max-h-[calc(100dvh_-_3rem)]
      ${mode === "nuevo" || mode === "editar" ? "max-w-5xl" : "max-w-lg"}`}>
    <div className="flex min-h-0 max-h-[calc(100dvh_-_1rem_-_2px)] flex-col sm:max-h-[calc(100dvh_-_3rem_-_2px)]">
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 ref={heading} id="evento-dialog-title" tabIndex={-1} className="text-xl font-semibold">{labels[mode].title}</h2>
            {headerEvent ? <EventoStatus finalizado={headerFinalizado} /> : mode === "nuevo" &&
              <span className="rounded-full border border-border bg-background px-2 py-0.5 text-xs">{state.ok ? "Guardado" : "Nuevo registro"}</span>}
          </div>
          {headerEvent && <p className="mt-1 text-sm text-muted wrap-anywhere">
            {headerEvent.piscicultura} · Inicio: <time dateTime={headerEvent.inicio.iso}>{eventoDateLabel(headerEvent.inicio)}</time>
          </p>}
        </div>
        <button type="button" onClick={() => leave(listHref)} disabled={pending || deletionSucceeded} className={`${buttonSecondary} shrink-0`}
          aria-label="Cerrar formulario">Cerrar</button>
      </header>

      {state.ok === true || !opened ? <>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:px-6"
          role="region" aria-label="Resultado de la acción" tabIndex={0}>
          {state.ok === true
            ? <div ref={feedback} tabIndex={-1} role="status" className="rounded-md bg-accent-soft p-3 text-sm font-medium text-accent">
              {deletionSucceeded ? "Actualizando el listado…" : state.message}
            </div>
            : openable(latest) ? <p className="text-sm text-muted">La versión actual ya está disponible.</p>
            : <p ref={deleting ? readError : undefined} tabIndex={deleting ? -1 : undefined} role="alert" className={alertClass}>{noFormMessage}</p>}
        </div>
        {!deletionSucceeded && <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-6">
          <button type="button" className={buttonSecondary} onClick={() => leave(listHref)}>Volver al listado</button>
          {state.ok === true && savedDetailHref && <button type="button" onClick={() => leave(savedDetailHref)} className={buttonPrimary}>Ver detalle del evento</button>}
          {state.ok !== true && openable(latest) &&
            <button type="button" className={buttonPrimary} onClick={() => { heading.current?.focus(); setOpened(latest); }}>
              {deleting ? "Revisar eliminación" : "Abrir formulario"}
            </button>}
          {state.ok !== true && readFailed &&
            <button type="button" onClick={refresh} disabled={refreshing} className={buttonSecondary}>{refreshing ? "Cargando…" : "Reintentar lectura"}</button>}
          {state.ok !== true && !deleting && detailHref &&
            <button type="button" onClick={() => leave(detailHref)} className={buttonSecondary}>Ver detalle del evento</button>}
        </footer>}
      </> : <form action={action} onSubmit={submit} onChange={() => setDirty(true)} aria-busy={pending} autoComplete="off"
        className="flex min-h-0 flex-1 flex-col">
        {original && <input type="hidden" name="expectedUpdatedAt" value={original.expectedUpdatedAt} />}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4
          focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:px-6"
          role="region" aria-label="Contenido del formulario" tabIndex={0}>
          {(state.ok === false || conflict || missing || readFailed) && <div ref={feedback} tabIndex={-1}
            role={pending ? undefined : "alert"} className={`space-y-2 ${alertClass}`}>
            {state.ok === false && <p>{deleting ? deleteFailureMessage : state.message}</p>}
            {(state.errors.form || state.errors.id || state.errors.expectedUpdatedAt) &&
              <p>{state.errors.form ?? state.errors.id ?? state.errors.expectedUpdatedAt}</p>}
            {conflict && <p>{deleting
              ? "El evento cambió. Consulta la versión actual y abre una nueva confirmación antes de eliminarlo."
              : "Tu borrador se conserva, pero está basado en otra versión. Consulta la versión actual y abre un formulario nuevo antes de volver a guardar."}</p>}
            {missing && (!deleting || state.ok !== false) && <p>{deleting ? deleteFailureMessage
              : "El evento ya no está disponible. Tu borrador permanece visible."}</p>}
            {missing && state.outcomeUncertain && <p>En la lectura actual el evento ya no está disponible.</p>}
            {readFailed && <p>{deleting
              ? "No se pudo actualizar la lectura. La eliminación está deshabilitada hasta poder revisar los datos."
              : "No se pudo actualizar la lectura. El formulario conserva los datos con los que se abrió."}</p>}
          </div>}
          {(conflict || reviewing || readFailed || state.outcomeUncertain) && !deletionMissing && <div className="flex flex-wrap items-center gap-2" aria-live="polite">
            <button type="button" onClick={refresh} disabled={refreshing || pending} className={buttonSecondary}>
              {refreshing ? "Consultando…" : state.outcomeUncertain ? "Consultar sin reenviar" : "Consultar versión actual"}
            </button>
            {reviewing && !refreshing && !readFailed && current && <p className="text-sm text-muted">
              Revisión consultada: <time dateTime={current.expectedUpdatedAt}>{current.expectedUpdatedAt}</time> · {current.fin ? "Finalizado" : "Abierto"}.
            </p>}
            {detailHref && (!deleting || (reviewing && !refreshing && !readFailed && current && !state.outcomeUncertain)) && <Link href={detailHref} target="_blank" rel="noopener" prefetch={false}
              className="text-sm font-medium text-accent underline">Ver detalle actual en otra pestaña</Link>}
          </div>}
          <fieldset disabled={pending} className="min-w-0">
            {(opened.mode === "nuevo" || opened.mode === "editar") &&
              <EventoFormFields opened={opened} latest={latest} errors={state.errors} asOf={asOf} onDirty={() => setDirty(true)} />}
            {opened.mode === "cerrar" &&
              <EventoCloseFields inicio={opened.event.inicio} errors={state.errors} asOf={asOf} onDirty={() => setDirty(true)} />}
            {opened.mode === "reabrir" && <div className="space-y-2 text-sm">
              {opened.event.fin && <>
                <p>Fin registrado: <time dateTime={opened.event.fin.iso}>{eventoDateLabel(opened.event.fin)}</time>.</p>
                <p>Duración registrada: {eventoDuration(Date.parse(opened.event.inicio.iso), Date.parse(opened.event.fin.iso), asOf) ?? "—"}.</p>
              </>}
              <p>¿Confirmas reabrir el evento? Se quitará su fecha de fin, volverá a quedar abierto y el cambio quedará registrado en Auditoría.</p>
            </div>}
            {opened.mode === "eliminar" && <div className="space-y-4 text-sm">
              <dl className="grid gap-3 sm:grid-cols-2">
                <div>
                  <dt className={eventLabelClass}>Tipo</dt>
                  <dd className="mt-1"><EventoTipoBadge tipo={opened.event.tipo} /></dd>
                </div>
                <div className="min-w-0">
                  <dt className={eventLabelClass}>{opened.event.subject?.label ?? "Parámetro o motivo"}</dt>
                  <dd className="mt-1 font-semibold text-foreground wrap-anywhere">{opened.event.subject?.name ?? "—"}</dd>
                </div>
              </dl>
              <p className={alertClass}>La eliminación es permanente y no se puede deshacer. El cambio quedará registrado en Auditoría.</p>
            </div>}
          </fieldset>
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-6">
          <span role="status" className="mr-auto text-sm text-muted">{pending && "Procesando solicitud…"}</span>
          <button type="button" className={buttonSecondary} disabled={pending} onClick={() => leave(listHref)}>Cancelar</button>
          <button type="submit" className={deleting ? buttonDestructive : buttonPrimary} disabled={pending || !canSubmit}>
            {pending && !deleting ? "Procesando…" : labels[mode].submit}
          </button>
        </footer>
      </form>}
    </div>
  </dialog>;
}
