import { useState } from "react";
import Link from "next/link";
import { buttonSecondary, inputControlClass } from "@/components/eventos/evento-styles";
import { CATALOGO_ESTANQUES, FRY_ESTANQUE_MAX_LENGTH, FRY_SENSORES, GRUPOS_PUNTOS, type FrySensor, type Sistema } from "@/lib/parametros-rutina/constants";
import { parseFechaCivil } from "@/lib/parametros-rutina/dates";
import { fryEstanquesSchema } from "@/lib/parametros-rutina/validation";
import { sistemasLabel } from "./modelo";
import { desplazarFecha, fichaHref, registroHref } from "./ruta";
import type { useJornada } from "./use-jornada";
import { useTextoEnFoco } from "./use-texto-en-foco";

type Editor = ReturnType<typeof useJornada>;
export const panel = "rounded-lg border border-border bg-surface p-4 sm:p-5";

export function NavegacionFecha({ fecha, hoy, sistema, editor }: {
  fecha: string; hoy: string; sistema: Sistema; editor: Editor;
}) {
  const [texto, setTexto] = useState(fecha);
  const [invalida, setInvalida] = useState(false);
  const anterior = desplazarFecha(fecha, -1);
  const siguiente = desplazarFecha(fecha, 1);
  return <div className="flex flex-wrap items-end justify-between gap-3">
    <div className="flex flex-wrap items-end gap-2">
      {anterior
        ? <Link href={registroHref(anterior, sistema)} prefetch={false} aria-label="Día anterior" className={buttonSecondary}>← Anterior</Link>
        : <button type="button" disabled className={buttonSecondary}>← Anterior</button>}
      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        setInvalida(!parseFechaCivil(texto));
        if (parseFechaCivil(texto)) {
          editor.navegar(texto);
          // Devuelve el control a la fecha cargada si el usuario cancela.
          setTexto(fecha);
        }
      }}>
        <label className="text-xs font-medium text-muted">
          Fecha de la jornada
          <input className={`${inputControlClass} mt-1 block`} type="date" name="fecha" min="0001-01-01" max="9999-12-31"
            aria-invalid={invalida} aria-describedby={invalida ? "fecha-jornada-error" : undefined}
            value={texto} required disabled={editor.ocupada}
            onChange={(event) => { setTexto(event.target.value); setInvalida(false); }} />
        </label>
        <button type="submit" className={buttonSecondary} disabled={editor.ocupada || texto === fecha}>Ir</button>
      </form>
      {siguiente
        ? <Link href={registroHref(siguiente, sistema)} prefetch={false} aria-label="Día siguiente" className={buttonSecondary}>Siguiente →</Link>
        : <button type="button" disabled className={buttonSecondary}>Siguiente →</button>}
      {fecha === hoy ? <span className="px-2 py-2 text-sm font-medium text-accent">Hoy</span>
        : <Link href={registroHref(hoy, sistema)} prefetch={false} className={buttonSecondary}>Hoy</Link>}
    </div>
    <Link href={fichaHref(fecha, sistema)} prefetch={false} className={buttonSecondary}>Ver Ficha de Crianza</Link>
    {invalida && <p role="alert" id="fecha-jornada-error" className="w-full text-sm text-red-800">Ingresa una fecha válida en formato AAAA-MM-DD.</p>}
  </div>;
}

export function ResponsableJornada({ editor }: { editor: Editor }) {
  const { dia, borradorResponsable, responsableInvalido } = editor;
  const entrada = useTextoEnFoco(borradorResponsable ?? dia?.responsable ?? "", (texto) => texto.trim());
  if (!dia) return null;
  const origen = dia.origenConfiguracion;
  return <section className={panel} aria-labelledby="datos-jornada">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 id="datos-jornada" className="text-base font-semibold">Datos de la jornada</h2>
        <p className="mt-1 text-sm text-muted">Santa Juana · {dia.fecha} · {dia.updatedAt === null ? "Sin jornada guardada" : "Jornada registrada"}</p>
      </div>
      <div className="flex flex-wrap gap-2 text-xs font-semibold">
        <span className="rounded-full bg-background px-2.5 py-1 text-muted">{
          origen.tipo === "default" ? "Configuración predeterminada" : origen.tipo === "heredada" ? `Configuración heredada · ${origen.fecha}` : "Configuración propia"
        }</span>
        <span role="status" className={`rounded-full px-2.5 py-1 ${editor.fallo ? "bg-red-50 text-red-800" : "bg-accent-soft text-accent"}`}>
          {editor.estadoGuardado}
        </span>
      </div>
    </div>
    <label className="mt-3 block w-full max-w-sm text-sm font-medium">Responsable
      <input type="text" className={`${inputControlClass} mt-1`} maxLength={120} value={entrada.texto}
        readOnly={editor.noEditable} aria-invalid={responsableInvalido}
        aria-describedby={responsableInvalido ? "responsable-error" : undefined}
        onChange={(event) => {
          entrada.recordar(event.currentTarget.value);
          editor.editar({ tipo: "responsable", valor: event.currentTarget.value });
        }}
        onBlur={() => { entrada.limpiar(); editor.vaciar("responsable"); }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) editor.vaciar("responsable");
        }} />
    </label>
    {responsableInvalido && <p id="responsable-error" className="mt-1 text-xs text-red-800">Usa texto válido de hasta 120 caracteres.</p>}
  </section>;
}

function EtiquetaFry({ sensor, texto, editor }: { sensor: FrySensor; texto: string; editor: Editor }) {
  const invalido = !fryEstanquesSchema.shape[sensor].safeParse(texto).success;
  const errorId = `etiqueta-${sensor}-error`;
  const entrada = useTextoEnFoco(texto, (valor) => valor.trim());
  return <label className="w-28 shrink-0 text-xs font-medium text-muted">
    {sensor}
    <input className={`${inputControlClass} mt-1 px-2 py-1.5`} type="text" aria-label={`Estanque de ${sensor}`}
      aria-invalid={invalido} aria-describedby={invalido ? errorId : undefined} placeholder="—"
      maxLength={FRY_ESTANQUE_MAX_LENGTH} value={entrada.texto} readOnly={editor.noEditable}
      onChange={(event) => {
        entrada.recordar(event.currentTarget.value);
        editor.editar({ tipo: "fry", sensor, valor: event.currentTarget.value });
      }}
      onBlur={() => { entrada.limpiar(); editor.vaciar("configuracion"); }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) editor.vaciar("configuracion");
      }} />
    {invalido && <span id={errorId} className="mt-1 block text-red-800">Usa texto válido de hasta {FRY_ESTANQUE_MAX_LENGTH} caracteres.</span>}
  </label>;
}

export function ConfigurarPuntos({ sistema, editor, retirados }: {
  sistema: Exclude<Sistema, "HATCHERY">; editor: Editor; retirados: number;
}) {
  const config = editor.configuracion;
  if (!config) return null;
  const fry = sistema === "FRY";
  const activos = fry ? [] : config[GRUPOS_PUNTOS[sistema]];
  const catalogo = fry ? [] : CATALOGO_ESTANQUES[sistema];
  return <section className="rounded-lg border border-border bg-surface px-4 py-3" aria-labelledby="configurar-puntos">
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 id="configurar-puntos" className="text-sm font-semibold">{fry ? "Estanques por sensor" : `Estanques · ${sistemasLabel[sistema]}`}</h2>
      {!fry && <span className="text-xs text-muted">{activos.length}/{catalogo.length} activos</span>}
      {retirados > 0 && <span className="text-xs text-muted">{retirados} con lecturas retiradas</span>}
    </div>
    {sistema === "FRY" ? <div className="mt-2 overflow-x-auto px-0.5 py-1">
      <div className="flex min-w-max gap-2">
        {FRY_SENSORES.map((sensor) => <EtiquetaFry key={sensor} sensor={sensor} texto={config.fryEstanques[sensor]} editor={editor} />)}
      </div>
    </div> : <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-labelledby="configurar-puntos">
      {catalogo.map((punto) => <button key={punto} type="button" aria-label={`Estanque ${punto}`}
        aria-pressed={activos.includes(punto)} disabled={editor.noBotones} onClick={() => editor.alternarEstanque(sistema, punto)}
        className="min-h-8 min-w-9 rounded-md border border-border bg-background px-2 text-sm font-medium tabular-nums text-foreground hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-white">
        {punto}
      </button>)}
    </div>}
  </section>;
}
