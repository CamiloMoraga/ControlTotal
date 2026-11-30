import { randomUUID } from "node:crypto";
import dynamic from "next/dynamic";
import { PageHeader } from "@/components/layout/page-header";
import { parseParametrosSearch, type ParametrosSearch } from "@/components/parametros/ruta";
import { requireAuthorizedUser } from "@/lib/auth";
import { parametrosNavigation } from "@/lib/navigation";
import type { JornadaRead } from "@/components/parametros/modelo";

export const metadata = { title: `${parametrosNavigation[0].title} | Control Total` };

const RegistroDiario = dynamic(() => import("@/components/parametros/registro-diario").then((mod) => mod.RegistroDiario), {
  loading: () => <p role="status" className="text-sm text-muted">Cargando registro diario…</p>,
});

async function readJornada(fecha: string): Promise<JornadaRead> {
  // Identifica una lectura nueva, aun si la jornada no cambió (o sigue sin existir).
  const id = randomUUID();
  try {
    const { prisma } = await import("@/lib/prisma");
    const { getJornadaParametros } = await import("@/lib/parametros-rutina/queries");
    const result = await getJornadaParametros(prisma, fecha);
    return result.ok ? { id, dia: result.data } : { id, error: result.message };
  } catch {
    return { id, error: "No se pudieron consultar los parámetros rutinarios." };
  }
}

export default async function Page({ searchParams }: { searchParams: Promise<ParametrosSearch> }) {
  await requireAuthorizedUser();
  const search = parseParametrosSearch(await searchParams);
  const lectura = await readJornada(search.fecha);
  return <>
    <PageHeader title="Registro diario de parámetros" description="Toma rutinaria exclusiva de Santa Juana. Los horarios corresponden a la hora civil de Santiago." />
    <RegistroDiario search={search} lectura={lectura} />
  </>;
}
