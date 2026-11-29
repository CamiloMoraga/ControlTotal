"use client";

import { createContext, useEffect, useRef, useState, type ReactNode } from "react";

type DeletionNotice = { href: string; message: string };
export const EventoDeletionNoticeContext = createContext<((notice: DeletionNotice) => void) | null>(null);

// El aviso sobrevive al desmontaje del modal y se muestra solo en el destino de esta eliminación.
export function EventoDeletionFeedback({ listHref, children, className }: {
  listHref?: string; children: ReactNode; className: string;
}) {
  const [notice, announce] = useState<DeletionNotice | null>(null);
  const [previousHref, setPreviousHref] = useState(listHref);
  const status = useRef<HTMLParagraphElement>(null);

  if (listHref !== previousHref) {
    setPreviousHref(listHref);
    if (notice && notice.href !== listHref) announce(null);
  }

  const message = notice && notice.href === listHref ? notice.message : undefined;
  useEffect(() => {
    if (!message) return;
    const target = document.getElementById("eventos-listado") ?? status.current;
    target?.focus();
  }, [listHref, message]);

  return <EventoDeletionNoticeContext.Provider value={announce}>
    <p ref={status} tabIndex={-1} role="status"
      className={message ? "mb-5 rounded-md bg-accent-soft p-3 text-sm font-medium text-accent" : "sr-only"}>
      {message}
    </p>
    <div className={className}>{children}</div>
  </EventoDeletionNoticeContext.Provider>;
}
