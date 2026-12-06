import Link from "next/link";
import { alertClass, buttonSecondary } from "@/components/eventos/evento-styles";
import { HistoricoView } from "@/components/historico/historico-view";
import { filterLabels, searchForTab } from "@/components/historico/presentation";
import { PageHeader } from "@/components/layout/page-header";
import { requireAuthorizedUser } from "@/lib/auth";
import { getHistorico } from "@/lib/historico/queries";
import { historicoHref, parseHistoricoSearch, type HistoricoErrores } from "@/lib/historico/search";
import { modules } from "@/lib/navigation";

export const metadata = { title: `${modules.historico.title} | Control Total` };

function FiltrosInvalidos({ errors }: { errors: HistoricoErrores }) {
  return <section className={alertClass} aria-labelledby="historico-error">
    <div role="alert">
      <h2 id="historico-error" className="font-semibold">Revisa los filtros de Histórico</h2>
      <ul className="mt-1 list-disc pl-5">
        {(Object.keys(filterLabels) as (keyof HistoricoErrores)[]).map((campo) =>
          errors[campo] && <li key={campo}>{filterLabels[campo]}: {errors[campo]}</li>)}
      </ul>
    </div>
    <Link href="/historico" prefetch={false} className={`mt-3 inline-block ${buttonSecondary}`}>Últimos 30 días</Link>
  </section>;
}

export default async function Page(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAuthorizedUser();
  const params = await props.searchParams;
  const now = new Date();
  const parsed = parseHistoricoSearch(params, now);
  // Pasar la entrada original al servicio, incluidos los valores repetidos.
  // La inicialización de Prisma también puede fallar antes de entrar al servicio.
  const result = parsed.ok ? await import("@/lib/prisma")
    .then(({ prisma }) => getHistorico(prisma, params, now))
    .catch(() => null) : null;

  return <>
    <PageHeader title={modules.historico.title} description="Consulta de eventos, incidencias de cámaras, bitácoras y reportes operacionales." />
    {!parsed.ok ? <FiltrosInvalidos errors={parsed.errors} />
      : result?.ok ? <HistoricoView data={result} />
      : result && !("code" in result) ? <FiltrosInvalidos errors={result.errors} />
      : <section className={alertClass} aria-labelledby="historico-no-disponible">
        <div role="alert">
          <h2 id="historico-no-disponible" className="font-semibold">No se pudo consultar el histórico</h2>
          <p>Intenta nuevamente en unos momentos.</p>
        </div>
        <a href={historicoHref(searchForTab(parsed.data, parsed.data.tab))}
          className={`mt-3 inline-block ${buttonSecondary}`}>Reintentar</a>
      </section>}
  </>;
}
