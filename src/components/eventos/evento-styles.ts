export const inputControlClass = "w-full min-w-0 rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30";
export const inputClass = `mt-1.5 ${inputControlClass}`;
export const buttonPrimary = "rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60";
export const buttonSecondary = "rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60";
export const buttonDestructive = "rounded-md bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-red-800 disabled:cursor-not-allowed disabled:opacity-60";
export const buttonDestructiveLink = "rounded-md border border-red-200 bg-surface px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-red-800";
export const alertClass = "rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800";

export const eventLabelClass = "text-[11px] font-medium uppercase tracking-wide text-muted";

export const tipoTone = {
  Alarma: "border-red-200 bg-red-50 text-red-900",
  Falla: "border-amber-200 bg-amber-50 text-amber-900",
  Incidencia: "border-sky-200 bg-sky-50 text-sky-900",
} as const;

export const neutralTone = "border-border bg-background text-foreground";
