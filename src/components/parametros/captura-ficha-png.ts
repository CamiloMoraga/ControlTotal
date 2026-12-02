import { SANTIAGO_ZONE, type Codigo, type Sistema } from "@/lib/parametros-rutina/constants";
import { hoySantiago } from "@/lib/parametros-rutina/dates";
import {
  DIAS_FICHA_ABREVIADOS, PARAMETROS_FICHA_LABEL, SISTEMAS_FICHA_LABEL,
} from "@/lib/parametros-rutina/ficha";
import type { FichaCrianzaSemanal } from "@/lib/parametros-rutina/queries";

const smolt = ["#F5F3FF", "#F9F8FF"] as const;
export const PALETA_FICHA = {
  HATCHERY: ["#EEF6FF", "#F5FAFF"],
  FRY: ["#ECFDF5", "#F4FDF9"],
  ONGROWING: ["#FFFBEB", "#FFFDF3"],
  SMOLT_1: smolt,
  SMOLT_2: smolt,
} as const satisfies Record<Sistema, readonly [string, string]>;

export const TINTA_FICHA = "#1e2b38";
const png = "image/png";
const fuente = "Arial, Helvetica, sans-serif";
const escala = 2;
const margen = 24;
const inicioTabla = 104;
const altoCabecera = 38;
const altoFila = 28;
const interlineadoPie = 20;
const columnas = [112, 164, 96, 96, 96, 96, 96, 96, 96, 124];
const posiciones = columnas.map((_, i) => margen + columnas.slice(0, i).reduce((a, b) => a + b, 0));
const anchoTabla = columnas.reduce((a, b) => a + b, 0);
const ancho = anchoTabla + 2 * margen;
const borde = "#C9D3DD";
const separador = "#667789";
const hoyBorde = "#146f75";
const horaSantiago = new Intl.DateTimeFormat("es-CL", {
  timeZone: SANTIAGO_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23", numberingSystem: "latn",
});

type DatosCaptura = Pick<FichaCrianzaSemanal, "lunes" | "domingo" | "dias" | "sistemas">;
type OpcionesCaptura = {
  ficha: DatosCaptura;
  hoy: string;
  responsables: readonly string[];
  unidadPara: (codigo: Codigo) => string | null;
};

export type ResultadoCaptura = "copiada" | "descarga-iniciada" | "error-generacion" | "error-descarga";

export function fechaVisible(fecha: string, incluirAnio = true) {
  const diaMes = `${fecha.slice(-2)}/${fecha.slice(-5, -3)}`;
  return incluirAnio ? `${diaMes}/${fecha.slice(0, -6).replace(/^\+0*/u, "")}` : diaMes;
}

function envolverTexto(ctx: CanvasRenderingContext2D, texto: string, limite: number) {
  const segmentador = typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("es", { granularity: "grapheme" }) : null;
  const lineas: string[] = [];
  let linea = "";
  for (const palabra of texto.split(/\s+/u)) {
    const candidata = linea ? `${linea} ${palabra}` : palabra;
    if (ctx.measureText(candidata).width <= limite) {
      linea = candidata;
      continue;
    }
    if (linea) lineas.push(linea);
    linea = "";
    if (ctx.measureText(palabra).width <= limite) {
      linea = palabra;
      continue;
    }
    // Los nombres sin espacios también caben; no separar caracteres compuestos ni emoji.
    const segmentos = segmentador ? Array.from(segmentador.segment(palabra), ({ segment }) => segment) : Array.from(palabra);
    for (const segment of segmentos) {
      if (linea && ctx.measureText(linea + segment).width > limite) {
        lineas.push(linea);
        linea = "";
      }
      linea += segment;
    }
  }
  if (linea) lineas.push(linea);
  return lineas;
}

async function generarCaptura({ ficha, hoy, responsables, unidadPara }: OpcionesCaptura, emitida: Date) {
  const canvas = document.createElement("canvas");
  const contexto = canvas.getContext("2d");
  if (!contexto) throw new Error("Canvas 2D no disponible");
  const ctx = contexto;

  ctx.font = `14px ${fuente}`;
  const lineasPie = responsables.length
    ? envolverTexto(ctx, `Responsables: ${responsables.join(" · ")}`, anchoTabla)
    : [];
  const finTabla = inicioTabla + altoCabecera + ficha.sistemas.reduce((filas, grupo) => filas + grupo.parametros.length, 0) * altoFila;
  const inicioPie = finTabla + 24;
  const alto = inicioPie + (lineasPie.length + 1) * interlineadoPie + 12;
  canvas.width = ancho * escala;
  canvas.height = alto * escala;
  ctx.scale(escala, escala);
  ctx.textBaseline = "middle";

  function rectangulo(color: string, x: number, y: number, w: number, h: number) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }

  function texto(valor: string, x: number, y: number, tamano: number, negrita = false, centrado = false, max?: number) {
    ctx.fillStyle = TINTA_FICHA;
    ctx.font = `${negrita ? "700 " : ""}${tamano}px ${fuente}`;
    ctx.textAlign = centrado ? "center" : "left";
    if (max === undefined) ctx.fillText(valor, x, y);
    else ctx.fillText(valor, x, y, max);
  }

  function celda(col: number, y: number, h: number, valor: string, fondo: string, negrita = false, resalte?: string) {
    const x = posiciones[col];
    const w = columnas[col];
    const centrado = col >= 2;
    rectangulo(fondo, x, y, w, h);
    rectangulo(borde, x, y, 1, h);
    rectangulo(borde, x, y, w, 1);
    if (resalte) rectangulo(resalte, x, y, 2, h);
    texto(valor, centrado ? x + w / 2 : x + 10, y + h / 2, 14, negrita, centrado, w - 20);
  }

  rectangulo("#FFFFFF", 0, 0, ancho, alto);
  texto("Ficha de Crianza · Piscicultura Santa Juana", margen, 39, 27, true);
  texto(`Lunes ${fechaVisible(ficha.lunes)} – Domingo ${fechaVisible(ficha.domingo)}`, margen, 72, 17);

  const cabecera = "#F4F6F8";
  celda(0, inicioTabla, altoCabecera, "Sistema", cabecera, true);
  celda(1, inicioTabla, altoCabecera, "Parámetro", cabecera, true);
  ficha.dias.forEach(({ fecha }, i) => {
    const esHoy = fecha === hoy;
    celda(i + 2, inicioTabla, altoCabecera,
      `${DIAS_FICHA_ABREVIADOS[i]} ${fechaVisible(fecha, false)}${esHoy ? " · Hoy" : ""}`,
      esHoy ? "#EAF4F3" : cabecera, true, esHoy ? hoyBorde : undefined);
  });
  celda(9, inicioTabla, altoCabecera, "Prom. Semanal", "#E3EBF1", true, separador);

  let y = inicioTabla + altoCabecera;
  ficha.sistemas.forEach(({ sistema, parametros }) => {
    const inicioGrupo = y;
    const [base, suave] = PALETA_FICHA[sistema];
    celda(0, y, parametros.length * altoFila, SISTEMAS_FICHA_LABEL[sistema], base, true);
    parametros.forEach(({ codigo, dias, formato }, i) => {
      const fondo = i % 2 === 0 ? base : suave;
      const unidad = unidadPara(codigo);
      celda(1, y, altoFila, `${PARAMETROS_FICHA_LABEL[codigo]}${unidad ? ` (${unidad})` : ""}`, fondo);
      dias.forEach((dia, diaIndice) => {
        const esHoy = dia.fecha === hoy;
        celda(diaIndice + 2, y, altoFila, dia.formato ?? "—", fondo, esHoy, esHoy ? hoyBorde : undefined);
      });
      celda(9, y, altoFila, formato ?? "—", fondo, true, separador);
      y += altoFila;
    });
    rectangulo(separador, margen, inicioGrupo, anchoTabla, 1);
  });
  rectangulo(borde, margen + anchoTabla, inicioTabla, 1, finTabla - inicioTabla + 1);
  rectangulo(borde, margen, finTabla, anchoTabla, 1);

  lineasPie.forEach((linea, i) => texto(linea, margen, inicioPie + i * interlineadoPie, 14));
  texto(`Emitida el ${fechaVisible(hoySantiago(emitida))} a las ${horaSantiago.format(emitida)} (${SANTIAGO_ZONE})`,
    margen, inicioPie + lineasPie.length * interlineadoPie, 14);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob && blob.type === png && blob.size > 0) resolve(blob);
      else reject(new Error("PNG no disponible"));
    }, png);
  });
}

function descargar(blob: Blob, lunes: string) {
  const enlace = document.createElement("a");
  const url = URL.createObjectURL(blob);
  try {
    enlace.href = url;
    enlace.download = `ficha-crianza-santa-juana-${lunes}.png`;
    enlace.hidden = true;
    document.body.append(enlace);
    enlace.click();
  } finally {
    enlace.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

export async function copiarCapturaFicha(opciones: OpcionesCaptura): Promise<ResultadoCaptura> {
  const imagen = generarCaptura(opciones, new Date());
  try {
    const portapapeles = navigator.clipboard;
    if (typeof portapapeles?.write === "function" && typeof ClipboardItem === "function") {
      // Entregar la promesa al portapapeles sin esperar la codificación: el gesto sigue activo.
      const escritura = portapapeles.write([new ClipboardItem({ [png]: imagen })]);
      await Promise.all([imagen, escritura]);
      return "copiada";
    }
  } catch {
    // Si falla el portapapeles se reutiliza el mismo PNG; su fallo se distingue abajo.
  }

  let blob: Blob;
  try {
    blob = await imagen;
  } catch {
    return "error-generacion";
  }
  try {
    descargar(blob, opciones.ficha.lunes);
    return "descarga-iniciada";
  } catch {
    return "error-descarga";
  }
}
