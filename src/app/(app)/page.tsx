import { Suspense } from "react";
import { InicioHeader } from "@/components/inicio/inicio-header";
import { ResumenInicioView } from "@/components/inicio/resumen-inicio";
import { requireAuthorizedUser } from "@/lib/auth";
import { getResumenInicio } from "@/lib/inicio/queries";
import { modules } from "@/lib/navigation";

async function LecturaInicio() {
  // Captura fallos del cliente y de la consulta, no la redirección de autorización.
  const resumen = await import("@/lib/prisma")
    .then(({ prisma }) => getResumenInicio(prisma))
    .catch(() => null);

  return (
    <>
      <InicioHeader hoy={resumen?.hoyStr} />
      {resumen ? <ResumenInicioView resumen={resumen} /> : (
        <section className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900"
          aria-labelledby="inicio-no-disponible">
          <h2 id="inicio-no-disponible" className="font-semibold">No se pudo cargar el resumen de Inicio</h2>
          <p className="mt-1">Intenta nuevamente en unos momentos.</p>
          <a href={modules.inicio.href} className="mt-3 inline-block font-semibold underline underline-offset-4">
            Recargar Inicio
          </a>
        </section>
      )}
    </>
  );
}

export default async function HomePage() {
  await requireAuthorizedUser();

  return (
    <Suspense fallback={
      <>
        <InicioHeader />
        <p role="status" className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">
          Cargando resumen de Inicio…
        </p>
      </>
    }>
      <LecturaInicio />
    </Suspense>
  );
}
