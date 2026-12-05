import type { ReporteDetalleField, ReporteResponsables } from "./constants";
import type { ReporteLectura } from "./presentation";
import type { ReporteDiarioConsolidado } from "./queries";
import type { ReporteCabeceraInput, ReporteDetalleInput, ReporteField } from "./validation";
import type { ReporteActionResult } from "@/app/(app)/reportes/actions";
import type { ReporteCabeceraWriteResult, ReporteDetalleWriteResult } from "./writes";

type CabeceraEdicion = { campo: "horaInicio" | "horaFin"; valor: string } |
  { campo: "responsables"; slot: 0 | 1 | 2; valor: string };
export type ReporteEdicion = CabeceraEdicion | {
  centro: string; campo: ReporteDetalleField; valor: string;
};
type Borrador = { edicion: ReporteEdicion; listo: boolean };
// La cola prepara datos de transporte; la acción valida los nombres de la tupla.
type CabeceraEntrada = Omit<ReporteCabeceraInput, "patch"> & {
  patch: Omit<ReporteCabeceraInput["patch"], "responsables"> & { responsables?: ReporteResponsables };
};
type Plan = {
  entrada: CabeceraEntrada | ReporteDetalleInput;
  borradores: [string, Borrador][];
};
type Fallo = {
  tipo: "reintento" | "incierto" | "conflicto" | "refresco" | "revision";
  mensaje: string;
  plan?: Plan;
  campo?: ReporteField;
};
type Guardar = (input: Plan["entrada"]) => Promise<
  ReporteActionResult<ReporteCabeceraWriteResult> | ReporteActionResult<ReporteDetalleWriteResult>
>;
type Refrescar = () => Promise<ReporteLectura | null>;
type Estado = {
  data: ReporteDiarioConsolidado | null;
  borradores: ReadonlyMap<string, Borrador>;
  guardando: boolean;
  refrescando: boolean;
  fallo?: Fallo;
  guardado?: string;
};

function destino(edicion: ReporteEdicion) {
  return "centro" in edicion ? edicion.centro : "cabecera";
}

export function claveReporteEdicion(edicion: ReporteEdicion) {
  return `${destino(edicion)}:${edicion.campo}${"slot" in edicion ? `:${edicion.slot}` : ""}`;
}

export function valorConfirmado(data: ReporteDiarioConsolidado, edicion: ReporteEdicion) {
  if ("centro" in edicion) return data.pisciculturas.find(({ pisciculturaId }) => pisciculturaId === edicion.centro)?.[edicion.campo] ?? "";
  if (edicion.campo === "responsables") return data.cabecera.responsables[edicion.slot];
  return data.cabecera[edicion.campo];
}

export function valorBorrador(estado: Estado, edicion: ReporteEdicion) {
  return estado.borradores.get(claveReporteEdicion(edicion))?.edicion.valor ??
    (estado.data ? valorConfirmado(estado.data, edicion) : "");
}

function prepararPlan(data: ReporteDiarioConsolidado, borradores: Estado["borradores"]): Plan | undefined {
  const listos = [...borradores].filter(([, item]) => item.listo);
  const primera = listos[0]?.[1].edicion;
  if (!primera) return undefined;
  const grupo = listos.filter(([, item]) => destino(item.edicion) === destino(primera));
  const base = { fechaEmision: data.cabecera.fechaEmision, expectedUpdatedAt: data.cabecera.updatedAt };
  if ("centro" in primera) {
    const patch: ReporteDetalleInput["patch"] = {};
    for (const [, { edicion }] of grupo) {
      if ("centro" in edicion) patch[edicion.campo] = edicion.valor.trim() || null;
    }
    return { entrada: { ...base, pisciculturaId: primera.centro, patch }, borradores: grupo };
  }
  const patch: CabeceraEntrada["patch"] = {};
  for (const [, { edicion }] of grupo) {
    if ("centro" in edicion) continue;
    if (edicion.campo === "responsables") {
      const [tarde, noche, encargado] = data.cabecera.responsables;
      const responsables: ReporteResponsables = patch.responsables ?? [tarde.trim(), noche.trim(), encargado.trim()];
      responsables[edicion.slot] = edicion.valor;
      patch.responsables = responsables;
    } else patch[edicion.campo] = edicion.valor;
  }
  return { entrada: { ...base, patch }, borradores: grupo };
}

// Una respuesta perdida no demuestra autoría. Solo se reconoce que todos los
// valores ya coinciden en la lectura fresca (incluidos NULL y la tupla completa).
export function reporteCoincideConEnvio(data: ReporteDiarioConsolidado, input: Plan["entrada"]) {
  if (data.cabecera.fechaEmision !== input.fechaEmision || !data.cabecera.existeEnBd) return false;
  if ("pisciculturaId" in input) {
    const centro = data.pisciculturas.find(({ pisciculturaId }) => pisciculturaId === input.pisciculturaId);
    if (!centro?.id) return false;
    return Object.entries(input.patch).every(([campo, valor]) => centro[campo as ReporteDetalleField] === valor);
  }
  const { horaInicio, horaFin, responsables } = input.patch;
  return (horaInicio === undefined || data.cabecera.horaInicio === horaInicio) &&
    (horaFin === undefined || data.cabecera.horaFin === horaFin) &&
    (responsables === undefined || responsables.every((nombre, i) => data.cabecera.responsables[i].trim() === nombre));
}

function revisionAceptable(actual: ReporteDiarioConsolidado | null, nueva: ReporteDiarioConsolidado) {
  const revision = actual?.cabecera.updatedAt;
  return !revision || (nueva.cabecera.updatedAt !== null && nueva.cabecera.updatedAt >= revision);
}

const mensajeIncierto = "No se pudo confirmar el guardado. Consulta la revisión vigente antes de reintentar.";
const mensajeRevision = "Se cargó otra revisión. Compara tus borradores con los valores vigentes antes de aplicarlos.";

export function crearColaReporte(
  fecha: string, inicial: ReporteLectura, guardar: Guardar, refrescoInicial?: Refrescar,
) {
  let refrescar = refrescoInicial;
  let estado: Estado = { data: inicial.data, borradores: new Map(), guardando: false, refrescando: false };
  let proceso: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  const vistas = new Set([inicial.id]);

  function publicar(cambios: Partial<Estado>) {
    estado = { ...estado, ...cambios };
    listeners.forEach((listener) => listener());
  }

  function observar(lectura: ReporteLectura) {
    if (vistas.has(lectura.id)) return;
    vistas.add(lectura.id);
    // Los datos que llegan con una acción de Next no adjudican su resultado,
    // ni autorizan un rebase sobre una revisión concurrente.
    if (!estado.guardando && !estado.refrescando && !estado.fallo && !estado.borradores.size &&
        lectura.data?.cabecera.fechaEmision === fecha && revisionAceptable(estado.data, lectura.data)) {
      publicar({ data: lectura.data });
    }
  }

  function consumir(plan: Plan) {
    const borradores = new Map(estado.borradores);
    for (const [clave, enviado] of plan.borradores) {
      if (borradores.get(clave)?.edicion === enviado.edicion) borradores.delete(clave);
    }
    return borradores;
  }

  async function cargar() {
    publicar({ refrescando: true });
    let lectura: ReporteLectura | null;
    try {
      lectura = await refrescar?.() ?? null;
    } catch {
      lectura = null;
    }
    const nueva = lectura?.data;
    if (!lectura || vistas.has(lectura.id) || !nueva || nueva.cabecera.fechaEmision !== fecha ||
        !revisionAceptable(estado.data, nueva)) return null;
    vistas.add(lectura.id);
    return nueva;
  }

  async function recargar() {
    if (estado.refrescando || estado.guardando) return;
    const fallo = estado.fallo;
    const previa = estado.data?.cabecera.updatedAt ?? null;
    const data = await cargar();
    if (!data) {
      publicar({ refrescando: false, fallo: {
        ...fallo, tipo: fallo?.tipo ?? "refresco",
        mensaje: "No se obtuvo una lectura vigente. Los borradores se conservaron; vuelve a recargar.",
      } });
      return;
    }
    let borradores = estado.borradores;
    let siguiente: Fallo | undefined;
    const plan = fallo?.tipo === "incierto" ? fallo.plan : undefined;
    if (plan && data.cabecera.updatedAt === plan.entrada.expectedUpdatedAt) {
      siguiente = { tipo: "reintento", mensaje: "La escritura no figura en la revisión vigente. Puedes reintentar." };
    } else if (plan) {
      if (reporteCoincideConEnvio(data, plan.entrada)) borradores = consumir(plan);
      if (borradores.size) siguiente = { tipo: "revision", mensaje: mensajeRevision };
    } else if (borradores.size && (fallo?.tipo === "conflicto" || data.cabecera.updatedAt !== previa)) {
      siguiente = { tipo: "revision", mensaje: mensajeRevision };
    }
    publicar({ data, borradores, fallo: siguiente, refrescando: false,
      ...(plan && !borradores.size && data.cabecera.updatedAt ? { guardado: data.cabecera.updatedAt } : {}),
    });
    if (!siguiente) void procesar();
  }

  async function procesarPlan(plan: Plan, base: ReporteDiarioConsolidado) {
    let resultado;
    try {
      resultado = await guardar(plan.entrada);
    } catch {
      publicar({ fallo: { tipo: "incierto", mensaje: mensajeIncierto, plan } });
      return;
    }
    if (!resultado.ok) {
      const tipo = resultado.code === "UNAVAILABLE" ? "incierto"
        : resultado.code === "CONFLICT" || resultado.code === "NOT_FOUND" || resultado.code === "INACTIVE_CENTER"
          ? "conflicto" : "reintento";
      publicar({ fallo: {
        tipo, mensaje: tipo === "incierto" ? mensajeIncierto : resultado.message, plan,
        campo: tipo === "reintento" ? resultado.field : undefined,
      } });
      return;
    }
    const { updatedAt } = resultado;
    const horasCambiaron = "cabecera" in resultado &&
      (resultado.cabecera.horaInicio !== base.cabecera.horaInicio || resultado.cabecera.horaFin !== base.cabecera.horaFin);
    const data = "cabecera" in resultado ? { ...base, cabecera: resultado.cabecera } : {
      cabecera: { ...base.cabecera, updatedAt, existeEnBd: true },
      pisciculturas: base.pisciculturas.map((centro) => centro.pisciculturaId === resultado.detalle.pisciculturaId
        ? { ...centro, ...resultado.detalle } : centro),
    };
    if (!horasCambiaron && !resultado.advertencia && data.cabecera.id !== null) {
      publicar({ data, borradores: consumir(plan), guardado: updatedAt });
      return;
    }
    publicar({ data, borradores: consumir(plan), guardado: updatedAt });
    // La confirmación de las horas no contiene el resultado nuevo de la consulta
    // de eventos o centros. No exponer ese estado intermedio para exportación.
    const nueva = await cargar();
    if (!nueva) {
      publicar({ refrescando: false, fallo: { tipo: "refresco", mensaje:
        resultado.advertencia?.message ?? "El reporte se guardó, pero falta actualizar su lectura. Recarga para continuar.",
      } });
      return;
    }
    const otraVentana = nueva.cabecera.horaInicio !== data.cabecera.horaInicio || nueva.cabecera.horaFin !== data.cabecera.horaFin;
    publicar({ data: nueva, refrescando: false, fallo: nueva.cabecera.updatedAt !== updatedAt && (estado.borradores.size || otraVentana)
      ? { tipo: "revision", mensaje: otraVentana ? "Otro guardado cambió el período. Revisa el rango y los eventos vigentes." : mensajeRevision }
      : undefined,
    });
  }

  function procesar() {
    if (proceso) return proceso;
    proceso = Promise.resolve().then(async () => {
      try {
        while (estado.data && !estado.fallo && !estado.refrescando) {
          const base = estado.data;
          const plan = prepararPlan(base, estado.borradores);
          if (!plan) break;
          publicar({ guardando: true });
          await procesarPlan(plan, base);
        }
      } finally {
        proceso = undefined;
        if (estado.guardando) publicar({ guardando: false });
      }
    });
    return proceso;
  }

  function editar(edicion: ReporteEdicion, listo = false) {
    if (!estado.data || estado.refrescando || (estado.fallo && estado.fallo.tipo !== "reintento")) return;
    const clave = claveReporteEdicion(edicion);
    if (valorBorrador(estado, edicion) === edicion.valor) return;
    const borradores = new Map(estado.borradores);
    borradores.set(clave, { edicion, listo });
    publicar({ borradores });
    if (listo) void procesar();
  }

  function promover(clave?: string) {
    const borradores = new Map(estado.borradores);
    for (const [key, item] of borradores) {
      if (clave === undefined || clave === key) borradores.set(key, item.listo ? item : { ...item, listo: true });
    }
    publicar({ borradores });
    return procesar();
  }

  async function vaciar() {
    await promover();
    return !estado.borradores.size && !estado.guardando && !estado.refrescando && !estado.fallo ? estado.data : null;
  }

  return {
    snapshot: () => estado,
    conectarRefresco(handler: Refrescar) {
      refrescar = handler;
      return () => { if (refrescar === handler) refrescar = refrescoInicial; };
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    observar, editar, recargar, vaciar,
    blur: (edicion: ReporteEdicion) => {
      const clave = claveReporteEdicion(edicion);
      if (estado.borradores.has(clave)) void promover(clave);
    },
    reintentar() {
      if (estado.refrescando || estado.guardando || !["reintento", "revision"].includes(estado.fallo?.tipo ?? "")) return;
      publicar({ fallo: undefined });
      void promover();
    },
    descartar() {
      if (estado.fallo?.tipo !== "revision" && estado.fallo?.tipo !== "reintento") return;
      publicar({ fallo: undefined, borradores: new Map() });
    },
  };
}

export type ColaReporte = ReturnType<typeof crearColaReporte>;
