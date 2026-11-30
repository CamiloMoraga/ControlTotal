import type { ParametrosActionResult } from "@/app/(app)/parametros/actions";
import {
  configuracionVisible, confirmarPlan, DEBOUNCE_JORNADA, editarTrabajo, hacerInmediato,
  incorporarLectura, siguientePlan, type Destino, type Edicion, type Escritura, type JornadaAutosave,
} from "./autosave";
import { CATALOGO_ESTANQUES, GRUPOS_PUNTOS, type SistemaEstanques } from "@/lib/parametros-rutina/constants";
import { aceptarLectura, motivosSoloLectura, type JornadaRead } from "./modelo";

type Jornadas = Readonly<Partial<Record<string, JornadaAutosave>>>;
type Guardar = (escritura: Escritura) => Promise<ParametrosActionResult>;
type EstadoCola = {
  jornadas: Jornadas;
  recarga?: { fecha: string; lecturaId: string; conservarBorradores: boolean };
  avisoRecarga?: { fecha: string; tipo: "error" | "exito"; mensaje: string };
};

export function crearColaJornadas(fechaInicial: string, lecturaInicial: JornadaRead, guardar: Guardar) {
  let estado: EstadoCola = {
    jornadas: "dia" in lecturaInicial ? { [fechaInicial]: { dia: lecturaInicial.dia, trabajos: [] } } : {},
  };
  let activa = true;
  const listeners = new Set<() => void>();
  const temporizadores = new Map<string, ReturnType<typeof setTimeout>>();
  const procesos = new Map<string, Promise<void>>();
  const lecturasVistas = new Set<string>();
  if ("dia" in lecturaInicial) lecturasVistas.add(`${fechaInicial}:${lecturaInicial.id}`);

  function emitir(siguiente: EstadoCola) {
    estado = siguiente;
    listeners.forEach((listener) => listener());
  }

  function publicar(fecha: string, jornada: JornadaAutosave) {
    if (estado.jornadas[fecha] === jornada) return;
    emitir({ ...estado, jornadas: { ...estado.jornadas, [fecha]: jornada } });
  }

  function cancelarTemporizador(fecha: string) {
    clearTimeout(temporizadores.get(fecha));
    temporizadores.delete(fecha);
  }

  function programar(fecha: string) {
    cancelarTemporizador(fecha);
    const jornada = estado.jornadas[fecha];
    if (!activa || estado.recarga?.fecha === fecha || !jornada || jornada.fallo || motivosSoloLectura(jornada.dia).length) return;
    const ahora = Date.now();
    if (siguientePlan(jornada, ahora)) {
      temporizadores.set(fecha, setTimeout(() => void procesar(fecha), 0));
      return;
    }
    const vence = Math.min(...jornada.trabajos.map((trabajo) => trabajo.vence).filter((limite) => limite > ahora));
    if (Number.isFinite(vence)) temporizadores.set(fecha, setTimeout(() => void procesar(fecha), vence - ahora));
  }

  function procesar(fecha: string) {
    const enCurso = procesos.get(fecha);
    if (enCurso) return enCurso;
    cancelarTemporizador(fecha);
    const proceso = Promise.resolve().then(async () => {
      while (activa && estado.recarga?.fecha !== fecha) {
        const jornada = estado.jornadas[fecha];
        if (!jornada) return;
        const plan = siguientePlan(jornada, Date.now());
        if (!plan) return;
        if (!plan.escritura) {
          publicar(fecha, confirmarPlan(jornada, plan));
          continue;
        }
        publicar(fecha, { ...jornada, vuelo: plan });
        try {
          const resultado = await guardar(plan.escritura);
          const actual = estado.jornadas[fecha]!;
          if (resultado.ok) {
            const confirmada = confirmarPlan(actual, plan, { ...resultado.dia, updatedAt: resultado.updatedAt }, jornada.reciente);
            // La publicación síncrona es la base de la siguiente escritura, independientemente del render.
            publicar(fecha, resultado.advertencia?.code === "REVALIDATION_FAILED" ? {
              ...confirmada, advertencia: { mensaje: resultado.advertencia.message },
            } : confirmada);
          } else {
            publicar(fecha, { ...actual, vuelo: undefined, fallo: {
              tipo: resultado.code === "CONFLICT" ? "conflicto" : "error", mensaje: resultado.message, plan,
            } });
          }
        } catch {
          const actual = estado.jornadas[fecha]!;
          // Sin respuesta no sabemos si hubo commit. No reconciliar no-ops contra
          // la revisión previa ni reintentar a ciegas.
          publicar(fecha, { ...actual, vuelo: undefined, fallo: {
            tipo: "conflicto", mensaje: "No se pudo confirmar el último guardado. Recarga antes de volver a escribir.", plan,
          } });
        }
      }
    }).finally(() => {
      procesos.delete(fecha);
      programar(fecha);
    });
    procesos.set(fecha, proceso);
    return proceso;
  }

  function editar(fecha: string, edicion: Edicion, inmediato = false) {
    const jornada = estado.jornadas[fecha];
    if (!jornada || estado.recarga?.fecha === fecha || jornada.fallo?.tipo === "conflicto" || motivosSoloLectura(jornada.dia).length) return;
    if (jornada.fallo && (edicion.tipo === "estanque" || edicion.tipo === "flujo")) return;
    publicar(fecha, editarTrabajo(jornada, edicion, inmediato ? 0 : Date.now() + DEBOUNCE_JORNADA));
    void procesar(fecha);
  }

  function alternarEstanque(fecha: string, sistema: SistemaEstanques, punto: string) {
    const jornada = estado.jornadas[fecha];
    if (!jornada || !CATALOGO_ESTANQUES[sistema].includes(punto)) return;
    const activos = configuracionVisible(jornada)[GRUPOS_PUNTOS[sistema]];
    editar(fecha, { tipo: "estanque", sistema, punto, valor: !activos.includes(punto) }, true);
  }

  async function vaciar(fecha: string, destino?: Destino) {
    const jornada = estado.jornadas[fecha];
    if (!jornada?.trabajos.length) return;
    publicar(fecha, hacerInmediato(jornada, destino));
    await procesar(fecha);
  }

  function observar(fecha: string, lectura: JornadaRead, refrescando = false) {
    const { recarga, jornadas } = estado;
    const actual = jornadas[fecha];
    const identificador = `${fecha}:${lectura.id}`;
    // Un regreso a una lectura cacheada no es evidencia nueva, aunque su token coincida.
    const nueva = "dia" in lectura && lectura.dia.fecha === fecha && !lecturasVistas.has(identificador)
      && aceptarLectura(actual?.dia, lectura.dia, true) && aceptarLectura(actual?.reciente?.dia, lectura.dia, true) ? lectura : undefined;
    if (recarga?.fecha === fecha) {
      if (refrescando) return;
      const confirmada = nueva && lectura.id !== recarga.lecturaId && !actual?.vuelo ? nueva : undefined;
      if (confirmada) lecturasVistas.add(identificador);
      const siguiente = confirmada && (actual && recarga.conservarBorradores
        ? incorporarLectura(actual, confirmada) : { dia: confirmada.dia, trabajos: [] });
      emitir({ ...estado, recarga: undefined,
        jornadas: siguiente ? { ...jornadas, [fecha]: siguiente } : jornadas,
        avisoRecarga: { fecha, ...(confirmada
          ? { tipo: "exito", mensaje: "Jornada recargada." }
          : { tipo: "error", mensaje: "No se obtuvo una lectura actualizada. Los borradores se conservaron; vuelve a intentar la recarga." }) },
      });
      void procesar(fecha);
      return;
    }
    if (recarga && !refrescando) {
      emitir({ ...estado, recarga: undefined });
      void procesar(recarga.fecha);
    }
    if (nueva) {
      lecturasVistas.add(identificador);
      publicar(fecha, actual ? incorporarLectura(actual, nueva) : { dia: nueva.dia, trabajos: [] });
      void procesar(fecha);
    }
  }

  return {
    snapshot: () => estado,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    activar() {
      activa = true;
      for (const fecha of Object.keys(estado.jornadas)) void procesar(fecha);
      return () => {
        activa = false;
        for (const fecha of temporizadores.keys()) cancelarTemporizador(fecha);
      };
    },
    editar, alternarEstanque, vaciar, observar,
    iniciarRecarga(fecha: string, lecturaId: string, conservarBorradores = false) {
      cancelarTemporizador(fecha);
      emitir({ ...estado, recarga: { fecha, lecturaId, conservarBorradores }, avisoRecarga: undefined });
    },
    async vaciarTodo() { await Promise.all(Object.keys(estado.jornadas).map((fecha) => vaciar(fecha))); },
    reintentar(fecha: string) {
      const jornada = estado.jornadas[fecha];
      if (!jornada || estado.recarga?.fecha === fecha || jornada.fallo?.tipo !== "error" || motivosSoloLectura(jornada.dia).length) return;
      publicar(fecha, { ...jornada, fallo: undefined });
      void vaciar(fecha);
    },
  };
}
