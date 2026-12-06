export default function Loading() {
  return <section className="space-y-4" aria-busy="true" aria-label="Bitácora">
    <h1 className="text-2xl font-bold">Bitácora</h1>
    <p role="status" className="text-sm text-muted">Cargando bitácora…</p>
    <div aria-hidden="true" className="space-y-4 motion-safe:animate-pulse">
      <div className="h-20 rounded-xl border border-border bg-surface" />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        {[0, 1, 2].map((posicion) => <div key={posicion} className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <div className="h-8 rounded bg-accent-soft" />
          <div className="h-28 rounded bg-background" />
          <div className="h-40 rounded bg-background" />
        </div>)}
      </div>
    </div>
  </section>;
}
