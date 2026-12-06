import { PageHeader } from "@/components/layout/page-header";
import { panelClass } from "@/components/estadisticas/presentation";
import { modules } from "@/lib/navigation";

export default function Loading() {
  return <>
    <PageHeader title={modules.estadisticas.title} description={modules.estadisticas.description} />
    <p role="status" className="sr-only">Cargando estadísticas operacionales…</p>
    <div aria-busy="true" aria-label="Estadísticas operacionales" role="region" className="space-y-4">
      <div aria-hidden="true" className="space-y-4 motion-safe:animate-pulse">
        <div className={`${panelClass} space-y-4`}>
          <div className="h-7 w-4/5 max-w-sm rounded-full bg-background" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }, (_, index) => <div key={index} className="h-10 rounded-md bg-background" />)}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => <div key={index} className={`${panelClass} space-y-3`}>
            <div className="h-4 w-3/4 rounded bg-background" />
            <div className="h-8 w-1/2 rounded bg-background" />
          </div>)}
        </div>
        <div className={panelClass}><div className="h-56 rounded-md bg-background" /></div>
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1].map((index) => <div key={index} className={panelClass}><div className="h-52 rounded-md bg-background" /></div>)}
        </div>
      </div>
    </div>
  </>;
}
