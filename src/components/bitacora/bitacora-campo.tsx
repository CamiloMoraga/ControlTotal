"use client";

import { Fragment, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { MAX_CONTENIDO_BITACORA_LENGTH, MAX_TURNO_BITACORA_LENGTH, type BitacoraCampo } from "@/lib/bitacora/constants";
import { ETIQUETAS_BITACORA, parsearBitacora, type NodoBitacora } from "./format-bitacora";

export const botonBitacora = "rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-semibold hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
export const limiteCampo = (campo: BitacoraCampo) => campo === "contenido" ? MAX_CONTENIDO_BITACORA_LENGTH : MAX_TURNO_BITACORA_LENGTH;

function textoFormateado(nodos: NodoBitacora[]): ReactNode {
  return nodos.map((nodo, i) => typeof nodo === "string" ? <Fragment key={i}>{nodo}</Fragment>
    : nodo.tipo === "negrita" ? <strong key={i}>{textoFormateado(nodo.hijos)}</strong>
      : <span key={i} className="font-medium text-red-600 dark:text-red-400">{textoFormateado(nodo.hijos)}</span>);
}

function VistaTexto({ valor }: { valor: string }) {
  const lineas = parsearBitacora(valor);
  const bloques: ReactNode[] = [];
  for (let i = 0; i < lineas.length;) {
    if (!lineas[i].vineta) {
      bloques.push(<div key={i} className="min-h-5">{textoFormateado(lineas[i].nodos)}</div>);
      i++;
    } else {
      const inicio = i;
      const items: ReactNode[] = [];
      while (lineas[i]?.vineta) {
        items.push(<li key={i}>{textoFormateado(lineas[i].nodos)}</li>);
        i++;
      }
      bloques.push(<ul key={inicio} className="list-disc ps-5">{items}</ul>);
    }
  }
  return <div className="whitespace-pre-wrap wrap-anywhere">{bloques}</div>;
}

export type CampoActivo = {
  campo: BitacoraCampo;
  centro: string;
  control: HTMLTextAreaElement;
  seleccion: { inicio: number; fin: number };
  cambiar: (valor: string) => boolean;
  terminar: () => void;
};

export type BarraBitacora = {
  activar: (campo: CampoActivo) => void;
  desactivar: (control: HTMLTextAreaElement) => void;
  recordar: (control: HTMLTextAreaElement) => void;
  contiene: (destino: EventTarget | null) => boolean;
  enfocar: () => void;
};

export function CampoBitacora({ campo, centro, nombre, valor, editable, bloqueado, barra, herramientas,
  guardarBorrador, alEntrar, alSalir }: {
  campo: BitacoraCampo;
  centro: string;
  nombre: string;
  valor: string;
  editable: boolean;
  bloqueado: boolean;
  barra: BarraBitacora;
  herramientas?: ReactNode;
  guardarBorrador: (valor: string) => boolean;
  alEntrar: () => void;
  alSalir: () => void;
}) {
  const id = useId();
  const [editando, setEditando] = useState(false);
  // Mantiene la selección y los espacios que todavía se están escribiendo cuando el
  // servidor confirma la versión normalizada. Fuera del foco decide la cola.
  const [textoEnEdicion, setTextoEnEdicion] = useState<string>();
  const controlRef = useRef<HTMLTextAreaElement>(null);
  const baseRef = useRef<HTMLDivElement>(null);
  const enfocarEditor = useRef(false);
  const enfocarVista = useRef(false);
  const vistaRef = useRef<HTMLButtonElement>(null);
  const mostrarEditor = editable && (editando || !valor.trim());
  const texto = textoEnEdicion?.trim() === valor || textoEnEdicion === valor ? (textoEnEdicion ?? valor) : valor;
  const filas = campo === "contenido" ? 7 : 1;
  const minima = campo === "contenido" ? "min-h-40" : "min-h-8";

  useLayoutEffect(() => {
    const control = controlRef.current;
    if (!control) return;
    if (enfocarEditor.current) {
      enfocarEditor.current = false;
      control.focus();
      control.setSelectionRange(control.value.length, control.value.length);
    }
    control.style.height = "auto";
    control.style.height = `${control.scrollHeight + control.offsetHeight - control.clientHeight}px`;
  }, [mostrarEditor, texto]);

  useLayoutEffect(() => {
    if (mostrarEditor || !enfocarVista.current) return;
    enfocarVista.current = false;
    vistaRef.current?.focus();
  }, [mostrarEditor]);

  useLayoutEffect(() => {
    const base = baseRef.current;
    const control = controlRef.current;
    if (!base || !control) return;
    let ancho = base.clientWidth;
    const observer = new ResizeObserver(() => {
      if (ancho === base.clientWidth) return;
      ancho = base.clientWidth;
      control.style.height = "auto";
      control.style.height = `${control.scrollHeight + control.offsetHeight - control.clientHeight}px`;
    });
    observer.observe(base);
    return () => observer.disconnect();
  }, [mostrarEditor]);

  function cambiar(siguiente: string) {
    if (!guardarBorrador(siguiente)) return false;
    setTextoEnEdicion(siguiente);
    return true;
  }

  function terminar(control: HTMLTextAreaElement, reenfocar = false) {
    barra.desactivar(control);
    if (reenfocar) {
      if (!control.value.trim()) {
        control.focus();
        return;
      }
      enfocarVista.current = true;
    }
    setEditando(false);
    setTextoEnEdicion(undefined);
    alSalir();
  }

  const etiqueta = ETIQUETAS_BITACORA[campo];
  const caja = `block w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm leading-5 ${minima}`;
  return <div ref={baseRef} className="min-w-0 space-y-1">
    {mostrarEditor ? <label htmlFor={id} className="block text-xs font-semibold text-muted">
      {etiqueta}<span className="sr-only"> de {nombre}</span>
    </label>
      : <div id={`${id}-etiqueta`} className="text-xs font-semibold text-muted">{etiqueta}</div>}
    {mostrarEditor ? <textarea
      id={id} ref={controlRef} rows={filas} value={texto} maxLength={limiteCampo(campo)} readOnly={bloqueado}
      className={`${caja} resize-none overflow-hidden focus-visible:outline-2 focus-visible:outline-accent`}
      placeholder={campo === "contenido" ? "Registrar actividades y observaciones" : "Sin asignar"}
      aria-keyshortcuts={campo === "contenido" ? "Alt+F10 Escape" : "Escape"}
      onFocus={({ currentTarget }) => {
        if (bloqueado) return;
        setEditando(true);
        const control = currentTarget;
        alEntrar();
        if (campo === "contenido") barra.activar({
          campo, centro, control, cambiar, terminar: () => terminar(control),
          seleccion: { inicio: control.selectionStart, fin: control.selectionEnd },
        });
      }}
      onChange={({ currentTarget }) => cambiar(currentTarget.value)}
      onBlur={({ currentTarget, relatedTarget }) => {
        if (campo === "contenido" && barra.contiene(relatedTarget)) barra.recordar(currentTarget);
        else terminar(currentTarget);
      }}
      onKeyDown={(event) => {
        if (campo === "contenido" && event.altKey && event.key === "F10") {
          event.preventDefault();
          barra.enfocar();
        } else if (event.key === "Escape" && !event.nativeEvent.isComposing && event.currentTarget.value.trim()) {
          event.preventDefault();
          terminar(event.currentTarget, true);
        }
      }}
    /> : <div className={`${caja} relative`} aria-labelledby={`${id}-etiqueta`}>
      {valor.trim() ? <VistaTexto valor={valor} /> : <p className="text-muted">{campo === "contenido" ? "Sin actividades" : "Sin asignar"}</p>}
      {editable && <button
        ref={vistaRef} type="button" disabled={bloqueado}
        className="absolute inset-0 rounded-md hover:ring-1 hover:ring-accent focus-visible:outline-2 focus-visible:outline-accent"
        onClick={() => {
          enfocarEditor.current = true;
          setEditando(true);
        }}
      ><span className="sr-only">Editar {etiqueta} de {nombre}</span></button>}
    </div>}
    {herramientas}
  </div>;
}
