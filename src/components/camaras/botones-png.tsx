import { useRef, useState } from "react";
import { entregarPngCamaras, type ArchivoPngCamaras } from "@/lib/camaras/export-png";

export function BotonesPngCamaras({ generar, centro }: { generar: (corte: Date) => Promise<ArchivoPngCamaras>; centro?: string }) {
  const bloqueo = useRef(false);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ mensaje: string; error: boolean } | null>(null);

  async function exportar(copiar: boolean) {
    if (bloqueo.current) return;
    bloqueo.current = true;
    setOcupado(true);
    setAviso(null);
    try {
      const corte = new Date();
      const resultado = await entregarPngCamaras(() => generar(corte), copiar);
      setAviso({
        error: resultado.tipo === "error",
        mensaje: resultado.tipo === "error" ? resultado.mensaje
          : resultado.tipo === "copiado" ? "PNG copiado al portapapeles."
          : resultado.tipo === "fallback" ? "No se pudo copiar. Se inició la descarga del mismo PNG."
          : "Descarga del PNG iniciada.",
      });
    } finally {
      bloqueo.current = false;
      setOcupado(false);
    }
  }

  const base = "rounded-md border font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60";
  const compacto = "border-white bg-white px-2 py-1.5 text-xs text-[#003441] hover:bg-accent-soft focus-visible:outline-white";
  return <div className={centro ? "" : "max-w-full"} aria-busy={ocupado}>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={ocupado} onClick={() => exportar(true)} aria-label={centro ? `Copiar PNG de ${centro}` : undefined}
        className={`${base} ${centro ? compacto : "border-[#003441] bg-[#003441] px-3 py-2 text-sm text-white hover:bg-[#0f4c5c] focus-visible:outline-[#003441]"}`}>
        Copiar PNG{centro ? "" : " general"}
      </button>
      <button type="button" disabled={ocupado} onClick={() => exportar(false)} aria-label={centro ? `Descargar PNG de ${centro}` : undefined}
        className={`${base} ${centro ? compacto : "border-[#003441] bg-white px-3 py-2 text-sm text-[#003441] hover:bg-accent-soft focus-visible:outline-[#003441]"}`}>
        Descargar PNG{centro ? "" : " general"}
      </button>
    </div>
    {ocupado && <p role="status" className="mt-1 text-xs">Preparando PNG…</p>}
    {aviso && <p role={aviso.error ? "alert" : "status"} className={`mt-1 text-xs ${centro ? "text-white" : aviso.error ? "text-rose-800" : "text-muted"}`}>{aviso.mensaje}</p>}
  </div>;
}
