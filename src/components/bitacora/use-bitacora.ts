"use client";

import { useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { guardarBitacoraCentroAction } from "@/app/(app)/bitacora/actions";
import { type BitacoraCampo } from "@/lib/bitacora/constants";
import { esFechaCivil } from "@/lib/bitacora/dates";
import type { BitacoraDia } from "@/lib/bitacora/queries";
import {
  crearEstadoBitacora, editarBitacora, hayPendientesCentro, incorporarLecturaBitacora,
  prepararEnvioBitacora, promoverBitacora, resolverEnvioBitacora, type CentroEnCola, type EstadoBitacora,
} from "./cola-bitacora";

export type LecturaBitacora = { id: string; dia: BitacoraDia | null; explicita: string | null; fechaInvalida: boolean };
export const bitacoraHref = (fecha: string) => `/bitacora?fecha=${fecha}`;
type Refrescar = () => Promise<BitacoraDia | null>;
type Vista = { data: EstadoBitacora; recargando: boolean; descartando?: string; aviso?: string };

export function crearControlBitacora(dia: BitacoraDia) {
  let estado: Vista = { data: crearEstadoBitacora(dia), recargando: false };
  let refrescar: Refrescar | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let recarga: Promise<void> | undefined;
  let refrescoPendiente: string | undefined;
  const procesos = new Map<string, Promise<void>>();
  const suscriptores = new Set<() => void>();
  const enEdicion = new Map<string, BitacoraCampo>();

  function publicar(parcial: Partial<Vista>) {
    estado = { ...estado, ...parcial };
    suscriptores.forEach((suscriptor) => suscriptor());
  }

  function actualizar(id: string, fn: (centro: CentroEnCola) => CentroEnCola) {
    const centros = estado.data.centros.map((centro) => centro.confirmado.pisciculturaId === id ? fn(centro) : centro);
    if (centros.some((centro, i) => centro !== estado.data.centros[i])) publicar({ data: { ...estado.data, centros } });
  }

  function planificar() {
    clearTimeout(timer);
    if (!refrescar || recarga) return;
    if (refrescoPendiente) {
      if (!procesos.size) void recargar();
      return;
    }
    const vence = Math.min(Infinity, ...estado.data.centros.flatMap((centro) =>
      centro.fallo || !centro.confirmado.activa || procesos.has(centro.confirmado.pisciculturaId)
        ? [] : Object.values(centro.borradores).map(({ vence }) => vence)));
    if (Number.isFinite(vence)) timer = setTimeout(() => {
      for (const centro of estado.data.centros) void enviar(centro.confirmado.pisciculturaId);
      planificar();
    }, Math.max(0, vence - Date.now()));
  }

  function enviar(id: string): Promise<void> | undefined {
    if (procesos.has(id)) return procesos.get(id);
    if (!refrescar || recarga || refrescoPendiente) return;
    const centro = estado.data.centros.find(({ confirmado }) => confirmado.pisciculturaId === id);
    const envio = centro && prepararEnvioBitacora(centro, dia.fecha, Date.now());
    if (!envio) return;
    const proceso = Promise.resolve().then(async () => {
      try {
        const resultado = await new Promise<Awaited<ReturnType<typeof guardarBitacoraCentroAction>>>((resolve, reject) => {
          startTransition(() => void guardarBitacoraCentroAction(envio.entrada).then(resolve, reject));
        });
        // Un éxito con advertencia consume el envío ANTES de iniciar la nueva lectura.
        actualizar(id, (actual) => resolverEnvioBitacora(actual, envio, resultado));
        if (resultado.ok && resultado.advertencia) refrescoPendiente = resultado.advertencia.message;
      } catch {
        actualizar(id, (actual) => resolverEnvioBitacora(actual, envio, null));
      } finally {
        procesos.delete(id);
        planificar();
      }
    });
    procesos.set(id, proceso);
    actualizar(id, (actual) => ({ ...actual, vuelo: envio }));
    return proceso;
  }

  function recargar(descartar?: string, confirmar?: () => boolean) {
    if (recarga) return recarga;
    if (!refrescar) return Promise.resolve();
    const consultar = refrescar;
    recarga = Promise.resolve().then(async () => {
      let avisoGuardado: string | undefined;
      try {
        if (confirmar && !confirmar()) return;
        await Promise.all(procesos.values());
        if (refrescar !== consultar) return;
        avisoGuardado = refrescoPendiente;
        refrescoPendiente = undefined;
        const nueva = await consultar();
        const data = nueva && incorporarLecturaBitacora(estado.data, nueva, descartar, new Set(enEdicion.keys()));
        if (!data) throw new Error("Lectura no vigente");
        publicar({ data, aviso: undefined });
      } catch {
        publicar({ aviso: avisoGuardado ??
          "No se pudo recargar el día. Los borradores se conservaron; vuelve a intentarlo." });
      } finally {
        recarga = undefined;
        publicar({ recargando: false, descartando: undefined });
        planificar();
      }
    });
    clearTimeout(timer);
    // Bloquear el destino antes de abrir la confirmación, también si está en Error.
    publicar({ recargando: true, descartando: descartar });
    return recarga;
  }

  function pendientes() {
    return estado.data.centros.some(hayPendientesCentro);
  }

  async function vaciar() {
    while (refrescar) {
      if (recarga) await recarga;
      if (refrescoPendiente) await recargar();
      const centros = estado.data.centros.map((centro) => hayPendientesCentro(centro) && !centro.fallo
        ? promoverBitacora(centro) : centro);
      publicar({ data: { ...estado.data, centros } });
      const trabajos = centros.flatMap(({ confirmado }) => enviar(confirmado.pisciculturaId) ?? []);
      if (!trabajos.length) return !pendientes();
      await Promise.all(trabajos);
    }
    return false;
  }

  return {
    fecha: dia.fecha,
    snapshot: () => estado,
    subscribe(suscriptor: () => void) {
      suscriptores.add(suscriptor);
      return () => { suscriptores.delete(suscriptor); };
    },
    conectar(consultar: Refrescar) {
      refrescar = consultar;
      planificar();
      return () => {
        refrescar = undefined;
        clearTimeout(timer);
        enEdicion.clear();
      };
    },
    enfocar(id: string, campo: BitacoraCampo) {
      if (estado.descartando !== id) enEdicion.set(id, campo);
    },
    editar(id: string, campo: BitacoraCampo, valor: string) {
      if (estado.descartando === id) return false;
      actualizar(id, (centro) => editarBitacora(centro, campo, valor, Date.now()));
      planificar();
      return true;
    },
    blur(id: string, campo: BitacoraCampo) {
      if (enEdicion.get(id) === campo) enEdicion.delete(id);
      actualizar(id, (centro) => centro.borradores[campo] ? promoverBitacora(centro, campo) : centro);
      planificar();
    },
    reintentar(id: string) {
      if (recarga) return;
      actualizar(id, (centro) => centro.fallo?.tipo === "error"
        ? promoverBitacora({ ...centro, fallo: undefined }) : centro);
      planificar();
    },
    pendientes, vaciar, recargar,
  };
}

export type ControlBitacora = ReturnType<typeof crearControlBitacora>;
export type SesionesBitacora = {
  lecturaId: string;
  activa: ControlBitacora | null;
  pendientes: readonly ControlBitacora[];
};

/** Selecciona por fecha, no por revisión. Un fallo de otro día también cambia la sesión activa. */
export function seleccionarSesionBitacora(previa: SesionesBitacora, lectura: LecturaBitacora): SesionesBitacora {
  if (previa.lecturaId === lectura.id) return previa;
  const fecha = lectura.dia?.fecha ?? lectura.explicita;
  if (fecha && fecha === previa.activa?.fecha) return { ...previa, lecturaId: lectura.id };
  const pendientes = [...previa.pendientes, ...(previa.activa ? [previa.activa] : [])].filter((cola) => cola.pendientes());
  const guardada = pendientes.find((cola) => cola.fecha === fecha);
  return {
    lecturaId: lectura.id,
    activa: guardada ?? (lectura.dia ? crearControlBitacora(lectura.dia) : null),
    pendientes: pendientes.filter((cola) => cola !== guardada),
  };
}

type Solicitud = { id: string; iniciada: boolean; resolver: (dia: BitacoraDia | null) => void };
type Travesia = Event & {
  navigationType: string;
  canIntercept: boolean;
  destination: { sameDocument: boolean; url: string };
  intercept(options: { precommitHandler: () => Promise<void> }): void;
};

function fijarDia(fecha: string) {
  // Así una visita sin fecha no cambia de destino al refrescar cerca de medianoche.
  const url = new URL(window.location.href);
  if (url.pathname !== "/bitacora") return false;
  const fechas = url.searchParams.getAll("fecha");
  if (fechas.length === 1 && esFechaCivil(fechas[0])) return fechas[0] === fecha;
  url.searchParams.set("fecha", fecha);
  window.history.replaceState(null, "", url);
  return true;
}

export function useBitacora(cola: ControlBitacora, lectura: LecturaBitacora) {
  const router = useRouter();
  const estado = useSyncExternalStore(cola.subscribe, cola.snapshot, cola.snapshot);
  const recibida = useRef(lectura);
  const vistas = useRef(new Set<string>());
  const solicitud = useRef<Solicitud | null>(null);
  const bloqueo = useRef(false);
  const [faseSalida, setFaseSalida] = useState<"flush" | "router" | null>(null);
  const [refrescando, transicionRefresco] = useTransition();
  const [navegando, transicionNavegar] = useTransition();
  const [avisoNavegar, setAvisoNavegar] = useState("");

  const refrescoReal = useCallback(() => new Promise<BitacoraDia | null>((resolve) => {
    if (!fijarDia(cola.fecha)) return resolve(null);
    const resolver = (dia: BitacoraDia | null) => {
      clearTimeout(timer);
      solicitud.current = null;
      resolve(dia);
    };
    const timer = setTimeout(() => resolver(null), 15_000);
    solicitud.current = { id: recibida.current.id, iniciada: false, resolver };
    transicionRefresco(() => router.refresh());
  }), [cola.fecha, router, transicionRefresco]);

  useLayoutEffect(() => {
    const desconectar = cola.conectar(() => refrescoReal());
    return () => {
      desconectar();
      solicitud.current?.resolver(null);
    };
  }, [cola, refrescoReal]);

  useLayoutEffect(() => {
    recibida.current = lectura;
    const vigente = solicitud.current;
    // Una lectura que llega con la acción no confirma ni sustituye su resultado.
    // Solo este refresh, sin escrituras en vuelo, puede incorporar revisiones del servidor.
    if (vigente && refrescando) {
      vigente.iniciada = true;
      return;
    }
    const conocida = vistas.current.has(lectura.id);
    if (!conocida) {
      vistas.current.add(lectura.id);
      if (vistas.current.size > 64) {
        const antigua = vistas.current.values().next().value;
        if (antigua) vistas.current.delete(antigua);
      }
    }
    if (!vigente) return;
    if (vigente.id !== lectura.id) {
      vigente.resolver(!conocida && lectura.explicita === cola.fecha ? lectura.dia : null);
    } else if (vigente.iniciada) vigente.resolver(null);
  }, [lectura, refrescando, cola.fecha]);

  async function prepararSalida(salir: () => void, esperaRouter: boolean) {
    if (bloqueo.current) return false;
    bloqueo.current = true;
    setFaseSalida("flush");
    setAvisoNavegar("");
    let continuando = false;
    try {
      if (!await cola.vaciar()) {
        setAvisoNavegar("No se cambió de día: resuelve los guardados pendientes para continuar.");
        return false;
      }
      salir();
      continuando = esperaRouter;
      if (continuando) setFaseSalida("router");
      return true;
    } finally {
      if (!continuando) {
        bloqueo.current = false;
        setFaseSalida(null);
      }
    }
  }

  useEffect(() => {
    if (navegando || faseSalida !== "router") return;
    // La transición de navegación ya terminó (incluidos los cambios al mismo día).
    const timer = setTimeout(() => {
      bloqueo.current = false;
      setFaseSalida(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [navegando, faseSalida]);

  function ir(href: string) {
    void prepararSalida(() => transicionNavegar(() => router.push(href)), true);
  }

  const seguirEnlace = useEffectEvent((event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const enlace = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(enlace instanceof HTMLAnchorElement) || enlace.hasAttribute("download") ||
        (enlace.target && enlace.target !== "_self")) return;
    const url = new URL(enlace.href);
    if (url.origin !== location.origin || (!cola.pendientes() && !bloqueo.current)) return;
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
    event.preventDefault();
    ir(`${url.pathname}${url.search}${url.hash}`);
  });

  const alVolver = useEffectEvent((event: Event) => {
    const viaje = event as Travesia;
    if (viaje.navigationType !== "traverse" || !viaje.canIntercept || !viaje.cancelable || !viaje.destination.sameDocument ||
        (!cola.pendientes() && !bloqueo.current)) return;
    viaje.intercept({ async precommitHandler() {
      if (!await prepararSalida(() => {}, false)) throw new DOMException("Hay cambios pendientes.", "AbortError");
    } });
  });

  useEffect(() => {
    const click = (event: MouseEvent) => seguirEnlace(event);
    const historial = (event: Event) => alVolver(event);
    // popstate no cancela. Se intenta el flush y el editor dueño retiene lo que quede.
    const alCambiarHistorial = () => { if (cola.pendientes() && !bloqueo.current) void cola.vaciar(); };
    const navigation = "NavigationPrecommitController" in window
      ? (window as Window & { navigation?: EventTarget }).navigation : undefined;
    document.addEventListener("click", click, true);
    navigation?.addEventListener("navigate", historial);
    window.addEventListener("popstate", alCambiarHistorial);
    return () => {
      document.removeEventListener("click", click, true);
      navigation?.removeEventListener("navigate", historial);
      window.removeEventListener("popstate", alCambiarHistorial);
    };
  }, [cola]);

  return {
    cola, estado, ocupado: faseSalida !== null || navegando, avisoNavegar, ir,
    editar(id: string, campo: BitacoraCampo, valor: string) {
      if (bloqueo.current || cola.snapshot().descartando === id || !fijarDia(cola.fecha)) return false;
      return cola.editar(id, campo, valor);
    },
  };
}
