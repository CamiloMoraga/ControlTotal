import { PageHeader } from "@/components/layout/page-header";
import { modules } from "@/lib/navigation";

export default function Loading() {
  return <>
    <PageHeader title={modules.historico.title} description="Consulta de eventos, incidencias de cámaras, bitácoras y reportes operacionales." />
    <p role="status" className="sr-only">Cargando histórico operacional…</p>
    <div role="region" aria-label="Histórico operacional" aria-busy="true">
      <div aria-hidden="true" className="space-y-4 motion-safe:animate-pulse">
        <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-surface p-2 sm:grid-cols-4">
          {[1, 2, 3, 4].map((n) => <div key={n} className="h-10 rounded-md bg-background" />)}
        </div>
        <div className="space-y-4 rounded-lg border border-border bg-surface p-4 sm:p-5">
          <div className="h-5 w-36 rounded bg-background" />
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[1, 2, 3, 4].map((n) => <div key={n} className="h-10 rounded-md bg-background" />)}
          </div>
          <div className="h-9 w-40 rounded-md bg-background" />
        </div>
        <div className="divide-y divide-border rounded-lg border border-border bg-surface">
          {[1, 2, 3, 4].map((n) => <div key={n} className="grid grid-cols-2 gap-4 px-4 py-4 sm:grid-cols-4">
            {[1, 2, 3, 4].map((col) => <div key={col} className="h-5 rounded bg-background" />)}
          </div>)}
        </div>
      </div>
    </div>
  </>;
}
