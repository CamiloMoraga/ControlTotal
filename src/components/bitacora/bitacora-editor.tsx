"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { flushSync } from "react-dom";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { BITACORA_CAMPOS } from "@/lib/bitacora/constants";
import { esFechaCivil, fechaCivilToPrisma, formatFechaCivil, getHoySantiago, shiftFechaCivil } from "@/lib/bitacora/dates";
import { modules } from "@/lib/navigation";
import { botonBitacora, CampoBitacora, limiteCampo, type BarraBitacora, type CampoActivo } from "./bitacora-campo";
import { hayPendientesCentro, valorBitacora, type CentroEnCola } from "./cola-bitacora";
import { editarFormatoBitacora, formatBitacoraCentro, formatBitacoraDia, type FormatoBitacora } from "./format-bitacora";
import {
  bitacoraHref, crearControlBitacora, seleccionarSesionBitacora, useBitacora,
  type ControlBitacora, type LecturaBitacora, type SesionesBitacora,
} from "./use-bitacora";

const panel = "rounded-xl border border-border bg-surface p-4";
const errorClass = "rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800";
const linkClass = "font-semibold text-accent underline underline-offset-2";
const controlesFormato = [["negrita", "Negrita"], ["vineta", "Viñeta"], ["rojo", "Rojo"]] as const;
const diasSemana = new Intl.DateTimeFormat("es-CL", { weekday: "long", timeZone: "UTC" });

function centroCopiable(centro: CentroEnCola) {
  return {
    nombre: centro.confirmado.nombre,
    cabana: valorBitacora(centro, "cabana"),
    tarde: valorBitacora(centro, "tarde"),
    noche: valorBitacora(centro, "noche"),
    contenido: valorBitacora(centro, "contenido"),
  };
}

function estadoCentro(centro: CentroEnCola) {
  if (centro.fallo?.tipo === "conflicto") return "Conflicto";
  if (centro.fallo) return "Error";
  if (!centro.confirmado.activa) return "Solo lectura";
  if (centro.vuelo) return "Guardando";
  return hayPendientesCentro(centro) ? "Sin guardar" : "Guardado";
}

function Invalida({ hoy }: { hoy: string | null }) {
  return <p role="status" className="rounded-md bg-accent-soft px-3 py-2 text-sm">
    La fecha no es válida o está repetida. {hoy && "Se muestra el día de hoy. "}
    <Link className={linkClass} href={hoy ? bitacoraHref(hoy) : modules.bitacora.href}>Hoy</Link>
  </p>;
}

function Encabezado() {
  return <header>
    <h1 className="text-2xl font-bold">{modules.bitacora.title}</h1>
    <p className="mt-1 text-sm text-muted">{modules.bitacora.description}</p>
  </header>;
}

function NavegacionDia({ fecha, esHoy, ocupado, ir }: {
  fecha: string;
  esHoy: boolean;
  ocupado: boolean;
  ir: (fecha: string) => void;
}) {
  const anterior = shiftFechaCivil(fecha, -1);
  const siguiente = shiftFechaCivil(fecha, 1);
  return <div className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
    <div className="flex flex-wrap items-center gap-2">
      <time dateTime={fecha} className="text-lg font-semibold first-letter:uppercase">
        {diasSemana.format(fechaCivilToPrisma(fecha))} {formatFechaCivil(fecha)}
      </time>
      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${esHoy ? "bg-accent-soft text-accent" : "bg-background text-muted"}`}>
        {esHoy ? "Hoy" : "Histórico"}
      </span>
    </div>
    <div role="group" aria-label="Navegación por fecha" className="flex flex-wrap items-center gap-2">
      <button className={botonBitacora} type="button" disabled={ocupado || !anterior}
        onClick={() => { if (anterior) ir(anterior); }}>Día anterior</button>
      <label>
        <span className="sr-only">Fecha de la bitácora</span>
        <input type="date" min="0001-01-01" max="9999-12-31" value={fecha} disabled={ocupado}
          className={`${botonBitacora} tabular-nums`}
          onChange={({ currentTarget }) => { if (esFechaCivil(currentTarget.value)) ir(currentTarget.value); }} />
      </label>
      <button className={botonBitacora} type="button" disabled={ocupado || !siguiente}
        onClick={() => { if (siguiente) ir(siguiente); }}>Día siguiente</button>
      <button className={botonBitacora} type="button" disabled={ocupado}
        onClick={() => ir(getHoySantiago())}>Hoy</button>
    </div>
  </div>;
}

function DiaEditor({ control, lectura }: { control: ControlBitacora; lectura: LecturaBitacora }) {
  const { estado, cola, editar, ocupado, avisoNavegar, ir } = useBitacora(control, lectura);
  const { data, recargando, descartando, aviso } = estado;
  const { fecha, centros } = data;
  const [hoy, setHoy] = useState(data.hoySantiago);
  const [active, setActive] = useState<{ centro: string; campo: CampoActivo["campo"] } | null>(null);
  const activo = useRef<CampoActivo | null>(null);
  const barraRef = useRef<HTMLDivElement>(null);
  const copiaOcupada = useRef(false);
  const timerCopia = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [copiando, setCopiando] = useState(false);
  const [avisoCopia, setAvisoCopia] = useState<{ tipo: "mensaje" | "error"; texto: string }>();
  const [avisoFormato, setAvisoFormato] = useState("");

  useEffect(() => {
    const actualizar = () => setHoy(getHoySantiago());
    const timer = setInterval(actualizar, 30_000);
    document.addEventListener("visibilitychange", actualizar);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", actualizar);
    };
  }, []);
  useEffect(() => () => clearTimeout(timerCopia.current), []);

  const centroActivo = active && centros.find(({ confirmado }) => confirmado.pisciculturaId === active.centro);
  const formatoHabilitado = !!centroActivo?.confirmado.activa && !ocupado && descartando !== active?.centro;
  const barra: BarraBitacora = {
    activar(campo) {
      activo.current = campo;
      setActive({ centro: campo.centro, campo: campo.campo });
      setAvisoFormato("");
    },
    desactivar(control) {
      if (activo.current?.control !== control) return;
      activo.current = null;
      setActive(null);
      setAvisoFormato("");
    },
    recordar(control) {
      if (activo.current?.control === control) {
        activo.current.seleccion = { inicio: control.selectionStart, fin: control.selectionEnd };
      }
    },
    contiene(destino) {
      return destino instanceof Node && !!barraRef.current?.contains(destino);
    },
    enfocar() {
      barraRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    },
  };

  function aplicarFormato(formato: FormatoBitacora, evento: MouseEvent<HTMLButtonElement>) {
    const campo = activo.current;
    if (!campo?.control.isConnected || !formatoHabilitado) return;
    const { control } = campo;
    const { inicio, fin } = document.activeElement === control
      ? { inicio: control.selectionStart, fin: control.selectionEnd } : campo.seleccion;
    const editada = editarFormatoBitacora(control.value, inicio, fin, formato);
    if (editada.valor.length > limiteCampo(campo.campo)) {
      setAvisoFormato("El formato supera el límite de caracteres de este campo.");
      return;
    }
    if (!flushSync(() => campo.cambiar(editada.valor))) return;
    // El teclado puede operar varios botones seguidos; el puntero no roba el foco.
    if (evento.detail > 0) control.focus({ preventScroll: true });
    control.setSelectionRange(editada.inicio, editada.fin);
    barra.recordar(control);
    setAvisoFormato("");
  }

  async function copiar(id?: string) {
    if (copiaOcupada.current) return;
    clearTimeout(timerCopia.current);
    const vigente = cola.snapshot().data;
    const centro = id && vigente.centros.find(({ confirmado }) => confirmado.pisciculturaId === id);
    const texto = id ? (centro ? formatBitacoraCentro(centroCopiable(centro), fecha) : "")
      : formatBitacoraDia(vigente.centros.map(centroCopiable), fecha);
    if (!texto) {
      setAvisoCopia({ tipo: "mensaje", texto: id ? "Este centro no tiene contenido para copiar." : "No hay contenido para copiar en este día." });
      return;
    }
    copiaOcupada.current = true;
    setCopiando(true);
    setAvisoCopia(undefined);
    try {
      await navigator.clipboard.writeText(texto);
      setAvisoCopia({ tipo: "mensaje", texto: centro ? `Bitácora de ${centro.confirmado.nombre} copiada.` : "Bitácora del día copiada." });
      timerCopia.current = setTimeout(() => setAvisoCopia(undefined), 2200);
    } catch {
      setAvisoCopia({ tipo: "error", texto: "No se pudo copiar. Revisa los permisos del portapapeles o vuelve a intentarlo." });
    } finally {
      copiaOcupada.current = false;
      setCopiando(false);
    }
  }

  const guardadoGlobal = recargando ? "Actualizando la lectura…" : centros.some(({ fallo }) => fallo)
    ? "Hay centros con el guardado en pausa." : centros.some(({ vuelo }) => vuelo)
      ? "Guardando…" : centros.some(hayPendientesCentro) ? "Cambios pendientes." : "Sin cambios pendientes.";

  // Se inserta justo después del textarea activo: Tab entra a los botones y continúa
  // en el documento; el cambio de foco interno no desmonta el editor.
  const controles = <div ref={barraRef} role="group" aria-label="Formato de la bitácora"
    className="flex flex-wrap items-center gap-2"
    onBlur={({ currentTarget, relatedTarget }) => {
      const campo = activo.current;
      if (campo && relatedTarget !== campo.control && !currentTarget.contains(relatedTarget)) campo.terminar();
    }}
    onKeyDown={(event) => {
      if (event.key !== "Escape" || !activo.current) return;
      event.preventDefault();
      activo.current.control.focus({ preventScroll: true });
    }}>
    {controlesFormato.map(([formato, etiqueta]) => <button
      key={formato} className={botonBitacora} type="button" disabled={!formatoHabilitado}
      onPointerDown={(event) => { if (event.isPrimary && event.button === 0) event.preventDefault(); }}
      onClick={(event) => aplicarFormato(formato, event)}
    >{etiqueta}</button>)}
    <p className="text-xs text-muted">
      {centroActivo ? `${centroActivo.confirmado.nombre} · Actividades` : "Enfoca Actividades para aplicar formato."}
    </p>
  </div>;

  return <section className="space-y-4">
    <Encabezado />
    {lectura.fechaInvalida && <Invalida hoy={hoy} />}
    <NavegacionDia fecha={fecha} esHoy={fecha === hoy} ocupado={ocupado} ir={(dia) => ir(bitacoraHref(dia))} />
    <div className={`${panel} space-y-2`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {centroActivo ? <p className="text-xs text-muted">Formato disponible junto a Actividades (Tab o Alt+F10).</p> : controles}
        <button type="button" className={botonBitacora} disabled={copiando || ocupado}
          title="Copia el texto visible, incluidos borradores" onClick={() => void copiar()}>Copiar día</button>
      </div>
      <p role="status" className="text-xs text-muted">{guardadoGlobal}</p>
      {avisoNavegar && centros.some(hayPendientesCentro) && <p role="alert" className={errorClass}>{avisoNavegar}</p>}
      {avisoFormato && <p role="alert" className={errorClass}>{avisoFormato}</p>}
      {aviso && <div className={`${errorClass} flex flex-wrap items-center justify-between gap-2`}>
        <p role="alert">{aviso}</p>
        <button type="button" className={botonBitacora} disabled={ocupado || recargando}
          onClick={() => void cola.recargar()}>Actualizar lectura</button>
      </div>}
    </div>

    {!centros.length ? <p className={`${panel} text-sm text-muted`}>No hay pisciculturas disponibles para esta fecha.</p>
      : <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
        {centros.map((centro) => {
          const { confirmado: { pisciculturaId: id, nombre, activa }, fallo } = centro;
          const textoEstado = estadoCentro(centro);
          const campo = (clave: CampoActivo["campo"]) => <CampoBitacora
            key={clave} campo={clave} centro={id} nombre={nombre} valor={valorBitacora(centro, clave)}
            editable={activa} bloqueado={ocupado || descartando === id} barra={barra}
            herramientas={clave === "contenido" && active?.centro === id ? controles : undefined}
            guardarBorrador={(valor) => editar(id, clave, valor)}
            alEntrar={() => cola.enfocar(id, clave)} alSalir={() => cola.blur(id, clave)}
          />;
          return <article key={id} className="min-w-0 rounded-xl border border-border bg-surface">
            <header className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl bg-accent-soft px-4 py-3">
              <div className="min-w-0">
                <h2 className="text-lg font-bold wrap-anywhere">{nombre}</h2>
                <p className={`text-xs font-semibold ${fallo ? "text-red-700" : "text-muted"}`}>{textoEstado}</p>
              </div>
              <button type="button" className={botonBitacora} disabled={copiando || ocupado}
                aria-label={`Copiar bitácora de ${nombre}`} title="Copia el texto visible, incluidos borradores"
                onClick={() => void copiar(id)}>Copiar</button>
            </header>
            <div className="space-y-4 p-4">
              {fallo && <div className={`${errorClass} space-y-2`}>
                <p role="alert">{fallo.mensaje}</p>
                <div className="flex flex-wrap gap-2">
                  {fallo.tipo === "error" && <button type="button" className={botonBitacora}
                    disabled={ocupado || recargando} onClick={() => cola.reintentar(id)}>Reintentar</button>}
                  <button type="button" className={botonBitacora}
                    disabled={ocupado || recargando} onClick={() => void cola.recargar(id,
                      () => window.confirm(`¿Descartar los cambios sin guardar de ${nombre} y recargar el día?`))}>Recargar día</button>
                </div>
              </div>}
              <fieldset className="space-y-2 rounded-lg bg-background p-3">
                <legend className="px-1 text-xs font-semibold text-muted">Personal de emergencia</legend>
                {BITACORA_CAMPOS.filter((clave) => clave !== "contenido").map(campo)}
              </fieldset>
              {campo("contenido")}
            </div>
          </article>;
        })}
      </div>}
    <div role="status" aria-live="polite" className={avisoCopia?.tipo === "mensaje"
      ? "fixed inset-x-4 bottom-4 z-20 mx-auto w-fit rounded-lg border border-border bg-surface px-4 py-2 text-sm shadow-md"
      : "sr-only"}>{avisoCopia?.tipo === "mensaje" ? avisoCopia.texto : ""}</div>
    {avisoCopia?.tipo === "error" && <div role="alert"
      className={`${errorClass} fixed inset-x-4 bottom-4 z-20 mx-auto flex w-fit flex-wrap items-center gap-2 shadow-md`}>
      <span>{avisoCopia.texto}</span>
      <button type="button" className={botonBitacora} onClick={() => setAvisoCopia(undefined)}>Cerrar</button>
    </div>}
  </section>;
}

export function BitacoraEditor({ lectura }: { lectura: LecturaBitacora }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fechas = searchParams.getAll("fecha");
  const explicitaUrl = fechas.length === 1 && esFechaCivil(fechas[0]) ? fechas[0] : null;
  const coincideUrl = explicitaUrl === lectura.explicita;
  const [sesiones, setSesiones] = useState<SesionesBitacora>(() => ({
    lecturaId: lectura.id, activa: lectura.dia ? crearControlBitacora(lectura.dia) : null, pendientes: [],
  }));
  // Ignorar un payload de la URL implícita después de haber fijado el día.
  if (coincideUrl && lectura.id !== sesiones.lecturaId) setSesiones(seleccionarSesionBitacora(sesiones, lectura));

  useLayoutEffect(() => {
    const colas = [...sesiones.pendientes, ...(sesiones.activa ? [sesiones.activa] : [])];
    const advertir = (evento: BeforeUnloadEvent) => {
      if (!colas.some((cola) => cola.pendientes())) return;
      evento.preventDefault();
      evento.returnValue = true;
    };
    const advertirEnlace = (event: globalThis.MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
          !sesiones.pendientes.some((cola) => cola.pendientes())) return;
      const enlace = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(enlace instanceof HTMLAnchorElement) || enlace.hasAttribute("download") || (enlace.target && enlace.target !== "_self")) return;
      const destino = new URL(enlace.href);
      if (destino.origin === location.origin && destino.pathname !== modules.bitacora.href &&
          !window.confirm("Hay borradores en otros días. Si sales de Bitácora se perderán. ¿Salir igualmente?")) {
        event.preventDefault();
      }
    };
    const sincronizar = () => {
      if (colas.some((cola) => cola.pendientes())) window.addEventListener("beforeunload", advertir);
      else window.removeEventListener("beforeunload", advertir);
      if (sesiones.pendientes.some((cola) => !cola.pendientes())) {
        queueMicrotask(() => setSesiones((previa) => {
          const pendientes = previa.pendientes.filter((cola) => cola.pendientes());
          return pendientes.length === previa.pendientes.length ? previa : { ...previa, pendientes };
        }));
      }
    };
    sincronizar();
    const desuscribir = colas.map((cola) => cola.subscribe(sincronizar));
    document.addEventListener("click", advertirEnlace, true);
    return () => {
      desuscribir.forEach((cancelar) => cancelar());
      document.removeEventListener("click", advertirEnlace, true);
      window.removeEventListener("beforeunload", advertir);
    };
  }, [sesiones]);

  return <>
    {sesiones.pendientes.length > 0 && <p role="status" className="mb-4 rounded-md bg-accent-soft px-3 py-2 text-sm">
      Cambios pendientes en {sesiones.pendientes.map((cola) => <Link key={cola.fecha}
        href={bitacoraHref(cola.fecha)} className={`${linkClass} me-2`}>{formatFechaCivil(cola.fecha)}</Link>)}
    </p>}
    {sesiones.activa ? <DiaEditor key={sesiones.activa.fecha} control={sesiones.activa} lectura={lectura} />
      : <section className="space-y-4">
        <Encabezado />
        {lectura.fechaInvalida && <Invalida hoy={null} />}
        <div className={`${errorClass} flex flex-wrap items-center gap-3`}>
          <p role="alert">No se pudo cargar la bitácora. Vuelve a intentarlo.</p>
          <button type="button" className={botonBitacora} onClick={() => router.refresh()}>Reintentar carga</button>
          <Link href={modules.bitacora.href} className={linkClass}>Ir a Hoy</Link>
        </div>
      </section>}
  </>;
}
