"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { CamaraFailure } from "@/lib/camaras/validation";

export const inputCamara = "min-w-0 rounded-md border border-border bg-surface px-3 py-2 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30";
export const botonCamara = "rounded-md border border-border px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent hover:bg-accent-soft disabled:opacity-60";
export const botonCamaraPrincipal = "rounded-md bg-accent px-3 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent hover:brightness-110 disabled:opacity-60";

type Resultado = CamaraFailure | { ok: true; changed: boolean; advertencia?: { code: "REVALIDATION_FAILED"; rutas: readonly string[] } };
export type AvisoCamara = { tipo: "exito" | "error" | "advertencia"; mensaje: string; field?: string; refrescar?: boolean };

export function useEscrituraCamara() {
  const bloqueo = useRef(false);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<AvisoCamara | null>(null);

  async function ejecutar(accion: () => Promise<Resultado>, mensaje: string, onSuccess?: (aviso: AvisoCamara) => void) {
    if (bloqueo.current) return false;
    bloqueo.current = true;
    setOcupado(true);
    setAviso(null);
    try {
      const result = await accion();
      if (!result.ok) {
        setAviso({ tipo: "error", mensaje: result.message, field: result.field, refrescar: result.code === "CONFLICT" });
        return false;
      }
      const confirmacion: AvisoCamara = result.advertencia
        ? { tipo: "advertencia", mensaje: "Cambio guardado. No se pudo actualizar alguna vista; actualízala sin repetir el guardado.", refrescar: true }
        : { tipo: "exito", mensaje: result.changed ? mensaje : "No había cambios que guardar." };
      if (onSuccess) onSuccess(confirmacion);
      else setAviso(confirmacion);
      return true;
    } catch {
      setAviso({ tipo: "error", mensaje: "No se pudo confirmar el cambio. Actualiza la vista antes de volver a intentarlo.", refrescar: true });
      return false;
    } finally {
      bloqueo.current = false;
      setOcupado(false);
    }
  }

  return { ocupado, aviso, setAviso, ejecutar };
}

export function AvisoEscrituraCamara({ aviso, id }: { aviso: AvisoCamara | null; id?: string }) {
  const router = useRouter();
  const [actualizando, startTransition] = useTransition();
  if (!aviso) return null;
  const color = aviso.tipo === "error" ? "text-rose-800" : aviso.tipo === "advertencia" ? "text-amber-950" : "text-accent";
  return <div className={`flex flex-wrap items-baseline gap-x-2 text-sm ${color}`}>
    <p id={id} role={aviso.tipo === "error" ? "alert" : "status"}>{aviso.mensaje}</p>
    {aviso.refrescar && <button type="button" disabled={actualizando} className="rounded font-semibold underline focus-visible:outline-2 focus-visible:outline-offset-2"
      onClick={() => startTransition(() => router.refresh())}>{actualizando ? "Actualizando…" : "Actualizar vista"}</button>}
  </div>;
}
