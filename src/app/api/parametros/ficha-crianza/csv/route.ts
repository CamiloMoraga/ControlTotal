import type { NextRequest } from "next/server";
import { getAuthorization } from "@/lib/auth";
import { fechaCivil, hoySantiago } from "@/lib/parametros-rutina/dates";
import { serializarFichaCrianzaCsv } from "@/lib/parametros-rutina/export-csv";
import { validateFecha } from "@/lib/parametros-rutina/validation";

const sinCache = { "Cache-Control": "no-store" };

function errorJson(status: number, error: string) {
  return Response.json({ error }, { status, headers: sinCache });
}

function noDisponible() {
  return errorJson(503, "La exportación no está disponible.");
}

export async function GET(request: NextRequest) {
  try {
    const authorization = await getAuthorization();
    if (authorization.status === "session") return errorJson(401, "Se requiere una sesión válida.");
    if (authorization.status === "denied") return errorJson(403, "Acceso no autorizado.");
    if (authorization.status !== "authorized") return noDisponible();

    const fechas = request.nextUrl.searchParams.getAll("fecha");
    const emision = new Date();
    const fecha = validateFecha(fechas.length > 1 ? fechas : (fechas[0] ?? hoySantiago(emision)));
    if (!fecha.ok) return errorJson(400, fecha.message);

    const { prisma } = await import("@/lib/prisma");
    const { getFichaCrianzaSemanal } = await import("@/lib/parametros-rutina/queries");
    const ficha = await getFichaCrianzaSemanal(prisma, fechaCivil(fecha.data));
    if (!ficha.ok) {
      if (ficha.code === "NOT_FOUND") return errorJson(404, "La Ficha de Crianza no está disponible.");
      return noDisponible();
    }

    return new Response(serializarFichaCrianzaCsv(ficha.data, emision), {
      headers: {
        ...sinCache,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="ficha-crianza-santa-juana-${ficha.data.lunes}.csv"`,
      },
    });
  } catch {
    return noDisponible();
  }
}
