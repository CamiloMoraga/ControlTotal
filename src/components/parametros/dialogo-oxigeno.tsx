import { useId, useLayoutEffect, useRef, type RefObject } from "react";
import { buttonSecondary } from "@/components/eventos/evento-styles";
import type { Hora, Sistema } from "@/lib/parametros-rutina/constants";
import { destinoFila } from "./autosave";
import { EntradaDecimal } from "./entrada-decimal";
import { claveMedicion, coberturaOxigeno, nombrePunto, sistemasLabel, valorMedicion, type Columna } from "./modelo";
import type { useJornada } from "./use-jornada";

export type SeleccionOxigeno = { hora: Hora; disparador: HTMLButtonElement };

export function DialogoOxigeno({ sistema, seleccion, columnas, promedio, editor, focoAlternativo, alCerrar }: {
  sistema: Exclude<Sistema, "HATCHERY">; seleccion: SeleccionOxigeno; columnas: Columna[];
  promedio?: string | null; editor: ReturnType<typeof useJornada>; focoAlternativo: RefObject<HTMLHeadingElement | null>;
  alCerrar: () => void;
}) {
  const { hora, disparador } = seleccion;
  const dialogo = useRef<HTMLDialogElement>(null);
  const cerrarBoton = useRef<HTMLButtonElement>(null);
  const titulo = useId();
  const detalle = useId();
  const muestra = editor.dia?.muestras.find((m) => m.sistema === sistema && m.hora === hora);
  const borrador = editor.filas[hora];
  const activos = columnas.filter(({ retirada }) => !retirada);
  const retirados = columnas.filter((columna) => columna.retirada
    && (valorMedicion(muestra, "O2", columna.punto) !== null || borrador?.valores[claveMedicion(columna)] !== undefined));
  const cobertura = coberturaOxigeno(columnas, muestra, borrador);
  const esFry = sistema === "FRY";
  const destino = destinoFila(sistema, hora);

  useLayoutEffect(() => {
    const nodo = dialogo.current;
    if (!nodo) return;
    const alternativa = focoAlternativo.current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    nodo.showModal();
    (nodo.querySelector<HTMLInputElement>("[data-entrada-oxigeno]:not([readonly])") ?? cerrarBoton.current)?.focus({ preventScroll: true });
    return () => {
      if (nodo.open) nodo.close();
      document.body.style.overflow = overflow;
      if (disparador?.isConnected) disparador.focus({ preventScroll: true });
      else if (alternativa?.isConnected) alternativa.focus();
    };
  }, [disparador, focoAlternativo]);

  function confirmar() {
    editor.vaciar(destino);
  }

  function cerrar() {
    confirmar();
    alCerrar();
  }

  return <dialog ref={dialogo} aria-labelledby={titulo} aria-describedby={detalle}
    onCancel={(event) => { event.preventDefault(); cerrar(); }}
    className="fixed inset-0 m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-2xl overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface p-0 text-foreground shadow-xl backdrop:bg-foreground/45">
    <div className="sticky top-0 z-10 flex flex-wrap items-start justify-between gap-2 border-b border-border bg-surface px-4 py-3 sm:px-5">
      <div>
        <h2 id={titulo} className="text-base font-semibold">Oxígeno · {sistemasLabel[sistema]} · {hora}</h2>
        <p id={detalle} className="mt-1 flex flex-wrap gap-x-3 text-sm text-muted">
          <span>Prom O₂: <strong className="font-mono text-foreground">{promedio ?? "—"}</strong></span>
          <span>{cobertura.presentes}/{cobertura.total} {esFry ? "sensores" : "estanques"} activos con lectura</span>
        </p>
        <p role="status" className="mt-1 text-xs font-medium text-accent">{editor.estadoFila(hora)}</p>
      </div>
      <button ref={cerrarBoton} type="button" className={`${buttonSecondary} px-3 py-1.5`} onClick={cerrar}>Cerrar</button>
    </div>
    <div className="space-y-4 px-4 py-4 sm:px-5">
      {editor.fallo && <div className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-800">
        <p role="alert">{editor.fallo.mensaje}</p>
        {editor.fallo.tipo === "error"
          ? <button type="button" className={`${buttonSecondary} mt-2 px-2 py-1`}
              disabled={editor.noReintentar} onClick={editor.reintentar}>Reintentar</button>
          : <p>Cierra esta ventana y usa Recargar jornada.</p>}
      </div>}
      {!esFry && (activos.length > 0 ? <fieldset>
        <legend className="mb-2 text-sm font-semibold">Estanques activos</legend>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {activos.map((columna) => {
            const nombre = nombrePunto(sistema, columna.punto);
            const texto = borrador?.valores[claveMedicion(columna)] ?? valorMedicion(muestra, "O2", columna.punto) ?? "";
            return <label key={columna.punto} className="min-w-0 text-xs font-medium text-muted">
              <span className="mb-1 block">Estanque {nombre}</span>
              <EntradaDecimal modal texto={texto} label={`Oxígeno, estanque ${nombre}, ${sistemasLabel[sistema]}, ${hora}`}
                soloLectura={editor.noEditable} alConfirmar={confirmar}
                alEditar={(valor) => editor.editar({ tipo: "medicion", sistema, hora, codigo: "O2", punto: columna.punto, valor })} />
            </label>;
          })}
        </div>
      </fieldset> : <p className="text-sm text-muted">No hay estanques activos. Puedes activarlos en la barra de estanques.</p>)}
      {retirados.length > 0 && <section aria-label="Puntos retirados" className="rounded-md border border-border bg-background p-3">
        <h3 className="text-sm font-semibold">{esFry ? "Sensores retirados" : "Estanques retirados"}</h3>
        <p className="mt-1 text-xs text-muted">Sus lecturas aportan al promedio hasta que se limpien.</p>
        <ul className="mt-2 grid gap-2 sm:grid-cols-2">
          {retirados.map((columna) => {
            const nombre = nombrePunto(sistema, columna.punto);
            const guardado = valorMedicion(muestra, "O2", columna.punto);
            const pendiente = borrador?.valores[claveMedicion(columna)];
            return <li key={columna.punto} className="flex flex-wrap items-center justify-between gap-1 text-sm">
              <span>{nombre} · <span className="font-mono">{pendiente === "" ? "—" : guardado ?? "—"}</span></span>
              {pendiente !== "" && <button type="button" className={`${buttonSecondary} px-2 py-1 text-xs`}
                disabled={editor.noEditable} aria-label={`Limpiar oxígeno de ${esFry ? "sensor" : "estanque"} retirado ${nombre}, ${hora}`}
                 onClick={(event) => {
                   // La vista optimista quita el botón; mueve el foco antes de quitarlo.
                   if (document.activeElement === event.currentTarget) cerrarBoton.current?.focus();
                   editor.editar({ tipo: "medicion", sistema, hora, codigo: "O2", punto: columna.punto, valor: "" }, true);
                 }}>
                Limpiar
              </button>}
              {pendiente !== undefined && pendiente !== "" && pendiente !== guardado && <span className="w-full text-xs text-muted">
                Entrada pendiente: {pendiente}. {esFry ? "Solo se permite limpiar este punto." : "Si no se guarda, reactiva el estanque o limpia la entrada."}
              </span>}
            </li>;
          })}
        </ul>
      </section>}
      {esFry && retirados.length === 0 && <p className="text-sm text-muted">No quedan lecturas retiradas en este horario.</p>}
    </div>
  </dialog>;
}
