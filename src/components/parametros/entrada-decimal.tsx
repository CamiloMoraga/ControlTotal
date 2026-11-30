import { useId, type ComponentProps } from "react";
import { inputControlClass } from "@/components/eventos/evento-styles";
import { parseValor } from "@/lib/parametros-rutina/validation";
import { valorInvalido } from "./modelo";
import { useTextoEnFoco } from "./use-texto-en-foco";

export function EntradaDecimal({ texto, label, soloLectura, alEditar, alConfirmar, alSalir, modal }: {
  texto: string; label: string; soloLectura: boolean; alEditar: (texto: string) => void; alConfirmar: () => void;
  alSalir?: ComponentProps<"input">["onBlur"]; modal?: boolean;
}) {
  const id = useId();
  const invalida = parseValor(texto) === undefined;
  const entrada = useTextoEnFoco(texto, parseValor);
  return <>
    <input type="text" inputMode="decimal" autoComplete="off" autoCapitalize="off" spellCheck={false}
      aria-label={label} aria-invalid={invalida} aria-describedby={invalida ? id : undefined} readOnly={soloLectura}
      data-entrada-oxigeno={modal || undefined} value={entrada.texto} placeholder="—"
      className={`${inputControlClass} px-2 py-1.5 tabular-nums ${invalida ? "border-red-600" : ""}`}
      onChange={(event) => {
        entrada.recordar(event.currentTarget.value);
        alEditar(event.currentTarget.value);
      }}
      onBlur={(event) => {
        entrada.limpiar();
        if (alSalir) alSalir(event);
        else alConfirmar();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        alConfirmar();
        if (!modal || invalida) return;
        const entradas = Array.from(event.currentTarget.closest("dialog")?.querySelectorAll<HTMLInputElement>(
          "[data-entrada-oxigeno]:not([readonly])",
        ) ?? []);
        entradas[entradas.indexOf(event.currentTarget) + 1]?.focus();
      }} />
    {invalida && <span id={id} className="mt-1 block max-w-44 text-xs text-red-800">{valorInvalido}</span>}
  </>;
}
