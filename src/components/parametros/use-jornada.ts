"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { startTransition, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { saveMuestraParametrosAction, upsertJornadaMetaAndConfigAction } from "@/app/(app)/parametros/actions";
import type { Hora, SistemaEstanques } from "@/lib/parametros-rutina/constants";
import { responsableSchema } from "@/lib/parametros-rutina/validation";
import { borradorSistema, configuracionVisible, destinoFila, siguientePlan, type Destino, type Edicion, type Escritura } from "./autosave";
import { crearColaJornadas } from "./cola-jornada";
import { motivosSoloLectura, type JornadaRead } from "./modelo";
import { leerParametrosUrl, parseParametrosSearch, registroHref } from "./ruta";

function guardar(escritura: Escritura) {
  return new Promise<Awaited<ReturnType<typeof saveMuestraParametrosAction>>>((resolve, reject) => {
    startTransition(() => {
      try {
        void ("mediciones" in escritura ? saveMuestraParametrosAction(escritura) : upsertJornadaMetaAndConfigAction(escritura))
          .then(resolve, reject);
      } catch (error) {
        reject(error);
      }
    });
  });
}

export function useJornada(searchServidor: ReturnType<typeof parseParametrosSearch>, lectura: JornadaRead) {
  const params = useSearchParams();
  const searchNavegador = params ? parseParametrosSearch(leerParametrosUrl(params), searchServidor.hoy) : searchServidor;
  const search = searchNavegador.fecha === searchServidor.fecha ? searchNavegador : searchServidor;
  const { fecha, sistema } = search;
  const router = useRouter();
  const [cola] = useState(() => crearColaJornadas(fecha, lectura, guardar));
  const { jornadas, recarga, avisoRecarga } = useSyncExternalStore(cola.subscribe, cola.snapshot, cola.snapshot);
  const jornada = jornadas[fecha];
  const dia = jornada?.dia ?? ("dia" in lectura ? lectura.dia : undefined);
  const configuracion = jornada ? configuracionVisible(jornada) : dia?.configuracion;
  const filas = jornada ? borradorSistema(jornada, sistema) : {};
  const borradorResponsable = jornada?.trabajos.find(({ destino }) => destino === "responsable")?.ediciones
    .find((edicion) => edicion.tipo === "responsable")?.valor;
  const responsableInvalido = borradorResponsable !== undefined && !responsableSchema.safeParse(borradorResponsable).success;

  const [navegando, transicionNavegar] = useTransition();
  const [refrescando, transicionRecarga] = useTransition();
  const [esperandoSalida, setEsperandoSalida] = useState(false);
  const salida = useRef(false);
  const { fallo, advertencia, vuelo } = jornada ?? {};
  const soloLectura = dia ? motivosSoloLectura(dia) : [];
  const noDisponible = soloLectura.length > 0;
  const lecturaFallida = "error" in lectura ? lectura.error : undefined;
  const ocupada = esperandoSalida || navegando || !!recarga;
  const noEditable = ocupada || noDisponible || !dia || fallo?.tipo === "conflicto";
  const noBotones = noEditable || !!fallo;
  const planPendiente = !!(jornada && siguientePlan(jornada, Infinity));
  const estadoGuardado = fallo?.tipo === "conflicto" ? "Conflicto" : fallo ? "Guardado en pausa"
    : vuelo ? "Guardando…" : noDisponible ? "Solo lectura" : planPendiente ? "Pendiente"
      : jornada?.trabajos.length ? "Revisa las entradas" : jornada?.guardado ? "Guardado" : "Guardado automático";

  useEffect(() => cola.activar(), [cola]);

  useLayoutEffect(() => {
    cola.observar(fecha, lectura, refrescando);
  }, [fecha, lectura, refrescando, cola]);

  const advertenciasRefrescadas = useRef(new WeakSet<NonNullable<typeof advertencia>>());
  useEffect(() => {
    if (!advertencia || advertenciasRefrescadas.current.has(advertencia) || vuelo || planPendiente || esperandoSalida || navegando || recarga) return;
    advertenciasRefrescadas.current.add(advertencia);
    router.refresh();
  }, [advertencia, vuelo, planPendiente, esperandoSalida, navegando, recarga, router]);

  function editar(edicion: Edicion, inmediato = false) {
    if (noEditable || salida.current) return;
    cola.editar(fecha, edicion, inmediato);
  }

  function alternarEstanque(grupo: SistemaEstanques, punto: string) {
    if (!noBotones && !salida.current) cola.alternarEstanque(fecha, grupo, punto);
  }

  function recargar() {
    const { jornadas, recarga } = cola.snapshot();
    const actual = jornadas[fecha];
    if (ocupada || recarga || salida.current || actual?.vuelo || (actual && siguientePlan(actual, Infinity))) return;
    const conservarBorradores = !!actual && actual.fallo?.tipo !== "conflicto" && motivosSoloLectura(actual.dia).length > 0;
    if (!conservarBorradores && actual?.trabajos.length && !window.confirm(
      "Si la recarga termina correctamente, se descartarán los borradores de esta fecha. ¿Continuar?",
    )) return;
    cola.iniciarRecarga(fecha, lectura.id, conservarBorradores);
    transicionRecarga(() => router.refresh());
  }

  async function salir(href: string, delRegistro: boolean) {
    if (salida.current || navegando || cola.snapshot().recarga) return;
    salida.current = true;
    setEsperandoSalida(true);
    try {
      if (delRegistro) await cola.vaciarTodo();
      else await cola.vaciar(fecha);
      const sinGuardar = Object.values(cola.snapshot().jornadas).some((item) => item && (delRegistro || item.dia.fecha === fecha)
        && (item.trabajos.length > 0 || !!item.fallo));
      if (sinGuardar && !window.confirm("Quedan cambios sin guardar por validación, solo lectura o un problema de guardado. ¿Quieres continuar?")) return;
      transicionNavegar(() => router.push(href, { scroll: delRegistro }));
    } finally {
      salida.current = false;
      setEsperandoSalida(false);
    }
  }

  const alSeguirEnlace = useEffectEvent((event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(anchor instanceof HTMLAnchorElement) || anchor.download || (anchor.target && anchor.target !== "_self")) return;
    const url = new URL(anchor.href);
    if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return;
    const href = `${url.pathname}${url.search}${url.hash}`;
    if (url.pathname === "/parametros") {
      event.preventDefault();
      const destino = parseParametrosSearch(leerParametrosUrl(url.searchParams), search.hoy);
      if (destino.fecha === fecha && !ocupada && !salida.current) {
        // El sistema no cambia la lectura del día. El historial integrado de Next
        // evita iniciar una navegación RSC que compita con la acción en vuelo.
        window.history.pushState(null, "", href);
        void cola.vaciar(fecha);
      } else if (destino.fecha !== fecha) void salir(href, false);
    } else if (ocupada || salida.current || Object.values(cola.snapshot().jornadas).some((item) => item?.trabajos.length || item?.fallo)) {
      event.preventDefault();
      void salir(href, true);
    }
  });

  const alVolver = useEffectEvent(() => { void cola.vaciar(fecha); });
  useEffect(() => {
    const click = (event: MouseEvent) => alSeguirEnlace(event);
    const volver = () => alVolver();
    document.addEventListener("click", click, true);
    window.addEventListener("popstate", volver);
    return () => {
      document.removeEventListener("click", click, true);
      window.removeEventListener("popstate", volver);
    };
  }, []);

  const quedanBorradores = Object.values(jornadas).some((item) => !!item?.trabajos.length);
  useEffect(() => {
    if (!quedanBorradores) return;
    function advertir(event: BeforeUnloadEvent) {
      if (!Object.values(cola.snapshot().jornadas).some((item) => !!item?.trabajos.length)) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", advertir);
    return () => window.removeEventListener("beforeunload", advertir);
  }, [cola, quedanBorradores]);

  function estadoFila(hora: Hora) {
    const destino = destinoFila(sistema, hora);
    const trabajo = jornada?.trabajos.find((item) => item.destino === destino);
    if (vuelo?.destino === destino) return "Guardando…";
    if (fallo && trabajo) return estadoGuardado;
    if (noDisponible && trabajo) return "Pendiente: solo lectura";
    if (trabajo) return planPendiente || vuelo ? "Pendiente" : "Revisa las entradas";
    return "Sin cambios pendientes";
  }

  return {
    search, dia, configuracion, filas, borradorResponsable, responsableInvalido,
    fallo, estadoGuardado, estadoFila, soloLectura, lecturaFallida, noEditable, noBotones, ocupada, quedanBorradores,
    noRecargar: ocupada || !!vuelo || planPendiente,
    noReintentar: ocupada || noDisponible,
    navegando, esperandoSalida, recargaEnCurso: !!recarga,
    avisoRecarga: avisoRecarga?.fecha === fecha ? avisoRecarga : undefined,
    avisoGuardado: advertencia?.mensaje,
    navegar: (fechaNueva: string) => { if (fechaNueva !== fecha) void salir(registroHref(fechaNueva, sistema), false); },
    recargar, editar, alternarEstanque,
    reintentar: () => { if (!ocupada && !salida.current) cola.reintentar(fecha); },
    vaciar: (destino: Destino) => { void cola.vaciar(fecha, destino); },
  };
}
