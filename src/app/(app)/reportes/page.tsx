import { randomUUID } from "node:crypto";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ReporteEditor } from "@/components/reportes/reporte-editor";
import { requireAuthorizedUser } from "@/lib/auth";
import { fechaReporteValida, reporteHref } from "@/lib/reportes/presentation";
import { getReporteDiarioConsolidado } from "@/lib/reportes/queries";
import { resolveDefaultFechaCierreSantiago } from "@/lib/reportes/window";

export const metadata = { title: "Reporte Control Total" };

async function Lectura({ fecha, fechaInvalida }: { fecha: string; fechaInvalida: boolean }) {
  const id = randomUUID();
  const data = await import("@/lib/prisma")
    .then(({ prisma }) => getReporteDiarioConsolidado(prisma, fecha))
    .catch(() => null);
  return <ReporteEditor key={fecha} lectura={{ id, data }} fecha={fecha} fechaInvalida={fechaInvalida} />;
}

export default async function Page({ searchParams }: {
  searchParams: Promise<{ fecha?: string | string[]; fechaInvalida?: string | string[] }>;
}) {
  await requireAuthorizedUser();
  const { fecha, fechaInvalida } = await searchParams;
  // Fija el día editado en la URL: un refresh después de las 07:30 no debe cambiar el destino.
  if (fecha === undefined) redirect(reporteHref(resolveDefaultFechaCierreSantiago()));
  if (!fechaReporteValida(fecha)) redirect(`${reporteHref(resolveDefaultFechaCierreSantiago())}&fechaInvalida=1`);
  return <Suspense fallback={<p role="status">Cargando reporte…</p>}>
    <Lectura fecha={fecha} fechaInvalida={fechaInvalida === "1"} />
  </Suspense>;
}
