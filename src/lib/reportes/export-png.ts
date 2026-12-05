import { lineasNovedades, type FragmentoNovedad } from "./novedades-ui";
import {
  cabeceraExportacion, camposEvento, etiquetaFallas, ETIQUETA_FECHA_REPORTE, ETIQUETA_RANGO_REPORTE,
  EVENTOS_VACIO, parametroEvento, presentacionEvento, resumenEvento, SIN_ASIGNAR, sinDato,
  TURNOS_REPORTE, type ReporteCentro, type ReporteEvento,
} from "./presentation";
import type { ReporteDiarioConsolidado } from "./queries";

const mime = "image/png";
const escala = 2;
const margen = 24;
const separacion = 16;
const tinta = "#1e2b38";
const fondo = "#f4f6f8";
const superficie = "#ffffff";
const acento = "#146f75";
const tenue = "#526576";
const borde = "#dfe5eb";
const acentoSuave = "#eaf4f3";
const bordeTeal = "#cce6e2";
const fondoSuave = "#f8fafc";
const fuente = "Arial, Helvetica, sans-serif";
const caracteres = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("es", { granularity: "grapheme" }) : null;

export function nombreReportePng(fecha: string, centro?: Pick<ReporteCentro, "nombre">) {
  const slug = centro && centro.nombre.normalize("NFD").replace(/\p{M}/gu, "")
    .toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");
  return `reporte-${centro ? slug || "piscicultura" : "control-total"}-${fecha}.png`;
}

function font(tamano: number, negrita?: boolean, cursiva?: boolean) {
  return `${cursiva ? "italic " : ""}${negrita ? 700 : 400} ${tamano}px ${fuente}`;
}

export function envolverReporte(
  medir: (texto: string, negrita?: boolean) => number, partes: readonly FragmentoNovedad[], ancho: number,
) {
  const lineas: FragmentoNovedad[][] = [[]];
  let restante = ancho;
  function salto() {
    lineas.push([]);
    restante = ancho;
  }
  function agregar(texto: string, negrita?: boolean) {
    const linea = lineas[lineas.length - 1];
    const ultimo = linea.at(-1);
    const unido = ultimo?.negrita === negrita && ultimo !== undefined;
    restante -= unido ? medir(ultimo.texto + texto, negrita) - medir(ultimo.texto, negrita) : medir(texto, negrita);
    if (unido) ultimo.texto += texto;
    else linea.push({ texto, negrita });
  }
  for (const { texto, negrita } of partes) {
    for (const palabra of texto.split(/(\r\n|\r|\n|[^\S\r\n]+)/u)) {
      if (!palabra) continue;
      if (/^[\r\n]/u.test(palabra)) {
        salto();
        continue;
      }
      const medida = medir(palabra, negrita);
      if (medida > restante && restante < ancho) salto();
      if (medida <= ancho) agregar(palabra, negrita);
      else {
        const segmentos = caracteres ? Array.from(caracteres.segment(palabra), ({ segment }) => segment) : Array.from(palabra);
        for (const segment of segmentos) {
          if (medir(segment, negrita) > restante && restante < ancho) salto();
          agregar(segment, negrita);
        }
      }
    }
  }
  return lineas;
}

export async function generarReportePng(data: ReporteDiarioConsolidado, centroId?: string): Promise<Blob> {
  const canvas = document.createElement("canvas");
  const contexto = canvas.getContext("2d");
  if (!contexto) throw new Error("Canvas 2D no disponible.");
  const ctx = contexto;
  const centros = centroId === undefined ? data.pisciculturas : data.pisciculturas.filter((centro) => centro.pisciculturaId === centroId);
  if (centroId !== undefined && centros.length !== 1) throw new Error("El centro no figura en el período confirmado.");

  // Layout medido antes de reservar el canvas. Nunca recorta ni rellena con elipsis.
  const individual = centroId !== undefined;
  const columnas = individual ? 1 : 2;
  const ancho = individual ? 880 : 1224;
  const anchoContenido = ancho - 2 * margen;
  const anchoCentro = (anchoContenido - separacion * (columnas - 1)) / columnas;
  const operaciones: (() => void)[] = [];
  const caja = (x: number, y: number, w: number, h: number, fill: string, stroke?: string) => {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.strokeRect(x + .5, y + .5, w - 1, h - 1);
    }
  };
  function texto(
    x: number, y: number, w: number, partes: string | readonly FragmentoNovedad[],
    tamano = 15, color = tinta, cursiva = false, alinearDerecha = false,
  ) {
    const medir = (valor: string, bold?: boolean) => {
      ctx.font = font(tamano, bold, cursiva);
      return ctx.measureText(valor).width;
    };
    const lineas = envolverReporte(medir, typeof partes === "string" ? [{ texto: partes }] : partes, w);
    const interlineado = tamano + 6;
    operaciones.push(() => {
      ctx.fillStyle = color;
      ctx.textBaseline = "top";
      lineas.forEach((linea, i) => {
        let izquierda = alinearDerecha
          ? x + w - linea.reduce((total, parte) => total + medir(parte.texto, parte.negrita), 0)
          : x;
        for (const { texto, negrita } of linea) {
          ctx.font = font(tamano, negrita, cursiva);
          ctx.fillText(texto, izquierda, y + i * interlineado);
          izquierda += ctx.measureText(texto).width;
        }
      });
    });
    return y + lineas.length * interlineado;
  }
  function campo(x: number, y: number, w: number, label: string, valor: string) {
    return texto(x, y, w, [{ texto: `${label}: `, negrita: true }, { texto: valor }]);
  }
  function anchoNegrita(valor: string, tamano: number) {
    ctx.font = font(tamano, true);
    return Math.ceil(ctx.measureText(valor).width);
  }
  function textoEnmarcado(x: number, top: number, w: number, valor: string, tamano: number, pad: number, radio: number) {
    operaciones.push(() => {
      const h = fin - top;
      if (typeof ctx.roundRect !== "function") {
        caja(x, top, w, h, acentoSuave, bordeTeal);
        return;
      }
      ctx.beginPath();
      ctx.roundRect(x + .5, top + .5, w - 1, h - 1, radio);
      ctx.fillStyle = acentoSuave;
      ctx.fill();
      ctx.strokeStyle = bordeTeal;
      ctx.stroke();
    });
    const fin = texto(x + pad, top + 5, w - 2 * pad, [{ texto: valor, negrita: true }], tamano, "#115e63") + 4;
    return fin;
  }
  function textoSuave(x: number, top: number, w: number, label: string, valor: string) {
    let fin = top;
    operaciones.push(() => caja(x, top, w, fin - top, fondoSuave, borde));
    const encabezado = texto(x + 8, top + 6, w - 16, [{ texto: label, negrita: true }], 12, tenue);
    fin = texto(x + 8, encabezado, w - 16, valor, 14) + 6;
    return fin;
  }
  function turnoCelda(x: number, top: number, w: number, label: string, valor: string, altura: () => number) {
    operaciones.push(() => caja(x, top, w, altura(), acentoSuave, bordeTeal));
    const etiqueta = texto(x + 8, top + 8, w - 16, [{ texto: label, negrita: true }], 12, acento);
    const fin = texto(x + 8, etiqueta + 2, w - 16, valor || SIN_ASIGNAR, 15, valor ? tinta : tenue, !valor);
    return fin + 8;
  }
  function turnos(centro: ReporteCentro, x: number, top: number, w: number) {
    const gap = 8;
    const columna = (w - 2 * gap) / 3;
    let fin = top;
    for (const [i, [key, label]] of TURNOS_REPORTE.entries()) {
      fin = Math.max(fin, turnoCelda(x + i * (columna + gap), top, columna,
        label.toUpperCase(), centro[key] ?? "", () => fin - top));
    }
    return fin;
  }
  function badge(x: number, y: number, max: number, valor: string, fill: string, color: string) {
    ctx.font = font(12, true);
    const ancho = Math.min(max, Math.ceil(ctx.measureText(valor).width) + 14);
    let fin = y;
    operaciones.push(() => caja(x, y, ancho, fin - y, fill));
    fin = texto(x + 7, y + 4, ancho - 14, [{ texto: valor, negrita: true }], 12, color) + 2;
    return { ancho, fin };
  }
  function encabezadoEvento(evento: ReturnType<typeof presentacionEvento>, x: number, top: number, w: number) {
    const { tipo, estado, corte, tono, titulo, area, valor, comentario } = evento;
    const primero = badge(x, top, w / 3, tipo, tono.suave, tono.tinta);
    const segundo = badge(x + primero.ancho + 5, top, w / 4, estado, estado === "En curso" ? acentoSuave : "#e2e8f0", tinta);
    const inicioCorte = x + primero.ancho + segundo.ancho + 12;
    const finCorte = texto(inicioCorte, top + 4, x + w - inicioCorte,
      [{ texto: corte, negrita: true }], 13, tinta, false, true);
    const topIdentidad = Math.max(primero.fin, segundo.fin, finCorte) + 5;
    const textoValor = valor ? `VALOR: ${valor}` : null;
    const textoArea = area ? `Área: ${area}` : null;
    const padValor = 8;
    const anchoValor = textoValor ? Math.min(w, anchoNegrita(textoValor, 14) + 2 * padValor) : 0;
    const gap = 12;
    const anchoNaturalIdentidad = Math.max(anchoNegrita(titulo, 17), textoArea ? anchoNegrita(textoArea, 14) : 0);
    // Mantener juntos título y área; permitir que envuelvan si queda espacio suficiente.
    const enLinea = anchoValor > 0 && anchoValor + gap + Math.min(anchoNaturalIdentidad, w * 0.6) <= w;
    const anchoIdentidad = enLinea ? w - anchoValor - gap : w;
    const finTitulo = texto(x, topIdentidad, anchoIdentidad, [{ texto: titulo, negrita: true }], 17);
    const finIdentidad = textoArea
      ? texto(x, finTitulo, anchoIdentidad, [{ texto: textoArea, negrita: true }], 14, acento)
      : finTitulo;
    const finValor = textoValor
      ? textoEnmarcado(x + w - anchoValor, enLinea ? topIdentidad : finIdentidad + 3, anchoValor, textoValor, 14, padValor, 5)
      : finIdentidad;
    const fin = Math.max(finIdentidad, finValor);
    return comentario ? textoSuave(x, fin + 5, w, "Comentario", comentario) : fin;
  }
  function detalleIndividual(evento: ReporteEvento, x: number, top: number, w: number) {
    const gap = 12;
    const celda = (w - gap) / 2;
    const campos = camposEvento(evento).flatMap(([label, valor]) => valor ? [[label, valor] as const] : []);
    let y = top;
    for (let i = 0; i < campos.length; i += 2) {
      const fila = y;
      y = Math.max(...campos.slice(i, i + 2).map(([label, valor], columna) => {
        const izquierda = x + columna * (celda + gap);
        const finEtiqueta = texto(izquierda, fila, celda, label.toLocaleUpperCase("es-CL"), 12, tenue);
        return texto(izquierda, finEtiqueta, celda, [{ texto: valor, negrita: true }], 14);
      })) + 6;
    }
    return y - 6;
  }
  function tarjeta(centro: ReporteCentro, x: number, top: number) {
    const relleno = 16;
    let y = top;
    const izquierda = x + relleno;
    const interior = anchoCentro - 2 * relleno;
    operaciones.push(() => caja(x, top, anchoCentro, y - top, superficie, borde));
    let finBarra = top;
    operaciones.push(() => caja(x, top, anchoCentro, finBarra - top, acento));
    finBarra = texto(izquierda, top + 10, interior, [{ texto: centro.nombre, negrita: true }], 22, superficie) + 10;
    if (!centro.activa) {
      finBarra = badge(izquierda, finBarra - 6, interior, "Centro histórico (inactivo)", superficie, acento).fin + 8;
    }
    y = finBarra + 10;
    y = turnos(centro, izquierda, y, interior);
    y = texto(izquierda, y + 8, interior, [{ texto: "Novedades", negrita: true }]);
    for (const { vineta, partes } of lineasNovedades(centro.novedades || sinDato)) {
      if (vineta) texto(izquierda, y, 16, "•");
      y = texto(izquierda + (vineta ? 16 : 0), y, interior - (vineta ? 16 : 0), partes);
    }
    y = texto(izquierda, y + 12, interior, [{ texto: etiquetaFallas(centro.eventos.length), negrita: true }]);
    if (!centro.eventos.length) {
      const inicio = y;
      operaciones.push(() => caja(izquierda, inicio, interior, finVacio - inicio, fondoSuave, borde));
      const finVacio = texto(izquierda + 8, inicio + 6, interior - 16, EVENTOS_VACIO, 14, tenue) + 6;
      y = finVacio;
    }
    for (const evento of centro.eventos) {
      const inicio = y + 6;
      let fin = inicio + 10;
      const visual = presentacionEvento(evento);
      operaciones.push(() => {
        caja(izquierda, inicio, interior, fin - inicio, superficie, borde);
        caja(izquierda, inicio, 4, fin - inicio, visual.tono.borde);
      });
      const lado = izquierda + 13;
      const anchoEvento = interior - 23;
      fin = encabezadoEvento(visual, lado, fin, anchoEvento);
      if (individual) fin = detalleIndividual(evento, lado, fin + 8, anchoEvento);
      else {
        fin += 5;
        const datos = [...resumenEvento(evento), ["Parámetro", evento.parametro ? parametroEvento(evento) : null]] as const;
        for (const [label, valor] of datos) {
          if (valor) fin = texto(lado, fin, anchoEvento, [{ texto: `${label}: `, negrita: true }, { texto: valor }], 13);
        }
      }
      fin += 10;
      y = fin;
    }
    y += relleno;
    return y;
  }

  const { titulo, fecha, rango, responsables } = cabeceraExportacion(data.cabecera);
  let y = texto(margen, margen, anchoContenido, [{ texto: titulo, negrita: true }], 25, acento);
  y = campo(margen, y + 6, anchoContenido, ETIQUETA_FECHA_REPORTE, fecha);
  const textoRango = `${ETIQUETA_RANGO_REPORTE}: ${rango}`;
  const padRango = 12;
  const anchoRango = Math.min(anchoContenido, anchoNegrita(textoRango, 15) + 2 * padRango);
  y = textoEnmarcado(margen, y + 2, anchoRango, textoRango, 15, padRango, 15);
  const topResponsables = y + 6;
  let finResponsables = topResponsables;
  operaciones.push(() => caja(margen, topResponsables, anchoContenido, finResponsables - topResponsables, acentoSuave, bordeTeal));
  const topNombres = texto(margen + 10, topResponsables + 8, anchoContenido - 20,
    [{ texto: "Responsables", negrita: true }], 15, acento);
  const anchoResp = (anchoContenido - 40) / 3;
  finResponsables = Math.max(...responsables.map(([label, valor], i) => {
    const x = margen + 10 + i * (anchoResp + 10);
    const finEtiqueta = texto(x, topNombres + 2, anchoResp, [{ texto: label, negrita: true }], 12, acento);
    return texto(x, finEtiqueta, anchoResp, valor, 14);
  })) + 8;
  y = finResponsables;
  y += separacion;
  if (!centros.length) y = texto(margen, y, anchoContenido, "No hay pisciculturas para este período.");
  for (let i = 0; i < centros.length; i += columnas) {
    const top = y;
    y = Math.max(...centros.slice(i, i + columnas).map((centro, columna) =>
      tarjeta(centro, margen + columna * (anchoCentro + separacion), top))) + separacion;
  }
  const alto = y + margen;
  if (alto * escala > 32767) throw new Error("El reporte supera el tamaño de una imagen. Usa PNG por piscicultura o PDF.");
  canvas.width = ancho * escala;
  canvas.height = alto * escala;
  ctx.scale(escala, escala);
  caja(0, 0, ancho, alto, fondo);
  operaciones.forEach((dibujar) => dibujar());
  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => blob?.size ? resolve(blob) : reject(new Error("El navegador no pudo generar el PNG completo.")), mime,
  ));
}

export function descargarReportePng(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  document.body.append(enlace);
  try {
    enlace.click();
  } finally {
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

// Llamar directamente desde el gesto, usando la promesa de la cola y Canvas
// como representación del ClipboardItem; nunca intentar eludir un permiso.
export async function entregarReportePng(
  archivo: Promise<{ blob: Blob; nombre: string }>, copiar: boolean,
): Promise<"copiado" | "descargado" | "fallback"> {
  if (copiar && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    const contenido = archivo.then(({ blob }) => blob);
    // Algunos navegadores rechazan write antes de consumir el contenido.
    void contenido.catch(() => {});
    try {
      await navigator.clipboard.write([new ClipboardItem({ [mime]: contenido })]);
      await archivo;
      return "copiado";
    } catch {
      // El mismo archivo se descarga sin regenerarlo si no se pudo copiar.
    }
  }
  const { blob, nombre } = await archivo;
  descargarReportePng(blob, nombre);
  return copiar ? "fallback" : "descargado";
}
