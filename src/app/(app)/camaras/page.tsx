import { MonitorCamaras } from "@/components/camaras/monitor-camaras";
import { requireAuthorizedUser } from "@/lib/auth";
import { modules } from "@/lib/navigation";

export const metadata = { title: `${modules.camaras.title} | Control Total` };

export default async function Page() {
  await requireAuthorizedUser();
  const snapshot = await cargarMonitor();
  if (!snapshot) {
    return <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Reporte de Cámaras</h1>
      <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
        No se pudo cargar el monitor. Recarga la página para volver a consultar.
      </p>
    </section>;
  }
  return <MonitorCamaras snapshot={snapshot} serverNowIso={new Date().toISOString()} />;
}

async function cargarMonitor() {
  try {
    const { prisma } = await import("@/lib/prisma");
    const { getMonitorCamaras } = await import("@/lib/camaras/queries");
    return await getMonitorCamaras(prisma);
  } catch {
    return null;
  }
}
