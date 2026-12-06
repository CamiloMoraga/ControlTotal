import type { MonitorCamaras } from "./queries";
import { duracionCamaraMinutos, formatearDuracionCamara, type ResumenCamaras } from "./stats";

type Centro = MonitorCamaras["pisciculturas"][number];
export type ArchivoPngCamaras = { blob: Blob; nombre: string };
export type EntregaPngCamaras = { tipo: "copiado" | "descargado" | "fallback" } | { tipo: "error"; mensaje: string };

const mime = "image/png";
const escala = 2;
const maxDimension = 32_767;
const maxPixeles = 48_000_000; // No reservar un bitmap superior a ~192 MB sin comprimir.
const margen = 24;
const gap = 16;
const fuente = "Arial, Helvetica, sans-serif";
const fechaSantiago = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Santiago",
  day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const grafemas = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("es", { granularity: "grapheme" }) : null;
const color = {
  marca: "#003441", fondo: "#f4f6f8", blanco: "#ffffff", tinta: "#1e2b38", tenue: "#435463",
  separador: "#dfe5eb", ok: "#065f46", ambar: "#78350f", nota: "#fffbeb", notaBorde: "#fcd34d",
  intermitente: "#fef3c7", falla: "#ffe4e6", textoFalla: "#881337",
};

function partesSantiago(fecha: Date) {
  const partes = Object.fromEntries(fechaSantiago.formatToParts(fecha).map(({ type, value }) => [type, value]));
  return { dia: partes.day, mes: partes.month, anio: partes.year, hora: partes.hour, minuto: partes.minute };
}

export function fechaHoraCamarasSantiago(fecha: Date, incluirAnio = true) {
  const { dia, mes, anio, hora, minuto } = partesSantiago(fecha);
  return `${dia}/${mes}${incluirAnio ? `/${anio}` : ""} ${hora}:${minuto}`;
}

export function nombrePngCamaras(corte: Date, centro?: Pick<Centro, "nombre">) {
  const { dia, mes, anio } = partesSantiago(corte);
  const slug = centro?.nombre.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 120).replace(/-$/u, "");
  return `reporte-camaras-${centro ? `${slug || "piscicultura"}-` : ""}${anio}-${mes}-${dia}.png`;
}

export function envolverTextoCamaras(medir: (texto: string) => number, texto: string, ancho: number): string[] {
  return texto.split(/\r\n?|\n/u).flatMap((parrafo) => {
    const lineas: string[] = [];
    let linea = "";
    for (const palabra of parrafo.trim().split(/\s+/u)) {
      const candidata = linea ? `${linea} ${palabra}` : palabra;
      if (medir(candidata) <= ancho) {
        linea = candidata;
        continue;
      }
      if (linea) lineas.push(linea);
      linea = "";
      if (medir(palabra) <= ancho) linea = palabra;
      else for (const segment of grafemas ? Array.from(grafemas.segment(palabra), (parte) => parte.segment) : Array.from(palabra)) {
        if (linea && medir(linea + segment) > ancho) {
          lineas.push(linea);
          linea = "";
        }
        linea += segment;
      }
    }
    lineas.push(linea);
    return lineas;
  });
}

class ErrorPngCamaras extends Error {}

function planDeDibujo(ctx: CanvasRenderingContext2D) {
  const operaciones: (() => void)[] = [];
  function caja(x: number, y: number, w: number, h: number, fondo: string, borde?: string) {
    operaciones.push(() => {
      ctx.fillStyle = fondo;
      ctx.fillRect(x, y, w, h);
      if (borde) {
        ctx.strokeStyle = borde;
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      }
    });
  }
  function texto(x: number, y: number, ancho: number, valor: string, estilo: { size?: number; bold?: boolean; tinta?: string } = {}) {
    const { size = 14, bold, tinta = color.tinta } = estilo;
    const font = `${bold ? 700 : 400} ${size}px ${fuente}`;
    ctx.font = font;
    const lineas = envolverTextoCamaras((linea) => ctx.measureText(linea).width, valor, ancho);
    const interlineado = Math.ceil(size * 1.28);
    operaciones.push(() => {
      ctx.font = font;
      ctx.fillStyle = tinta;
      ctx.textBaseline = "top";
      // maxWidth también cubre un grafema indivisible más ancho que el bloque.
      lineas.forEach((linea, i) => ctx.fillText(linea, x, y + i * interlineado, ancho));
    });
    return y + lineas.length * interlineado;
  }
  function antesDe(planear: () => number, fondo: (alto: number) => void, top: number) {
    const indice = operaciones.length;
    const fin = planear();
    const contenido = operaciones.splice(indice);
    fondo(fin - top);
    operaciones.push(...contenido);
    return fin;
  }
  function pill(x: number, y: number, ancho: number, falla: boolean) {
    operaciones.push(() => {
      ctx.fillStyle = falla ? color.falla : color.intermitente;
      ctx.beginPath();
      ctx.roundRect(x, y, ancho, 21, 10);
      ctx.fill();
    });
    texto(x + 9, y + 3, ancho - 18, falla ? "FALLA" : "INTERMITENTE", { size: 11, bold: true, tinta: falla ? color.textoFalla : color.ambar });
  }
  function metricas(x: number, y: number, w: number, datos: ResumenCamaras, alcance: "general" | "individual" | "tarjeta") {
    const valores = [
      ...(alcance === "tarjeta" ? [] : [{ etiqueta: alcance === "general" ? "Total activas" : "Total", valor: datos.totalActivas }]),
      { etiqueta: "OK", valor: datos.ok, tinta: color.ok },
      { etiqueta: alcance === "tarjeta" ? "Interm." : "Intermitentes", valor: datos.intermitentes },
      { etiqueta: "Fallas", valor: datos.fallas },
      { etiqueta: alcance === "tarjeta" ? "Afectación" : "% Afectación", valor: `${datos.porcentajeAfectacion}%`,
        tinta: datos.porcentajeAfectacion > 0 ? color.ambar : color.tinta },
    ];
    const celda = w / valores.length;
    return Math.max(...valores.map(({ etiqueta, valor, tinta }, i) => {
      const yValor = texto(x + i * celda, y, celda - 8, etiqueta, { size: 12, tinta: color.tenue });
      return texto(x + i * celda, yValor + 2, celda - 8, String(valor), { size: 16, bold: true, tinta });
    }));
  }
  function tarjeta(centro: Centro, x: number, top: number, w: number, corte: Date, individual: boolean) {
    const inset = 12;
    const left = x + inset;
    const inner = w - 2 * inset;
    return antesDe(() => {
      let y = antesDe(() => texto(left, top + 10, inner, centro.nombre, { size: 17, bold: true, tinta: color.blanco }) + 10,
        (h) => caja(x, top, w, h, color.marca), top) + 12;
      if (centro.notaCamaras) {
        const topNota = y;
        y = antesDe(() => texto(left + 8, topNota + 8, inner - 16, `Nota: ${centro.notaCamaras}`, { size: 13, tinta: color.ambar }) + 8,
          (h) => caja(left, topNota, inner, h, color.nota, color.notaBorde), topNota) + 10;
      }
      y = metricas(left, y, inner, centro.resumen, individual ? "individual" : "tarjeta") + 9;
      const afectadas = centro.camaras.filter(({ estado }) => estado === "FALLA" || estado === "INTERMITENTE");
      if (!afectadas.length) {
        y = texto(left, y + 4, inner, individual ? "Todas las cámaras operativas (100% OK)" : "Sin fallas ni intermitentes (100% OK)", { tinta: color.ok });
      }
      for (const camara of afectadas) {
        caja(left, y, inner, 1, color.separador);
        y += 7;
        const anchoPill = 108;
        pill(left + inner - anchoPill, y, anchoPill, camara.estado === "FALLA");
        const nombreFin = texto(left, y + 2, inner - anchoPill - 8, camara.nombre, { bold: true });
        y = Math.max(nombreFin, y + 21);
        const inicio = camara.incidenciaActiva?.inicio;
        if (inicio) {
          const duracion = formatearDuracionCamara(duracionCamaraMinutos(inicio, corte));
          y = texto(left, y + 1, inner, `Inicio: ${fechaHoraCamarasSantiago(new Date(inicio), false)} · Duración: ${duracion}`, { size: 12, tinta: color.tenue });
        }
        if (camara.nota) y = texto(left, y + 2, inner, `Nota: ${camara.nota}`, { size: 13, tinta: color.tenue });
        y += 6;
      }
      return y + inset;
    }, (h) => caja(x, top, w, h, color.blanco, color.separador), top);
  }
  return { operaciones, caja, texto, metricas, tarjeta, antesDe };
}

async function generar(centros: Centro[], corte: Date, totales?: ResumenCamaras): Promise<ArchivoPngCamaras> {
  const individual = !totales;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ErrorPngCamaras("El navegador no pudo iniciar Canvas 2D.");
  try {
    const { operaciones, caja, texto, metricas, tarjeta, antesDe } = planDeDibujo(ctx);
    // Si un centro concentra muchas filas, reducir el ancho del bitmap general
    // deja más margen para la altura sin bajar la resolución ni truncar texto.
    const columnas = individual ? 1 : centros.length >= 5 && !centros.some(({ resumen }) => resumen.afectadas >= 100) ? 3 : 2;
    const anchoTarjeta = individual ? 688 : 416;
    const contenido = columnas * anchoTarjeta + (columnas - 1) * gap;
    const ancho = contenido + 2 * margen;
    let y = texto(margen, margen, contenido, individual ? "Reporte de Cámaras" : "Reporte de Cámaras — Fallas e Intermitentes",
      { tinta: color.marca, bold: true, size: 25 });
    y = texto(margen, y + 4, contenido, `Corte: ${fechaHoraCamarasSantiago(corte)} · America/Santiago`, { tinta: color.tenue }) + gap;
    if (totales) {
      const top = y;
      y = antesDe(() => metricas(margen + 12, top + 10, contenido - 24, totales, "general") + 10,
        (h) => caja(margen, top, contenido, h, color.blanco, color.separador), top) + gap;
    }
    if (!centros.length) y = texto(margen, y, contenido, "No hay pisciculturas activas.", { tinta: color.tenue });
    for (let i = 0; i < centros.length; i += columnas) {
      const top = y;
      y = Math.max(...centros.slice(i, i + columnas).map((centro, col) =>
        tarjeta(centro, margen + col * (anchoTarjeta + gap), top, anchoTarjeta, corte, individual))) + gap;
    }
    const alto = Math.ceil(y + margen);
    if (ancho * escala > maxDimension || alto * escala > maxDimension || ancho * alto * escala * escala > maxPixeles) {
      throw new ErrorPngCamaras(individual
        ? "El reporte de la piscicultura excede el tamaño admitido para un PNG completo."
        : "El reporte general excede el tamaño admitido para un PNG completo. Prueba exportar por piscicultura.");
    }
    canvas.width = ancho * escala;
    canvas.height = alto * escala;
    ctx.scale(escala, escala);
    ctx.fillStyle = color.fondo;
    ctx.fillRect(0, 0, ancho, alto);
    operaciones.forEach((dibujar) => dibujar());
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((valor) => {
      if (valor?.size) resolve(valor);
      else reject(new ErrorPngCamaras("El navegador no pudo codificar la imagen completa. Prueba con un reporte más pequeño."));
    }, mime));
    return { blob, nombre: nombrePngCamaras(corte, individual ? centros[0] : undefined) };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function generarPngCamarasGeneral(snapshot: MonitorCamaras, corte: Date): Promise<ArchivoPngCamaras> {
  return generar(snapshot.pisciculturas, corte, snapshot.totales);
}

export function generarPngCamarasPiscicultura(centro: Centro, corte: Date): Promise<ArchivoPngCamaras> {
  return generar([centro], corte);
}

function descargar({ blob, nombre }: ArchivoPngCamaras) {
  const url = URL.createObjectURL(blob);
  let enlace: HTMLAnchorElement | undefined;
  try {
    enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = nombre;
    document.body.append(enlace);
    enlace.click();
  } finally {
    enlace?.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

// Invocar directamente en el gesto; el navegador recibe la promesa antes de medir el Canvas.
export async function entregarPngCamaras(generarArchivo: () => Promise<ArchivoPngCamaras>, copiar: boolean): Promise<EntregaPngCamaras> {
  const archivo = Promise.resolve().then(generarArchivo);
  let copiado = false;
  if (copiar && typeof ClipboardItem !== "undefined") {
    const promesaBlob = archivo.then(({ blob }) => blob);
    void promesaBlob.catch(() => {}); // write puede rechazar antes de consumir la representación.
    try {
      const portapapeles = navigator.clipboard;
      if (portapapeles?.write) {
        await portapapeles.write([new ClipboardItem({ [mime]: promesaBlob })]);
        copiado = true;
      }
    } catch {
      // Usar exactamente la misma generación para el respaldo.
    }
  }
  let png: ArchivoPngCamaras;
  try {
    png = await archivo;
  } catch (error) {
    return { tipo: "error", mensaje: error instanceof ErrorPngCamaras ? error.message : "No se pudo generar el PNG." };
  }
  if (copiado) return { tipo: "copiado" };
  try {
    descargar(png);
    return { tipo: copiar ? "fallback" : "descargado" };
  } catch {
    return { tipo: "error", mensaje: copiar
      ? "No se pudo copiar el PNG ni iniciar la descarga de respaldo."
      : "El PNG se generó, pero no se pudo iniciar la descarga." };
  }
}
