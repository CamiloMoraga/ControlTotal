import { randomUUID } from "node:crypto";
import { BitacoraEditor } from "@/components/bitacora/bitacora-editor";
import { requireAuthorizedUser } from "@/lib/auth";
import { esFechaCivil } from "@/lib/bitacora/dates";
import { getBitacoraDia } from "@/lib/bitacora/queries";
import { modules } from "@/lib/navigation";

export const metadata = { title: modules.bitacora.title };

export default async function Page({ searchParams }: {
  searchParams: Promise<{ fecha?: string | string[] }>;
}) {
  await requireAuthorizedUser();
  const { fecha } = await searchParams;
  const explicita = esFechaCivil(fecha) ? fecha : null;
  const fechaInvalida = fecha !== undefined && fecha !== "" && !explicita;
  const dia = await import("@/lib/prisma")
    .then(({ prisma }) => explicita ? getBitacoraDia(prisma, explicita) : getBitacoraDia(prisma))
    .catch(() => null);

  return <BitacoraEditor lectura={{ id: randomUUID(), dia, explicita, fechaInvalida }} />;
}
