export default function Loading() {
  return <div role="status" aria-label="Cargando eventos" className="space-y-5">
    <span className="sr-only">Cargando eventos…</span>
    <div className="h-8 w-56 rounded-md bg-border motion-safe:animate-pulse" />
    <div className="h-40 rounded-lg border border-border bg-surface motion-safe:animate-pulse" />
    <div className="h-72 rounded-lg border border-border bg-surface motion-safe:animate-pulse" />
  </div>;
}
