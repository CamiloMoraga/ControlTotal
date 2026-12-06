import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CAMARA_LIMITS } from "@/lib/camaras/validation";
import { botonCamara, botonCamaraPrincipal, inputCamara } from "./controles-camaras";

export function NotaCamara({ nota, etiqueta, ocupado, invalida, onSave, disponerEnFila }: {
  nota: string | null;
  etiqueta: string;
  ocupado: boolean;
  invalida?: boolean;
  onSave: (valor: string) => Promise<boolean>;
  disponerEnFila?: (resumen: ReactNode, editor: ReactNode) => ReactNode;
}) {
  const [borrador, setBorrador] = useState<string | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const disparador = useRef<HTMLButtonElement>(null);
  const restaurarFoco = useRef(false);
  const editando = borrador !== null;

  useEffect(() => {
    if (editando) textarea.current?.focus();
    else if (restaurarFoco.current) {
      restaurarFoco.current = false;
      disparador.current?.focus();
    }
  }, [editando]);

  async function guardar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ocupado || borrador === null) return;
    if (await onSave(borrador)) setBorrador(null);
  }

  const resumen = !editando && <>
    {nota && <p className={disponerEnFila
      ? "min-w-0 whitespace-pre-wrap text-xs [overflow-wrap:anywhere]"
      : "whitespace-pre-wrap text-sm [overflow-wrap:anywhere]"}>{nota}</p>}
    <button type="button" ref={disparador} disabled={ocupado} className="w-fit rounded text-xs font-semibold underline decoration-current/50 underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
      aria-label={`${nota ? "Editar" : "Agregar"} ${etiqueta}`} onClick={() => {
        restaurarFoco.current = true;
        setBorrador(nota ?? "");
      }}>{nota ? "Editar nota" : "Agregar nota"}</button>
  </>;

  const editor = editando && <form onSubmit={guardar} aria-busy={ocupado}
    className={disponerEnFila ? "mt-2 grid gap-1.5 text-muted [overflow-wrap:anywhere]" : "grid gap-2"} onKeyDown={(event) => {
    if (event.key === "Escape" && !ocupado) setBorrador(null);
  }}>
    <label className="grid gap-1 text-sm font-medium">
      {etiqueta}
      <textarea ref={textarea} value={borrador} onChange={(event) => setBorrador(event.target.value)} readOnly={ocupado}
        rows={disponerEnFila ? 2 : 3} maxLength={CAMARA_LIMITS.texto} aria-invalid={invalida} className={inputCamara} />
    </label>
    <div className="flex flex-wrap gap-2">
      <button type="submit" disabled={ocupado} className={botonCamaraPrincipal}>{ocupado ? "Guardando…" : "Guardar nota"}</button>
      <button type="button" disabled={ocupado} className={botonCamara} onClick={() => setBorrador(null)}>Cancelar</button>
    </div>
  </form>;

  if (!disponerEnFila) return editando ? editor : resumen;
  return disponerEnFila(
    resumen && <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-muted">{resumen}</div>,
    editor,
  );
}
