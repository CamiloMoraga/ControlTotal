import { EVENTO_LIMITS, estanqueKey, normalizeEstanque } from "./validation";

export const ESTANQUES_PENDIENTES = "_estanquesPendientes";

export function mergeEstanqueChips(originals: readonly string[], pending: string) {
  const unique = new Map<string, string>();
  for (const original of originals) {
    const key = estanqueKey(original);
    if (!unique.has(key)) unique.set(key, original);
  }
  const additions: string[] = [];
  for (const part of pending.split(/[,;\r\n]+/u)) {
    const label = normalizeEstanque(part);
    const key = estanqueKey(label);
    if (!key || unique.has(key)) continue;
    unique.set(key, label);
    additions.push(label);
  }
  const entries = Array.from(unique.values());
  const error = entries.length > EVENTO_LIMITS.estanques ? `Máximo ${EVENTO_LIMITS.estanques} estanques.`
    : entries.some((entry) => normalizeEstanque(entry).length > EVENTO_LIMITS.estanque || entry.includes("\0"))
      ? `Usa etiquetas de texto de hasta ${EVENTO_LIMITS.estanque} caracteres.` : undefined;
  return { entries, additions, error };
}

export function collectEstanqueChips(form: FormData) {
  const pending = form.get(ESTANQUES_PENDIENTES);
  form.delete(ESTANQUES_PENDIENTES);
  const saved = form.getAll("estanques");
  if (typeof pending !== "string" || !saved.every((label) => typeof label === "string")) return;
  const { entries } = mergeEstanqueChips(saved, pending);
  form.delete("estanques");
  // No truncar: si quedan entradas inválidas, el servidor rechaza el conjunto.
  entries.forEach((entry) => form.append("estanques", entry));
}
