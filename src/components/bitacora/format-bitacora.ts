import { BITACORA_CAMPOS, type BitacoraCampo } from "@/lib/bitacora/constants";
import { formatFechaCivil } from "@/lib/bitacora/dates";

export const ETIQUETAS_BITACORA: Record<BitacoraCampo, string> = {
  cabana: "Cabaña / Permanencia",
  tarde: "Turno tarde",
  noche: "Turno noche",
  contenido: "Actividades",
};

export type FormatoBitacora = "negrita" | "vineta" | "rojo";
export type SeleccionBitacora = { valor: string; inicio: number; fin: number };
type Marca = Exclude<FormatoBitacora, "vineta">;
const marcas = { negrita: ["**", "**"], rojo: ["[rojo]", "[/rojo]"] } as const;

function alternarMarca(texto: string, inicio: number, fin: number, marca: Marca): SeleccionBitacora {
  const [abre, cierra] = marcas[marca];
  const parte = texto.slice(inicio, fin);
  if (parte.length >= abre.length + cierra.length && parte.startsWith(abre) && parte.endsWith(cierra)) {
    const interior = parte.slice(abre.length, -cierra.length);
    return { valor: texto.slice(0, inicio) + interior + texto.slice(fin), inicio, fin: inicio + interior.length };
  }
  if (inicio >= abre.length && texto.slice(inicio - abre.length, inicio) === abre &&
      texto.slice(fin, fin + cierra.length) === cierra) {
    return {
      valor: texto.slice(0, inicio - abre.length) + parte + texto.slice(fin + cierra.length),
      inicio: inicio - abre.length, fin: fin - abre.length,
    };
  }
  return {
    valor: texto.slice(0, inicio) + abre + parte + cierra + texto.slice(fin),
    inicio: inicio + abre.length, fin: fin + abre.length,
  };
}

/** Se preserva el texto seleccionado dentro de las marcas; una selección vacía deja el cursor entre ellas. */
export function editarFormatoBitacora(
  texto: string, inicio: number, fin: number, formato: FormatoBitacora,
): SeleccionBitacora {
  // Un fin justo después de LF no añade la siguiente línea a la selección.
  const desde = inicio === 0 ? 0 : texto.lastIndexOf("\n", inicio - 1) + 1;
  const lf = texto.indexOf("\n", fin > inicio && texto[fin - 1] === "\n" ? fin - 1 : fin);
  const hasta = lf === -1 ? texto.length : lf;
  if (formato === "vineta") {
    const lineas = texto.slice(desde, hasta).split("\n");
    const quitar = lineas.every((linea) => linea.startsWith("- "));
    const editadas = lineas.map((linea) => quitar ? linea.slice(2) : linea.startsWith("- ") ? linea : `- ${linea}`);
    const cambio = (indice: number, ancho: number) => editadas[indice].length === lineas[indice].length ? ancho
      : quitar ? Math.max(0, ancho - 2) : ancho + 2;
    const ultimo = lineas.length - 1;
    const previas = editadas.slice(0, -1).reduce((total, linea) => total + linea.length + 1, 0);
    const finLinea = fin - (hasta - lineas[ultimo].length);
    return {
      valor: texto.slice(0, desde) + editadas.join("\n") + texto.slice(hasta),
      inicio: desde + cambio(0, inicio - desde),
      fin: desde + previas + cambio(ultimo, finLinea),
    };
  }
  // Las marcas en línea no atraviesan un salto ni convierten el prefijo de lista en texto.
  const lineas = texto.slice(desde, hasta).split("\n");
  let origen = desde;
  let destino = desde;
  let inicioNuevo = inicio;
  let finNuevo = fin;
  const editadas = lineas.map((linea, i) => {
    const ultimo = Math.min(linea.length, fin - origen);
    const primero = Math.max(0, inicio - origen, linea.startsWith("- ") && ultimo >= 2 ? 2 : 0);
    const edicion = primero < ultimo || (inicio === fin && primero === ultimo)
      ? alternarMarca(linea, primero, ultimo, formato) : null;
    const cambiada = edicion?.valor ?? linea;
    if (i === 0) inicioNuevo = destino + (edicion?.inicio ?? inicio - desde);
    if (i === lineas.length - 1) {
      finNuevo = destino + (fin > hasta ? cambiada.length + 1 : (edicion?.fin ?? ultimo));
    }
    origen += linea.length + 1;
    destino += cambiada.length + 1;
    return cambiada;
  });
  return { valor: texto.slice(0, desde) + editadas.join("\n") + texto.slice(hasta), inicio: inicioNuevo, fin: finNuevo };
}

export type NodoBitacora = string | { tipo: Marca; hijos: NodoBitacora[] };
export type LineaBitacora = { vineta: boolean; nodos: NodoBitacora[] };
type Marco = { tipo: Marca; inicio: number; nodos: NodoBitacora[] };

function leerLinea(texto: string): NodoBitacora[] {
  const raiz: NodoBitacora[] = [];
  const pila: Marco[] = [];
  let roto: { inicio: number; negrita: boolean; rojos: number } | null = null;
  let cursor = 0;
  for (const token of texto.matchAll(/\*\*|\[rojo\]|\[\/rojo\]/g)) {
    const literal = token[0];
    const inicio = token.index;
    const tipo = literal === "**" ? "negrita" : "rojo";
    const actual = pila.at(-1)?.nodos ?? raiz;
    if (!roto && inicio > cursor) actual.push(texto.slice(cursor, inicio));
    cursor = inicio + literal.length;
    if (roto) {
      if (tipo === "negrita") roto.negrita = !roto.negrita;
      else roto.rojos = Math.max(0, roto.rojos + (literal === "[rojo]" ? 1 : -1));
      if (!roto.negrita && !roto.rojos) {
        raiz.push(texto.slice(roto.inicio, cursor));
        roto = null;
      }
      continue;
    }
    const existente = pila.findIndex((marco) => marco.tipo === tipo); // máximo dos marcos
    const cierre = literal === "[/rojo]" || (tipo === "negrita" && existente >= 0);
    if (cierre && existente < 0) {
      actual.push(literal);
    } else if (cierre && existente === pila.length - 1) {
      const marco = pila.pop()!;
      const destino = pila.at(-1)?.nodos ?? raiz;
      destino.push({ tipo, hijos: marco.nodos });
    } else if (existente >= 0) {
      // Conservar el tramo inválido literalmente, sin perder los bloques válidos posteriores.
      roto = {
        inicio: pila[0].inicio,
        negrita: pila.some((marco) => marco.tipo === "negrita") !== (tipo === "negrita"),
        rojos: Number(pila.some((marco) => marco.tipo === "rojo")) + (tipo === "rojo" ? (cierre ? -1 : 1) : 0),
      };
      pila.length = 0;
    } else {
      pila.push({ tipo, inicio, nodos: [] });
    }
  }
  if (roto || pila.length) raiz.push(texto.slice(roto?.inicio ?? pila[0].inicio));
  else if (cursor < texto.length) raiz.push(texto.slice(cursor));
  return raiz;
}

export function parsearBitacora(texto: string): LineaBitacora[] {
  return texto.replace(/\r\n/g, "\n").split("\n").map((linea) => {
    const vineta = linea.startsWith("- ");
    return { vineta, nodos: leerLinea(vineta ? linea.slice(2) : linea) };
  });
}

function aplanar(nodos: NodoBitacora[]): string {
  return nodos.map((nodo) => typeof nodo === "string" ? nodo : aplanar(nodo.hijos)).join("");
}

export function limpiarFormatoBitacora(texto: string): string {
  const lineas = parsearBitacora(texto).map(({ vineta, nodos }) => ({ vineta, texto: aplanar(nodos) }));
  return lineas.some((linea) => linea.texto.trim())
    ? lineas.map((linea) => (linea.vineta ? "- " : "") + linea.texto).join("\n")
    : "";
}

export type CentroCopiable = { nombre: string } & Record<BitacoraCampo, string | null>;

export function formatBitacoraCentro(centro: CentroCopiable, fecha: string): string {
  const campos = BITACORA_CAMPOS.flatMap((campo) => {
    const texto = limpiarFormatoBitacora(centro[campo] ?? "");
    return texto ? [`${ETIQUETAS_BITACORA[campo]}:${campo === "contenido" ? "\n" : " "}${texto}`] : [];
  });
  return campos.length ? [`BITÁCORA — ${centro.nombre} (${formatFechaCivil(fecha)})`, ...campos].join("\n") : "";
}

export function formatBitacoraDia(centros: readonly CentroCopiable[], fecha: string): string {
  return centros.map((centro) => formatBitacoraCentro(centro, fecha)).filter(Boolean).join("\n\n---\n\n");
}
