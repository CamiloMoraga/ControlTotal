import { FichaCrianza, type FichaSemanalVista } from "@/components/parametros/ficha-crianza";
import { parametrosExplicitosValidos, type ParametrosSearch } from "@/components/parametros/ruta";
import { requireAuthorizedUser } from "@/lib/auth";
import { parametrosNavigation } from "@/lib/navigation";
import { SANTIAGO_ZONE } from "@/lib/parametros-rutina/constants";
import { hoySantiago } from "@/lib/parametros-rutina/dates";

export const metadata = { title: `${parametrosNavigation[1].title} | Control Total` };

const horaSantiago = new Intl.DateTimeFormat("es-CL", {
  timeZone: SANTIAGO_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23", numberingSystem: "latn",
});

async function leerFicha(fecha: string): Promise<FichaSemanalVista | null> {
  try {
    const { prisma } = await import("@/lib/prisma");
    const { getFichaCrianzaSemanal } = await import("@/lib/parametros-rutina/queries");
    const result = await getFichaCrianzaSemanal(prisma, fecha);
    if (!result.ok) return null;
    const { centro, lunes, domingo, anterior, siguiente, dias, sistemas, catalogo, codigosFaltantes } = result.data;
    // Fechas civiles y decimales ya serializados por la consulta; no se envía el ID del centro.
    return { centroActivo: centro.activa, lunes, domingo, anterior, siguiente, dias, sistemas, catalogo, codigosFaltantes };
  } catch {
    return null;
  }
}

export default async function Page({ searchParams }: { searchParams: Promise<ParametrosSearch> }) {
  await requireAuthorizedUser();
  const raw = await searchParams;
  const explicitos = parametrosExplicitosValidos(raw);
  const instante = new Date();
  const hoy = hoySantiago(instante);
  const fecha = explicitos.fecha ?? hoy;
  const ficha = await leerFicha(fecha);

  return <FichaCrianza
    ficha={ficha}
    fecha={fecha}
    hoy={hoy}
    sistema={explicitos.sistema}
    fechaInvalida={raw.fecha !== undefined && explicitos.fecha === undefined}
    emision={{ iso: instante.toISOString(), hora: horaSantiago.format(instante) }}
  />;
}
