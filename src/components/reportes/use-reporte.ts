"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { guardarReporteCabeceraAction, guardarReportePisciculturaAction } from "@/app/(app)/reportes/actions";
import { crearColaReporte } from "@/lib/reportes/autosave-ui";
import type { ReporteLectura } from "@/lib/reportes/presentation";

type Recarga = {
  anterior: string;
  pendiente: boolean;
  terminar: (lectura: ReporteLectura | null) => void;
};

type TravesiaHistorial = Event & {
  navigationType: string;
  canIntercept: boolean;
  destination: { sameDocument: boolean; url: string };
  intercept(options: { precommitHandler: () => Promise<void> }): void;
};

export function useReporte(fecha: string, lectura: ReporteLectura) {
  const router = useRouter();
  const actual = useRef(lectura.id);
  const solicitud = useRef<Recarga | null>(null);
  const [refrescando, transicionRefresco] = useTransition();
  const [navegando, transicionNavegar] = useTransition();
  const [cola] = useState(() => crearColaReporte(fecha, lectura, (entrada) => new Promise((resolve, reject) => {
    startTransition(() => {
      const accion = "pisciculturaId" in entrada ? guardarReportePisciculturaAction : guardarReporteCabeceraAction;
      void accion(entrada).then(resolve, reject);
    });
  })));
  const estado = useSyncExternalStore(cola.subscribe, cola.snapshot, cola.snapshot);
  const bloqueo = useRef(false);
  const [ocupado, setOcupado] = useState(false);

  useLayoutEffect(() => cola.conectarRefresco(() => new Promise((resolve) => {
    const timer = setTimeout(() => solicitud.current?.terminar(null), 20_000);
    solicitud.current = {
      anterior: actual.current,
      pendiente: false,
      terminar(lectura) {
        clearTimeout(timer);
        solicitud.current = null;
        resolve(lectura);
      },
    };
    transicionRefresco(() => router.refresh());
  })), [cola, router, transicionRefresco]);

  useLayoutEffect(() => () => solicitud.current?.terminar(null), []);

  useLayoutEffect(() => {
    actual.current = lectura.id;
    const vigente = solicitud.current;
    if (vigente) {
      if (refrescando) vigente.pendiente = true;
      else if (lectura.id !== vigente.anterior) vigente.terminar(lectura);
      else if (vigente.pendiente) vigente.terminar(null);
      return;
    }
    cola.observar(lectura);
  }, [cola, lectura, refrescando]);

  async function usarConfirmado<T>(accion: (data: NonNullable<typeof estado.data>) => T | Promise<T>) {
    if (bloqueo.current || navegando || !cola.snapshot().data) return;
    bloqueo.current = true;
    setOcupado(true);
    try {
      const confirmado = await cola.vaciar();
      if (!confirmado) return;
      return await accion(confirmado);
    } finally {
      bloqueo.current = false;
      setOcupado(false);
    }
  }

  const seguirEnlace = useEffectEvent((event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const enlace = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(enlace instanceof HTMLAnchorElement) || enlace.hasAttribute("download") ||
        (enlace.target && enlace.target !== "_self")) return;
    const url = new URL(enlace.href);
    if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
    const { borradores, guardando, fallo, refrescando, data } = cola.snapshot();
    // Si no hay una lectura inicial, los enlaces del shell deben seguir disponibles.
    if (!data || (!borradores.size && !guardando && !refrescando && !fallo && !bloqueo.current && !navegando)) return;
    event.preventDefault();
    void usarConfirmado(() => transicionNavegar(() => router.push(`${url.pathname}${url.search}${url.hash}`)));
  });

  const alVolver = useEffectEvent((event: Event) => {
    const viaje = event as TravesiaHistorial;
    if (viaje.navigationType !== "traverse" || !viaje.canIntercept || !viaje.cancelable || !viaje.destination.sameDocument) return;
    const destino = new URL(viaje.destination.url);
    if (destino.pathname === location.pathname && destino.search === location.search) return;
    const { borradores, guardando, refrescando, fallo, data } = cola.snapshot();
    if (!data || (!borradores.size && !guardando && !refrescando && !fallo && !bloqueo.current)) return;
    viaje.intercept({ async precommitHandler() {
      const confirmado = await usarConfirmado(() => true);
      if (!confirmado) throw new DOMException("Quedan cambios sin confirmar.", "AbortError");
    } });
  });

  useEffect(() => {
    // Diferir Atrás/Adelante cuando el navegador admite una barrera antes del commit.
    const navigation = "NavigationPrecommitController" in window
      ? (window as Window & { navigation?: EventTarget }).navigation : undefined;
    const click = (event: MouseEvent) => seguirEnlace(event);
    const historial = (event: Event) => alVolver(event);
    const historialSinBarrera = () => { void cola.vaciar(); };
    document.addEventListener("click", click, true);
    navigation?.addEventListener("navigate", historial);
    window.addEventListener("popstate", historialSinBarrera);
    return () => {
      document.removeEventListener("click", click, true);
      navigation?.removeEventListener("navigate", historial);
      window.removeEventListener("popstate", historialSinBarrera);
    };
  }, [cola]);

  const quedanBorradores = estado.borradores.size > 0;
  useEffect(() => {
    if (!quedanBorradores) return;
    const advertir = (event: BeforeUnloadEvent) => {
      if (!cola.snapshot().borradores.size) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", advertir);
    return () => window.removeEventListener("beforeunload", advertir);
  }, [cola, quedanBorradores]);

  return {
    cola, estado, usarConfirmado, ocupado: ocupado || navegando,
    ir(href: string) {
      void usarConfirmado(() => transicionNavegar(() => router.push(href)));
    },
  };
}
