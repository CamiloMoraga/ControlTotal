import { useState } from "react";

/** Conserva formato/cursor al confirmar un valor equivalente mientras se escribe. */
export function useTextoEnFoco(texto: string, normalizar: (texto: string) => string | null | undefined) {
  const [escrito, setEscrito] = useState<string>();
  const normalizado = escrito === undefined ? undefined : normalizar(escrito);
  return {
    texto: escrito !== undefined && (escrito === texto || (normalizado !== undefined && normalizado === normalizar(texto))) ? escrito : texto,
    recordar: setEscrito,
    limpiar: () => setEscrito(undefined),
  };
}
