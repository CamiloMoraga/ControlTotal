import { useEffect, useId, useRef, type FormEvent } from "react";
import type { CamaraConfiguracion } from "@/lib/camaras/queries";
import { CAMARA_LIMITS } from "@/lib/camaras/validation";
import {
  AvisoEscrituraCamara, botonCamara, botonCamaraPrincipal, inputCamara, type AvisoCamara,
} from "@/components/camaras/controles-camaras";

export type CentroCatalogoCamara = Pick<CamaraConfiguracion["piscicultura"], "id" | "nombre" | "activa">;
export type CamposCamara = { pisciculturaId: string; nombre: string; orden: number; nota: string };

export function CamaraForm({ row, centros, ocupado, aviso, onClose, onSave }: {
  row: CamaraConfiguracion | null;
  centros: CentroCatalogoCamara[];
  ocupado: boolean;
  aviso: AvisoCamara | null;
  onClose: () => void;
  onSave: (campos: CamposCamara) => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  useEffect(() => {
    form.current?.querySelector<HTMLElement>("select, input")?.focus();
  }, []);
  useEffect(() => {
    if (aviso?.tipo !== "error" || !form.current) return;
    if (document.activeElement !== document.body && !form.current.contains(document.activeElement)) return;
    const campo = aviso.field && form.current.elements.namedItem(aviso.field);
    if (campo instanceof HTMLElement) campo.focus();
    else form.current.querySelector<HTMLElement>("button[type=submit]")?.focus();
  }, [aviso]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ocupado) return;
    const datos = new FormData(event.currentTarget);
    onSave({
      pisciculturaId: row?.pisciculturaId ?? String(datos.get("pisciculturaId") ?? ""),
      nombre: String(datos.get("nombre") ?? ""),
      orden: Number(datos.get("orden")),
      nota: String(datos.get("nota") ?? ""),
    });
  }

  function campo(nombre: string) {
    const invalido = aviso?.tipo === "error" && aviso.field === nombre;
    return { "aria-invalid": invalido, "aria-describedby": invalido ? `${id}-aviso` : undefined };
  }

  return <section aria-labelledby={`${id}-titulo`} className="rounded-lg border border-border bg-surface p-5 shadow-sm">
    <h3 id={`${id}-titulo`} className="mb-4 font-semibold [overflow-wrap:anywhere]">{row ? `Editar ${row.nombre}` : "Nueva cámara"}</h3>
    <form ref={form} onSubmit={submit} aria-busy={ocupado} onKeyDown={(event) => {
      if (event.key === "Escape" && !ocupado) onClose();
    }}>
      <fieldset disabled={ocupado} className="grid gap-4 sm:grid-cols-2">
        {row ? <div>
          <p className="text-sm font-medium">Piscicultura</p>
          <p className="mt-2 text-sm [overflow-wrap:anywhere]">{row.piscicultura.nombre}</p>
          <p className="mt-1 text-xs text-muted">La piscicultura no se puede cambiar.</p>
        </div> : <label className="grid content-start gap-1.5 text-sm font-medium">
          Piscicultura
          <select name="pisciculturaId" required defaultValue="" className={inputCamara} {...campo("pisciculturaId")}>
            <option value="" disabled>Selecciona una piscicultura activa</option>
            {centros.map((centro) => <option key={centro.id} value={centro.id}>{centro.nombre}</option>)}
          </select>
        </label>}
        <label className="grid content-start gap-1.5 text-sm font-medium">
          Nombre
          <input name="nombre" required maxLength={CAMARA_LIMITS.nombre} defaultValue={row?.nombre ?? ""} className={inputCamara} {...campo("nombre")} />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Orden
          <input type="number" name="orden" required min={0} max={CAMARA_LIMITS.orden} step={1} defaultValue={row?.orden ?? 0}
            className={inputCamara} {...campo("orden")} />
        </label>
        <label className="grid gap-1.5 text-sm font-medium sm:col-span-2">
          Nota
          <textarea name="nota" rows={3} maxLength={CAMARA_LIMITS.texto} defaultValue={row?.nota ?? ""} className={inputCamara} {...campo("nota")} />
        </label>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button type="submit" className={botonCamaraPrincipal}>{ocupado ? "Guardando…" : row ? "Guardar cambios" : "Crear cámara"}</button>
          <button type="button" className={botonCamara} onClick={onClose}>Cancelar</button>
        </div>
      </fieldset>
    </form>
    <div className="mt-2"><AvisoEscrituraCamara aviso={aviso} id={`${id}-aviso`} /></div>
  </section>;
}
