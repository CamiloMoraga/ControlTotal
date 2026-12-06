import type { MonitorCamaras } from "@/lib/camaras/queries";

export type FiltrosMonitorCamaras = { pisciculturaId: string; soloAfectadas: boolean; busqueda: string };

function normalizar(texto: string) {
  return texto.trim().replace(/\s+/gu, " ").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

// Los resúmenes siguen representando el snapshot; solo se limita lo que se muestra.
export function filtrarMonitorCamaras(snapshot: MonitorCamaras, filtros: FiltrosMonitorCamaras): MonitorCamaras["pisciculturas"] {
  const termino = normalizar(filtros.busqueda);
  return snapshot.pisciculturas.flatMap((centro) => {
    if (filtros.pisciculturaId && centro.id !== filtros.pisciculturaId) return [];
    if (!filtros.soloAfectadas && !termino) return [centro];
    const camaras = centro.camaras.filter((camara) => (!filtros.soloAfectadas || camara.estado !== "OK")
      && (!termino || normalizar(camara.nombre).includes(termino)));
    return camaras.length ? [{ ...centro, camaras }] : [];
  });
}
