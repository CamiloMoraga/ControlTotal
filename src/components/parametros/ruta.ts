import { parametrosNavigation } from "@/lib/navigation";
import { SISTEMAS, type Sistema } from "@/lib/parametros-rutina/constants";
import { fechaCivil, hoySantiago, parseFechaCivil } from "@/lib/parametros-rutina/dates";

export type ParametrosSearch = Record<string, string | string[] | undefined>;

export function leerParametrosUrl(search: Pick<URLSearchParams, "getAll">): ParametrosSearch {
  const uno = (clave: string) => {
    const valores = search.getAll(clave);
    return valores.length > 1 ? valores : valores[0];
  };
  return { fecha: uno("fecha"), sistema: uno("sistema") };
}

export function parametrosExplicitosValidos(search: ParametrosSearch) {
  return {
    fecha: typeof search.fecha === "string" && parseFechaCivil(search.fecha) ? search.fecha : undefined,
    sistema: SISTEMAS.find((sistema) => sistema === search.sistema),
  };
}

export function parseParametrosSearch(search: ParametrosSearch, hoy = hoySantiago()) {
  const { fecha, sistema } = parametrosExplicitosValidos(search);
  return {
    hoy, fecha: fecha ?? hoy, sistema: sistema ?? "HATCHERY" as const,
    fechaInvalida: search.fecha !== undefined && !fecha,
    sistemaInvalido: search.sistema !== undefined && !sistema,
  };
}

export function desplazarFecha(fecha: string, dias: -1 | 1): string | null {
  const civil = parseFechaCivil(fecha);
  if (!civil) return null;
  civil.setUTCDate(civil.getUTCDate() + dias);
  const next = fechaCivil(civil);
  return parseFechaCivil(next) ? next : null;
}

function parametrosHref(ruta: string, fecha: string, sistema?: Sistema) {
  const query = new URLSearchParams({ fecha });
  if (sistema !== undefined) query.set("sistema", sistema);
  return `${ruta}?${query}`;
}

export function registroHref(fecha: string, sistema?: Sistema) {
  return parametrosHref(parametrosNavigation[0].href, fecha, sistema);
}

export function fichaHref(fecha: string, sistema?: Sistema) {
  return parametrosHref(parametrosNavigation[1].href, fecha, sistema);
}
