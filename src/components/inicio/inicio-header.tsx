import Link from "next/link";
import { fechaCivilToPrisma, formatFechaCivil } from "@/lib/bitacora/dates";
import { modules, parametrosNavigation } from "@/lib/navigation";

const diaSemana = new Intl.DateTimeFormat("es-CL", { weekday: "long", timeZone: "UTC" });
const ficha = parametrosNavigation[1];

export function InicioHeader({ hoy }: { hoy?: string }) {
  const dia = hoy ? diaSemana.format(fechaCivilToPrisma(hoy)) : null;

  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{modules.inicio.title}</h1>
        {hoy && dia && (
          <p className="mt-1 text-sm text-muted">
            <time dateTime={hoy}>{dia.charAt(0).toLocaleUpperCase("es-CL") + dia.slice(1)} {formatFechaCivil(hoy)}</time>
          </p>
        )}
      </div>
      <nav aria-label="Accesos rápidos" className="flex flex-wrap gap-2">
        {[
          { href: modules.estadisticas.href, label: modules.estadisticas.title },
          { href: modules.historico.href, label: modules.historico.title },
          ficha,
        ].map(({ href, label }) => (
          <Link key={href} href={href} prefetch={false}
            className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium text-foreground hover:border-accent hover:text-accent">
            {label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
