import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { buttonSecondary } from "@/components/eventos/evento-styles";
import { parseParametrosSearch, registroHref, type ParametrosSearch } from "@/components/parametros/ruta";
import { requireAuthorizedUser } from "@/lib/auth";
import { parametrosNavigation } from "@/lib/navigation";

export const metadata = { title: `${parametrosNavigation[1].title} | Control Total` };

export default async function Page({ searchParams }: { searchParams: Promise<ParametrosSearch> }) {
  await requireAuthorizedUser();
  const { fecha, sistema } = parseParametrosSearch(await searchParams);
  return <>
    <PageHeader title="Ficha de Crianza" description="Resumen semanal derivado del registro diario de parámetros de Santa Juana." />
    <section className="rounded-lg border border-border bg-surface p-5">
      <h2 className="text-base font-semibold">Vista semanal pendiente</h2>
      <p className="mt-2 mb-4 text-sm text-muted">El bloque 4.4.3 incorporará la consulta semanal. Fecha de referencia: {fecha}.</p>
      <Link href={registroHref(fecha, sistema)} className={`inline-block ${buttonSecondary}`}>Volver al registro diario</Link>
    </section>
  </>;
}
