import { redirect } from "next/navigation";
import { requireAuthorizedUser } from "@/lib/auth";
import { fechaReporteValida, reporteHref } from "@/lib/reportes/presentation";

export default async function Page({ searchParams }: { searchParams: Promise<{ fecha?: string | string[] }> }) {
  await requireAuthorizedUser();
  const { fecha } = await searchParams;
  redirect(reporteHref(fechaReporteValida(fecha) ? fecha : undefined));
}
