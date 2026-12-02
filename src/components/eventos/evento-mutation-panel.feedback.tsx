"use client";

import { createContext, useEffect, useRef, useState, type ReactNode } from "react";

type MutationNotice = { href: string; message: string; focusId: "evento-detalle" | "eventos-listado" };
export const EventoMutationNoticeContext = createContext<((notice: MutationNotice) => void) | null>(null);

// El aviso sobrevive al desmontaje del modal, pero no a una navegación posterior.
export function EventoMutationFeedback({ routeHref, children, className }: {
  routeHref: string; children: ReactNode; className: string;
}) {
  const [notice, announce] = useState<MutationNotice | null>(null);
  const [previousHref, setPreviousHref] = useState(routeHref);
  const focusedNotice = useRef<MutationNotice | null>(null);

  if (routeHref !== previousHref) {
    setPreviousHref(routeHref);
    if (notice && notice.href !== routeHref) announce(null);
  }

  const visible = notice?.href === routeHref ? notice : null;
  useEffect(() => {
    if (!visible) return;
    if (focusedNotice.current !== visible) {
      focusedNotice.current = visible;
      const destination = document.getElementById(visible.focusId);
      const target = destination?.hasAttribute("tabindex") ? destination : document.getElementById("eventos-listado");
      (target ?? document.getElementById("eventos-contenido"))?.focus({ preventScroll: true });
    }
    const timeout = window.setTimeout(() => {
      announce((current) => current === visible ? null : current);
    }, 1_500);
    return () => window.clearTimeout(timeout);
  }, [visible]);

  return <EventoMutationNoticeContext.Provider value={announce}>
    <p role="status" aria-live="polite" aria-atomic="true"
      className={visible ? "pointer-events-none fixed inset-x-4 bottom-4 z-50 mx-auto w-fit max-w-[calc(100%_-_2rem)] rounded-md border border-accent/30 bg-accent-soft px-4 py-3 text-sm font-semibold text-accent shadow-lg wrap-anywhere" : "sr-only"}>
      {visible?.message}
    </p>
    <div id="eventos-contenido" tabIndex={-1} className={className}>{children}</div>
  </EventoMutationNoticeContext.Provider>;
}
