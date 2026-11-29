import { useEffect, useRef, useState, type ReactNode } from "react";
import { eventoDateInputValue, eventoDateNeedsOffset, eventoDateValue, eventoDuration, type EventoDateValue } from "@/lib/eventos/datetime";
import { ESTANQUES_PENDIENTES, mergeEstanqueChips } from "@/lib/eventos/estanque-chips";
import {
  EVENTO_LIMITS, EVENTO_TIPOS, parseEventoDateTime, type EventoFieldErrors, type EventoReferencia,
} from "@/lib/eventos/validation";
import type { EventoEditorSource, EventoOption } from "./evento-editor-types";
import { buttonSecondary, inputClass, inputControlClass, tipoTone } from "./evento-styles";

type Field = keyof EventoFieldErrors;
type ErrorProps = { name: Field; errors: EventoFieldErrors; help?: string };
const fieldId = (name: Field) => `evento-form-${name}`;
const errorId = (name: Field) => `${fieldId(name)}-error`;
const helpId = (name: Field) => `${fieldId(name)}-help`;
const describedBy = ({ name, errors, help }: ErrorProps) =>
  [help ? helpId(name) : "", errors[name] ? errorId(name) : ""].filter(Boolean).join(" ") || undefined;

function FieldLayout({ name, errors, label, required, help, children }: ErrorProps & {
  label: string; required?: boolean; children: ReactNode;
}) {
  return <div className="min-w-0">
    <label htmlFor={fieldId(name)} className="text-sm font-medium">{label}{required && <span className="ml-1 text-xs text-muted">(obligatorio)</span>}</label>
    {children}
    {help && <p id={helpId(name)} className="mt-1 text-xs text-muted">{help}</p>}
    {errors[name] && <p id={errorId(name)} className="mt-1 text-xs text-red-800">{errors[name]}</p>}
  </div>;
}

function useDateDraft(original?: EventoDateValue | null) {
  const [draft, setDraft] = useState<{ local: string; offset: string; captured?: EventoDateValue }>(() => ({
    local: original?.local ?? "", offset: "",
  }));
  const anchored = draft.captured ?? original;
  const serialized = draft.local ? eventoDateInputValue(draft.local, draft.offset, anchored) : "";
  return { draft, setDraft, anchored, serialized };
}

function EventoDateField({ name, label, errors, date, required, onDirty }: {
  name: "inicio" | "fin"; label: string; errors: EventoFieldErrors;
  date: ReturnType<typeof useDateDraft>; required?: boolean; onDirty: () => void;
}) {
  const { draft: { local, offset, captured }, setDraft, anchored, serialized } = date;
  const disclosure = useRef<HTMLDetailsElement>(null);
  const error = errors[name];
  const serverOffsetError = error?.includes("America/Santiago") && error.includes("offset");
  const actual = anchored && serialized === anchored.iso ? anchored.offset : undefined;
  const help = !required && name === "fin" ? "Déjalo vacío si el evento queda abierto." : "Fecha y hora de Santiago.";
  useEffect(() => {
    if (disclosure.current && (offset || captured || serverOffsetError || eventoDateNeedsOffset(local))) {
      disclosure.current.open = true;
    }
  }, [offset, captured, error, serverOffsetError, local]);
  return <div className="min-w-0 space-y-2">
    <FieldLayout name={name} errors={errors} label={label} required={required} help={help}>
      <div className="flex items-start gap-2">
        <input type="datetime-local" step="0.001" id={fieldId(name)} required={required} className={inputClass}
          value={local} onChange={(event) => setDraft({ local: event.target.value, offset: "" })}
          aria-invalid={!!error} aria-describedby={describedBy({ name, errors, help })} />
        <button type="button" className={`${buttonSecondary} mt-1.5 shrink-0 px-2.5!`}
          aria-label={`Usar ahora como ${label.toLowerCase()}`}
          onClick={() => {
            const now = eventoDateValue(new Date());
            setDraft({ local: now.local, offset: "", captured: now });
            if (disclosure.current) disclosure.current.open = true;
            onDirty();
          }}>Ahora</button>
      </div>
    </FieldLayout>
    <details ref={disclosure} className="rounded-md border border-border px-2.5 py-1.5 text-xs">
      <summary className="cursor-pointer font-medium text-accent focus-visible:outline-2 focus-visible:outline-accent">
        Offset de {name}{actual ? ` (${actual})` : " (opcional)"}
      </summary>
      <div className="max-w-xs py-2">
        <label htmlFor={`${fieldId(name)}-offset`} className="sr-only">Offset de {name}</label>
        <input id={`${fieldId(name)}-offset`} className={inputClass} value={offset} maxLength={6} autoComplete="off"
          spellCheck={false} placeholder={actual?.replace("UTC", "") || "-04:00"}
          onChange={(event) => { const value = event.target.value; setDraft((current) => ({ ...current, offset: value })); }}
          aria-invalid={!!serverOffsetError} aria-describedby={`${fieldId(name)}-offset-help${serverOffsetError ? ` ${errorId(name)}` : ""}`} />
        <p id={`${fieldId(name)}-offset-help`} className="mt-1 text-muted">
          Si la hora se repite o no existe en Santiago, indica ±HH:mm o Z.
          {actual && " Si lo dejas vacío, se conserva el instante indicado."}
        </p>
      </div>
    </details>
    <input type="hidden" name={name} value={serialized} />
  </div>;
}

function DateDuration({ inicio, fin, asOf }: { inicio: string; fin: string; asOf: number }) {
  const [clock, setClock] = useState(asOf);
  const parsedStart = parseEventoDateTime(inicio);
  const parsedEnd = fin ? parseEventoDateTime(fin) : undefined;
  const running = parsedStart.ok && !fin;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [running]);
  const duration = parsedStart.ok && (!parsedEnd || parsedEnd.ok)
    ? eventoDuration(parsedStart.value.getTime(), parsedEnd?.value.getTime() ?? null, clock) : null;
  return <p className="text-sm text-muted"><span className="font-medium text-foreground">Duración: </span>{duration ?? "—"}</p>;
}

export function EventoCloseFields({ inicio, errors, asOf, onDirty }: {
  inicio: EventoDateValue; errors: EventoFieldErrors; asOf: number; onDirty: () => void;
}) {
  const fin = useDateDraft();
  return <div className="space-y-3">
    <p className="text-sm text-muted">Registra cuándo terminó el evento. La hora debe ser posterior al inicio.</p>
    <EventoDateField name="fin" label="Fin del evento" date={fin} errors={errors} required onDirty={onDirty} />
    <DateDuration inicio={inicio.iso} fin={fin.serialized} asOf={asOf} />
  </div>;
}

function referenceOptions(active: EventoOption[], original: EventoOption | null | undefined) {
  if (!original || active.some(({ id }) => id === original.id)) return active;
  return [{ ...original, activo: false }, ...active];
}

function ReferenceField({ name, label, value, onChange, options, fallback, errors, required, disabled, help }: {
  name: EventoReferencia; label: string; value: string; onChange: (value: string) => void;
  options: EventoOption[]; fallback?: EventoOption; errors: EventoFieldErrors; required?: boolean; disabled?: boolean; help?: string;
}) {
  return <FieldLayout {...{ name, label, errors, required, help }}>
    <select id={fieldId(name)} name={name} value={value} onChange={(event) => onChange(event.target.value)}
      required={required} disabled={disabled} className={inputClass} aria-invalid={!!errors[name]}
      aria-describedby={describedBy({ name, errors, help })}>
      <option value="">{required ? "Selecciona una opción" : "Sin seleccionar"}</option>
      {value && !options.some(({ id }) => id === value) && <option value={value}>{fallback?.nombre ?? "Selección anterior"} (no disponible)</option>}
      {options.map(({ id, nombre, activo }) => <option key={id} value={id}>{nombre}{activo === false && " (inactivo)"}</option>)}
    </select>
  </FieldLayout>;
}

function EstanqueFields({ original, errors, onDirty }: { original: string[]; errors: EventoFieldErrors; onDirty: () => void }) {
  const [{ labels, pending }, setDraft] = useState({ labels: original, pending: "" });
  const input = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const { entries, error } = mergeEstanqueChips(labels, pending);
  const help = `Agrega con Enter, coma o punto y coma. Al pegar también puedes separar por líneas. Máximo ${EVENTO_LIMITS.estanques} etiquetas de ${EVENTO_LIMITS.estanque} caracteres.`;
  function commit(text: string) {
    if (!text) return;
    setDraft((current) => {
      const { additions, error } = mergeEstanqueChips(current.labels, text);
      return error ? { ...current, pending: text } : { labels: [...current.labels, ...additions], pending: "" };
    });
    onDirty();
  }

  return <FieldLayout name="estanques" errors={errors} label="Estanques" help={help}>
    <textarea id={fieldId("estanques")} ref={input} rows={1} value={pending} name={ESTANQUES_PENDIENTES}
      onChange={(event) => { const value = event.target.value; setDraft((current) => ({ ...current, pending: value })); }}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => { composing.current = false; }}
      onKeyDown={(event) => {
        const { key } = event;
        if ((key !== "Enter" && key !== "," && key !== ";") ||
          composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
        const { value, selectionStart, selectionEnd } = event.currentTarget;
        event.preventDefault();
        commit(key === "Enter" ? value : `${value.slice(0, selectionStart)}${key}${value.slice(selectionEnd)}`);
      }}
      onBlur={(event) => { if (!composing.current) commit(event.currentTarget.value); }}
      onPaste={(event) => {
        const text = event.clipboardData.getData("text/plain");
        if (!text || composing.current) return;
        const { value, selectionStart, selectionEnd } = event.currentTarget;
        event.preventDefault();
        commit(`${value.slice(0, selectionStart)}${text}${value.slice(selectionEnd)}`);
      }}
      className={`${inputClass} resize-y`} aria-invalid={!!errors.estanques || !!error}
      aria-describedby={`${describedBy({ name: "estanques", errors, help })}${error ? " evento-estanques-limite" : ""}`} />
    {error && <p id="evento-estanques-limite" className="mt-1 text-xs text-red-800">{error}</p>}
    {!!labels.length && <ul className="mt-2 flex flex-wrap gap-2" aria-label="Estanques agregados">
      {labels.map((label) => <li key={label} className="flex max-w-full items-center gap-1 rounded-full border border-border bg-background pl-2 text-xs">
        <span className="min-w-0 whitespace-pre-wrap wrap-anywhere">{label}</span>
        <button type="button" className="min-h-8 min-w-8 rounded-full font-semibold text-accent focus-visible:outline-2 focus-visible:outline-accent"
          aria-label={`Quitar estanque ${label}`}
          onClick={() => {
            setDraft((current) => ({ ...current, labels: current.labels.filter((item) => item !== label) }));
            input.current?.focus();
            onDirty();
          }}>×</button>
      </li>)}
    </ul>}
    <p className="mt-1 text-xs text-muted" aria-live="polite">{entries.length} {entries.length === 1 ? "estanque" : "estanques"} al guardar.</p>
    {labels.map((label) => <input key={label} type="hidden" name="estanques" value={label} />)}
  </FieldLayout>;
}

const referenceFields = [
  ["pisciculturaId", "Piscicultura"], ["categoriaId", "Categoría"], ["condicionId", "Condición"],
  ["areaId", "Área"], ["motivoId", "Motivo"], ["submotivoId", "Submotivo"], ["parametroId", "Parámetro"],
] as const;

type FullFormSource = Extract<EventoEditorSource, { mode: "nuevo" | "editar" }>;

function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return <fieldset className="min-w-0 space-y-3 rounded-lg border border-border px-3 pt-2 pb-3 sm:px-4">
    <legend className="px-1 text-sm font-semibold text-foreground">{title}</legend>
    {children}
  </fieldset>;
}

function TipoField({ tipo, onChange, historical, errors }: {
  tipo: string; onChange: (tipo: string) => void; historical: boolean; errors: EventoFieldErrors;
}) {
  const hasHint = historical && !tipo;
  const description = [hasHint && "evento-tipo-historico", errors.tipo && errorId("tipo")].filter(Boolean).join(" ") || undefined;
  return <fieldset className="min-w-0" aria-invalid={errors.tipo ? true : undefined} aria-describedby={description}>
    <legend className="text-sm font-medium">Tipo <span className="text-xs text-muted">(obligatorio)</span></legend>
    <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-md border border-border bg-background p-1">
      {EVENTO_TIPOS.map((item) => <label key={item} className="min-w-0 cursor-pointer">
        <input type="radio" name="tipo" value={item} checked={tipo === item} onChange={() => onChange(item)}
          required className="peer sr-only" aria-describedby={description} />
        <span className={`block rounded border px-0.5 py-1.5 text-center text-xs font-medium wrap-anywhere
          peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-accent
          ${tipo === item ? tipoTone[item] : "border-transparent text-foreground hover:bg-surface"}`}>
          {item}
        </span>
      </label>)}
    </div>
    {hasHint && <p id="evento-tipo-historico" className="mt-1 text-xs text-muted">Histórico sin tipo válido: selecciona un tipo.</p>}
    {errors.tipo && <p id={errorId("tipo")} className="mt-1 text-xs text-red-800">{errors.tipo}</p>}
  </fieldset>;
}

function OcurrenciasField({ value, set, errors, onDirty }: {
  value: string; set: (update: (current: string) => string) => void; errors: EventoFieldErrors; onDirty: () => void;
}) {
  const name = "ocurrencias";
  const max = EVENTO_LIMITS.ocurrencias;
  const numeric = /^\d+$/.test(value) ? Number(value) : undefined;
  const help = `Ingresa un entero entre 1 y ${max}.`;
  const invalid = !!errors.ocurrencias || (!!value && (numeric === undefined || numeric < 1 || numeric > max));
  function step(amount: -1 | 1) {
    set((current) => {
      const number = /^\d+$/.test(current) ? Number(current) : NaN;
      return String(Number.isNaN(number) ? 1 : Math.max(1, Math.min(max, number + amount)));
    });
    onDirty();
  }
  return <FieldLayout {...{ name, errors, help }} label="Ocurrencias" required>
    <div className="mt-1.5 flex min-w-0 items-stretch gap-1.5">
      <button type="button" className={`${buttonSecondary} px-2.5!`} aria-label="Disminuir ocurrencias"
        disabled={numeric === 1} onClick={() => step(-1)}>−</button>
      <input id={fieldId(name)} name={name} value={value} required inputMode="numeric" pattern="[0-9]+"
        onChange={(event) => { const next = event.target.value; set(() => next); }}
        className={`${inputControlClass} text-center tabular-nums`}
        aria-invalid={invalid} aria-describedby={describedBy({ name, errors, help })} />
      <button type="button" className={`${buttonSecondary} px-2.5!`} aria-label="Aumentar ocurrencias"
        disabled={numeric === max} onClick={() => step(1)}>+</button>
    </div>
  </FieldLayout>;
}

export function EventoFormFields({ opened, latest, errors, onDirty, asOf }: {
  opened: FullFormSource; latest: EventoEditorSource | null; errors: EventoFieldErrors; onDirty: () => void; asOf: number;
}) {
  const original = opened.mode === "editar" ? opened.event : null;
  const catalogs = latest?.mode === opened.mode ? latest.catalogs : opened.catalogs;
  const [refs, setRefs] = useState(() => Object.fromEntries(referenceFields.map(([name]) => [name, original?.references[name]?.id ?? ""])) as Record<EventoReferencia, string>);
  const [tipo, setTipo] = useState<string>(() => EVENTO_TIPOS.find((item) => item === original?.tipo) ?? "");
  const [personal, setPersonal] = useState(original?.personal ?? "");
  const [ocurrencias, setOcurrencias] = useState(String(original?.ocurrencias ?? 1));
  const [valor, setValor] = useState(original?.valor ?? "");
  const [observacion, setObservacion] = useState(original?.observacion ?? "");
  const inicio = useDateDraft(original?.inicio);
  const fin = useDateDraft(original?.fin);
  const parameter = [catalogs.parametroId, [original?.references.parametroId], opened.catalogs.parametroId]
    .flat().find((item) => item?.id === refs.parametroId);
  const valorHelp = `${parameter?.unidad ? `Unidad: ${parameter.unidad}. ` : ""}Requiere un parámetro; no se registra como medición rutinaria.`;
  function reference(name: EventoReferencia) {
    const label = referenceFields.find(([field]) => field === name)?.[1] ?? name;
    const merged = referenceOptions(catalogs[name], original?.references[name]);
    const options = name === "submotivoId" ? merged.filter(({ motivoId }) => motivoId === refs.motivoId) : merged;
    return <ReferenceField {...{ name, label, errors, options }} value={refs[name]} required={name === "pisciculturaId"}
      disabled={name === "submotivoId" && !refs.motivoId}
      help={name === "submotivoId" && !refs.motivoId ? "Selecciona un motivo para ver sus submotivos." : undefined}
      fallback={opened.catalogs[name].find(({ id }) => id === refs[name])}
      onChange={(value) => setRefs((current) => ({ ...current, [name]: value, ...(name === "motivoId" && value !== current.motivoId ? { submotivoId: "" } : {}) }))} />;
  }
  return <div className="grid gap-4">
    <FormSection title="1. Identificación y tiempo">
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <TipoField tipo={tipo} onChange={setTipo} historical={!!original} errors={errors} />
        {reference("pisciculturaId")}
        <EventoDateField name="inicio" label="Inicio" date={inicio} errors={errors} required onDirty={onDirty} />
        <EventoDateField name="fin" label="Fin" date={fin} errors={errors} onDirty={onDirty} />
      </div>
      <DateDuration inicio={inicio.serialized} fin={fin.serialized} asOf={asOf} />
    </FormSection>
    <FormSection title="2. Parámetro y ubicación">
      <div className="grid items-start gap-3 sm:grid-cols-3">
        {reference("parametroId")}
        {reference("condicionId")}
        <FieldLayout name="valor" label="Valor" errors={errors} help={valorHelp}>
          <input id={fieldId("valor")} name="valor" value={valor} onChange={(event) => setValor(event.target.value)}
            maxLength={EVENTO_LIMITS.valor} className={inputClass} aria-invalid={!!errors.valor}
            aria-describedby={describedBy({ name: "valor", errors, help: valorHelp })} />
        </FieldLayout>
      </div>
      <div className="grid items-start gap-3 sm:grid-cols-[1fr_2fr]">
        {reference("areaId")}
        <EstanqueFields original={original?.estanques ?? []} errors={errors} onDirty={onDirty} />
      </div>
    </FormSection>
    <FormSection title="3. Clasificación y registro">
      <div className="grid items-start gap-3 sm:grid-cols-3">
        {reference("categoriaId")}
        {reference("motivoId")}
        {reference("submotivoId")}
      </div>
      <div className="grid items-start gap-3 sm:grid-cols-[2fr_1fr]">
        <FieldLayout name="personal" label="Personal" errors={errors}>
          <input id={fieldId("personal")} name="personal" value={personal} onChange={(event) => setPersonal(event.target.value)}
            maxLength={EVENTO_LIMITS.personal} className={inputClass} aria-invalid={!!errors.personal}
            aria-describedby={describedBy({ name: "personal", errors })} />
        </FieldLayout>
        <OcurrenciasField value={ocurrencias} set={setOcurrencias} errors={errors} onDirty={onDirty} />
      </div>
    </FormSection>
    <FormSection title="4. Observación">
      <FieldLayout name="observacion" label="Observación" errors={errors}>
        <textarea id={fieldId("observacion")} name="observacion" rows={2} value={observacion} maxLength={EVENTO_LIMITS.observacion}
          onChange={(event) => setObservacion(event.target.value)} className={`${inputClass} resize-y`}
          aria-invalid={!!errors.observacion} aria-describedby={describedBy({ name: "observacion", errors })} />
      </FieldLayout>
    </FormSection>
  </div>;
}
