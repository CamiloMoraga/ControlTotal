import { parseEventoDateTime } from "./validation";

const santiago = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Santiago", calendar: "gregory", numberingSystem: "latn",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  second: "2-digit", fractionalSecondDigits: 3, hourCycle: "h23", timeZoneName: "longOffset",
});

export function eventoDateValue(date: Date) {
  const parts = Object.fromEntries(santiago.formatToParts(date).map(({ type, value }) => [type, value]));
  return {
    iso: date.toISOString(),
    local: `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.${parts.fractionalSecond}`,
    offset: parts.timeZoneName.replace(/^GMT/, "UTC"),
  };
}

export type EventoDateValue = ReturnType<typeof eventoDateValue>;

function normalizeWall(local: string) {
  const parts = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(local);
  return parts ? `${parts[1]}:${parts[2] ?? "00"}.${(parts[3] ?? "").padEnd(3, "0")}` : local;
}

export function eventoDateInputValue(local: string, explicitOffset: string, original?: EventoDateValue | null) {
  const offset = explicitOffset.trim();
  if (original && local && !offset && normalizeWall(local) === original.local) return original.iso;
  return `${local}${offset}`;
}

export function eventoDateLabel(value: EventoDateValue) {
  return `${value.local.replace("T", " ")} ${value.offset}`;
}

export function eventoDateNeedsOffset(local: string) {
  // An otherwise valid wall clock with no unique Chilean instant is a DST issue.
  return !!local && parseEventoDateTime(`${local}Z`).ok && !parseEventoDateTime(local).ok;
}

export function eventoDuration(inicio: number, fin: number | null, asOf: number): string | null {
  if (fin !== null && fin <= inicio) return null;
  const seconds = Math.floor(Math.max(0, (fin ?? asOf) - inicio) / 1000);
  const units = [[86_400, "d"], [3_600, "h"], [60, "min"], [1, "s"]] as const;
  let remaining = seconds;
  const parts: string[] = [];
  for (const [size, unit] of units) {
    const value = Math.floor(remaining / size);
    if (value) parts.push(`${value} ${unit}`);
    remaining %= size;
  }
  const elapsed = parts.join(" ") || (fin === null && asOf <= inicio ? "0 s" : "< 1 s");
  return fin === null ? `En curso · ${elapsed}` : elapsed;
}
