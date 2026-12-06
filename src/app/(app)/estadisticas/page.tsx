import Link from "next/link";
import { EstadisticasDashboard } from "@/components/estadisticas/dashboard";
import { fieldLabels } from "@/components/estadisticas/presentation";
import { alertClass, buttonSecondary } from "@/components/eventos/evento-styles";
import { PageHeader } from "@/components/layout/page-header";
import { requireAuthorizedUser } from "@/lib/auth";
import { getEstadisticasOperacionales } from "@/lib/estadisticas/queries";
import { modules } from "@/lib/navigation";

export const metadata = { title: `${modules.estadisticas.title} | Control Total` };

export default async function Page(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAuthorizedUser();
  const params = await props.searchParams;
  // No mostrar datos de conexión ni detalles de infraestructura.
  const result = await import("@/lib/prisma")
    .then(({ prisma }) => getEstadisticasOperacionales(prisma, params))
    .catch(() => null);

  return <>
    <PageHeader title={modules.estadisticas.title} description={modules.estadisticas.description} />
    {!result ? <div className={alertClass} role="alert">
      No se pudieron cargar las estadísticas. <a href="" className="font-semibold underline">Reintentar</a>.
    </div> : !result.ok ? <section className={alertClass} aria-labelledby="estadisticas-error">
      <div role="alert">
        <h2 id="estadisticas-error" className="font-semibold">Revisa los filtros de estadísticas</h2>
        <ul className="mt-1 list-disc pl-5">
          {(Object.keys(fieldLabels) as (keyof typeof fieldLabels)[]).map((campo) =>
            result.errors[campo] && <li key={campo}>{fieldLabels[campo]}: {result.errors[campo]}</li>)}
        </ul>
      </div>
      <Link href="/estadisticas" prefetch={false} className={`mt-3 inline-block ${buttonSecondary}`}>Últimos 7 días</Link>
    </section> : <EstadisticasDashboard data={result}
      appliedUrlKey={JSON.stringify(Object.keys(fieldLabels).filter((campo) => campo !== "form").map((campo) => params[campo]))} />}
  </>;
}
