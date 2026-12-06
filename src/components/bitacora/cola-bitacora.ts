import type { BitacoraActionResult } from "@/app/(app)/bitacora/actions";
import { BITACORA_CAMPOS, type BitacoraCampo } from "@/lib/bitacora/constants";
import type { BitacoraCentro, BitacoraDia } from "@/lib/bitacora/queries";

export const DEBOUNCE_BITACORA = 800;
type Borrador = { valor: string; vence: number };
type Borradores = Readonly<Partial<Record<BitacoraCampo, Borrador>>>;
export type EntradaBitacora = {
  pisciculturaId: string;
  fecha: string;
  expectedUpdatedAt: string | null;
  patch: Partial<Record<BitacoraCampo, string | null>>;
};
export type EnvioBitacora = { entrada: EntradaBitacora; borradores: Borradores };
export type CentroEnCola = {
  confirmado: BitacoraCentro;
  borradores: Borradores;
  vuelo?: EnvioBitacora;
  fallo?: { tipo: "error" | "conflicto"; mensaje: string };
};
export type EstadoBitacora = Omit<BitacoraDia, "centros"> & { centros: readonly CentroEnCola[] };

export const crearCentroEnCola = (confirmado: BitacoraCentro): CentroEnCola => ({ confirmado, borradores: {} });
export const crearEstadoBitacora = (dia: BitacoraDia): EstadoBitacora =>
  ({ ...dia, centros: dia.centros.map(crearCentroEnCola) });

export function valorBitacora(centro: CentroEnCola, campo: BitacoraCampo): string {
  return centro.borradores[campo]?.valor ?? centro.confirmado[campo] ?? "";
}

export function editarBitacora(centro: CentroEnCola, campo: BitacoraCampo, valor: string, ahora: number): CentroEnCola {
  if (!centro.confirmado.activa || valor === valorBitacora(centro, campo)) return centro;
  return { ...centro, borradores: { ...centro.borradores, [campo]: { valor, vence: ahora + DEBOUNCE_BITACORA } } };
}

export function promoverBitacora(centro: CentroEnCola, campo?: BitacoraCampo): CentroEnCola {
  const borradores = { ...centro.borradores };
  for (const clave of campo ? [campo] : BITACORA_CAMPOS) {
    const borrador = borradores[clave];
    // Conservar la identidad de lo que está en vuelo; no es una edición nueva.
    if (borrador && borrador !== centro.vuelo?.borradores[clave]) borradores[clave] = { ...borrador, vence: 0 };
  }
  return { ...centro, borradores };
}

export function prepararEnvioBitacora(centro: CentroEnCola, fecha: string, ahora: number): EnvioBitacora | undefined {
  if (centro.vuelo || centro.fallo || !centro.confirmado.activa) return;
  const patch: EntradaBitacora["patch"] = {};
  const borradores: Partial<Record<BitacoraCampo, Borrador>> = {};
  for (const campo of BITACORA_CAMPOS) {
    const borrador = centro.borradores[campo];
    if (borrador && borrador.vence <= ahora) {
      borradores[campo] = borrador;
      // La acción recorta después de validar controles. No se sanea una entrada
      // inválida en el borde del texto antes de que llegue a ese límite.
      patch[campo] = borrador.valor || null;
    }
  }
  if (Object.keys(patch).length) return { entrada: {
    pisciculturaId: centro.confirmado.pisciculturaId, fecha, expectedUpdatedAt: centro.confirmado.updatedAt, patch,
  }, borradores };
}

export function resolverEnvioBitacora(
  centro: CentroEnCola, envio: EnvioBitacora, resultado: BitacoraActionResult | null,
): CentroEnCola {
  if (centro.vuelo !== envio) return centro;
  if (!resultado || !resultado.ok) {
    const conflicto = resultado?.code === "CONFLICT";
    return { ...centro, vuelo: undefined, fallo: {
      tipo: conflicto ? "conflicto" : "error",
      mensaje: !resultado || resultado.code === "UNAVAILABLE"
        ? "No se pudo confirmar el guardado. Tu borrador se conservó."
        : resultado.message,
    } };
  }
  const borradores = { ...centro.borradores };
  for (const campo of BITACORA_CAMPOS) {
    if (borradores[campo] === envio.borradores[campo]) delete borradores[campo];
  }
  return {
    confirmado: { ...resultado.registro, updatedAt: resultado.updatedAt },
    borradores,
  };
}

export function hayPendientesCentro({ borradores, vuelo }: CentroEnCola): boolean {
  return !!vuelo || Object.keys(borradores).length > 0;
}

function noEsAnterior(actual: BitacoraCentro, nueva: BitacoraCentro): boolean {
  return actual.updatedAt === null || (nueva.id === actual.id && nueva.updatedAt !== null && nueva.updatedAt >= actual.updatedAt);
}

/** Solo tras un refresh explícito y confirmado. Una lectura nunca rebasa borradores. */
export function incorporarLecturaBitacora(
  estado: EstadoBitacora, dia: BitacoraDia, descartar?: string,
  enEdicion: ReadonlySet<string> = new Set(),
): EstadoBitacora | null {
  if (estado.fecha !== dia.fecha) return null;
  const tablero = new Map(estado.centros.map((centro) => [centro.confirmado.pisciculturaId, centro]));
  const nueva = new Map(dia.centros.map((centro) => [centro.pisciculturaId, centro]));
  if (descartar) {
    const previo = tablero.get(descartar);
    const fresco = nueva.get(descartar);
    if (!previo?.fallo || previo.vuelo || (fresco && (!noEsAnterior(previo.confirmado, fresco) ||
        (previo.fallo.tipo === "conflicto" && fresco.updatedAt === previo.confirmado.updatedAt)))) return null;
  }
  const centros = dia.centros.map((centro) => {
    const previo = tablero.get(centro.pisciculturaId);
    tablero.delete(centro.pisciculturaId);
    if (!previo || centro.pisciculturaId === descartar) return crearCentroEnCola(centro);
    return enEdicion.has(centro.pisciculturaId) || previo.fallo || hayPendientesCentro(previo) || !noEsAnterior(previo.confirmado, centro)
      ? previo : crearCentroEnCola(centro);
  });
  // Un centro que sale del catálogo visible no elimina trabajo local sin consentimiento.
  for (const [id, centro] of tablero) {
    if (id !== descartar && (enEdicion.has(id) || centro.fallo || hayPendientesCentro(centro))) centros.push(centro);
  }
  return { ...dia, centros };
}
