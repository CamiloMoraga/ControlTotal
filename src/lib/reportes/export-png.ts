import { lineasNovedades, type FragmentoNovedad } from "./novedades-ui";
import {
  cabeceraExportacion, camposTecnicosReporte, detalleVisualReporte, estadoCentroReporte, etiquetaFallas,
  ETIQUETA_RANGO_REPORTE, EVENTOS_VACIO, indicadoresReporte, paletaReporte as p, resumenEvento, SIN_ASIGNAR,
  sinDato, SUBTITULO_GENERAL, SUBTITULO_INDIVIDUAL, tonosBadgeCentroReporte, tonosKpiReporte, tonosReporte, TURNOS_REPORTE,
  type ReporteCentro, type ReporteEvento,
} from "./presentation";
import type { ReporteDiarioConsolidado } from "./queries";

const mime = "image/png";
const escala = 2;
const maxDimension = 32767;
const margen = 24;
const separacion = 16;
const fuente = "Arial, Helvetica, sans-serif";
const mono = "Consolas, 'Courier New', monospace";
const caracteres = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("es", { granularity: "grapheme" }) : null;

export function nombreReportePng(fecha: string, centro?: Pick<ReporteCentro, "nombre">) {
  const slug = centro && centro.nombre.normalize("NFD").replace(/\p{M}/gu, "")
    .toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");
  return `reporte-${centro ? slug || "piscicultura" : "control-total"}-${fecha}.png`;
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

type Letra = { size?: number; color?: string; bold?: boolean; mono?: boolean; italic?: boolean };
type Marco = { fondo: string; borde?: string; radio?: number; pad?: number };
type Bloque = (x: number, y: number, w: number) => number;

function comprobarAltura(alto: number) {
  if (alto * escala > maxDimension) {
    throw new Error("El reporte supera el tamaño de una imagen. Usa PNG por piscicultura o PDF.");
  }
}

// Primero se mide y se encolan las capas en orden; el bitmap se reserva una sola vez.
function dibujoReporte(ctx: CanvasRenderingContext2D) {
  const operaciones: (() => void)[] = [];
  function medir(valor: string, letra: Letra, bold = letra.bold) {
    ctx.font = `${letra.italic ? "italic " : ""}${bold ? 700 : 400} ${letra.size ?? 15}px ${letra.mono ? mono : fuente}`;
    return ctx.measureText(valor).width;
  }
  function texto(x: number, y: number, w: number, entrada: string | readonly FragmentoNovedad[], letra: Letra = {}) {
    const partes = typeof entrada === "string" ? [{ texto: entrada, negrita: letra.bold }] : entrada;
    const lineas = envolverReporte((valor, bold) => medir(valor, letra, bold), partes, w);
    const interlineado = (letra.size ?? 15) + 6;
    const fin = y + lineas.length * interlineado;
    comprobarAltura(fin);
    operaciones.push(() => {
      ctx.fillStyle = letra.color ?? p.on;
      ctx.textBaseline = "top";
      lineas.forEach((linea, i) => {
        let izquierda = x;
        for (const { texto, negrita } of linea) {
          const avance = medir(texto, letra, negrita);
          ctx.fillText(texto, izquierda, y + i * interlineado);
          izquierda += avance;
        }
      });
    });
    return fin;
  }
  function caja(x: number, y: number, w: number, h: number, { fondo, borde, radio = 0 }: Marco) {
    ctx.fillStyle = fondo;
    if (radio && typeof ctx.roundRect === "function") {
      ctx.beginPath();
      ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, radio);
      ctx.fill();
      if (borde) {
        ctx.strokeStyle = borde;
        ctx.stroke();
      }
    } else {
      ctx.fillRect(x, y, w, h);
      if (borde) {
        ctx.strokeStyle = borde;
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      }
    }
  }
  function panel(x: number, y: number, w: number, marco: Marco, contenido: Bloque, piso?: () => number) {
    const pad = marco.pad ?? 12;
    operaciones.push(() => caja(x, y, w, Math.max(fin, piso?.() ?? fin) - y, marco));
    const fin = contenido(x + pad, y + pad, w - 2 * pad) + pad;
    return fin;
  }
  function anchoPill(valor: string, letra: Letra) {
    return anchoTexto(valor, { size: 13, ...letra, bold: true }) + 20;
  }
  function anchoTexto(valor: string, letra: Letra) {
    return Math.ceil(medir(valor, letra));
  }
  function cabeEnUnaLinea(partes: readonly FragmentoNovedad[], ancho: number) {
    return partes.reduce((ancho, parte) => ancho + medir(parte.texto, {}, parte.negrita), 0) <= ancho;
  }
  function pill(x: number, y: number, w: number, valor: string, fondo: string, color: string, letra: Letra = {}, borde?: string) {
    return panel(x, y, Math.min(w, anchoPill(valor, letra)), { fondo, borde, radio: 16, pad: 10 },
      (x, y, w) => texto(x, y, w, valor, { size: 13, color, ...letra, bold: true }));
  }
  function insignia(x: number, y: number) {
    operaciones.push(() => {
      caja(x, y, 32, 32, { fondo: p.primary, radio: 6 });
      ctx.beginPath();
      ctx.moveTo(x + 6, y + 16);
      ctx.lineTo(x + 11, y + 16);
      ctx.lineTo(x + 14, y + 9);
      ctx.lineTo(x + 18, y + 23);
      ctx.lineTo(x + 21, y + 16);
      ctx.lineTo(x + 26, y + 16);
      ctx.lineWidth = 2;
      ctx.strokeStyle = p.white;
      ctx.stroke();
      ctx.lineWidth = 1;
    });
  }
  return { operaciones, texto, caja, panel, pill, anchoPill, anchoTexto, cabeEnUnaLinea, insignia };
}

export async function generarReportePng(data: ReporteDiarioConsolidado, centroId?: string): Promise<Blob> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D no disponible.");
  const individual = centroId !== undefined;
  const centros = individual ? data.pisciculturas.filter((centro) => centro.pisciculturaId === centroId) : data.pisciculturas;
  if (individual && centros.length !== 1) throw new Error("El centro no figura en el período confirmado.");

  const ancho = individual ? 880 : 1224;
  const anchoContenido = ancho - 2 * margen;
  const { operaciones, texto, caja, panel, pill, anchoPill, anchoTexto, cabeEnUnaLinea, insignia } = dibujoReporte(ctx);
  const blanco: Marco = { fondo: p.white, borde: p.outline, radio: 12 };
  const bajo: Marco = { ...blanco, fondo: p.low, radio: 8, pad: 10 };
  const etiqueta: Letra = { size: 12, color: p.variant, bold: true };
  const destacado: Letra = { bold: true, color: p.primary };

  function fila(x: number, top: number, w: number, pesos: readonly number[], celdas: readonly ((x: number, y: number, w: number, fin: () => number) => number)[]) {
    const gap = 8;
    const libre = w - gap * (pesos.length - 1);
    const total = pesos.reduce((suma, peso) => suma + peso, 0);
    let izquierda = x, fin = top;
    for (const [i, peso] of pesos.entries()) {
      const ancho = libre * peso / total;
      fin = Math.max(fin, celdas[i]?.(izquierda, top, ancho, () => fin) ?? top);
      izquierda += ancho + gap;
    }
    return fin;
  }
  function campo(
    x: number, y: number, w: number, nombre: string, valor: string,
    color: string = p.variant, cursiva = false, colorValor: string = p.on,
  ) {
    const fin = texto(x, y, w, nombre.toLocaleUpperCase("es-CL"), { ...etiqueta, color });
    return texto(x, fin, w, valor, {
      italic: cursiva, bold: !cursiva, color: colorValor,
      mono: nombre === "Inicio" || nombre === "Fin" || nombre === "N° Ocurrencias",
    });
  }
  type EstiloRotulo = "critico" | "abierto" | "cerrado" | "blanco" | "normal";
  function rotulos(x: number, top: number, w: number, items: readonly [string, EstiloRotulo][]) {
    let izquierda = x, y = top, fin = top;
    for (const [valor, modo] of items) {
      const ancho = Math.min(w, anchoPill(valor, {}));
      if (izquierda + ancho > x + w && izquierda !== x) {
        y = fin + 6;
        izquierda = x;
      }
      const tono = modo === "critico" ? { fondo: p.criticalBadge, color: p.onCritical }
        : modo === "abierto" || modo === "cerrado" ? { fondo: tonosReporte[modo].pill, color: tonosReporte[modo].texto }
          : modo === "blanco" ? { fondo: p.white, color: p.primary, borde: p.outline }
            : { fondo: p.soft, color: p.onSoft };
      fin = Math.max(fin, pill(izquierda, y, ancho, valor, tono.fondo, tono.color, {}, tono.borde));
      izquierda += ancho + 6;
    }
    return fin;
  }
  function identidadEvento(x: number, y: number, w: number, visual: ReturnType<typeof detalleVisualReporte>, critico: boolean) {
    const items: [string, EstiloRotulo][] = individual
      ? [[`${visual.tipo} · ${visual.estado}`, visual.estadoVisual]]
      : [[visual.tipo, critico ? "critico" : "normal"], [visual.estado, visual.estadoVisual]];
    if (individual && visual.condicion) items.push([`Condición: ${visual.condicion}`, "normal"]);
    if (visual.area) items.push([`Área: ${visual.area}`, "blanco"]);
    const letraCorte = { mono: true };
    const anchoCorte = anchoPill(visual.corte, letraCorte);
    const anchoRotulos = w - anchoCorte - 8;
    const alLado = anchoRotulos >= w / 2;
    const finRotulos = rotulos(x, y, alLado ? anchoRotulos : w, items);
    const finCorte = pill(x + (alLado ? w - anchoCorte : 0), alLado ? y : finRotulos + 4,
      Math.min(w, anchoCorte), visual.corte, p.white, tonosReporte[visual.estadoVisual].texto, letraCorte, p.outline);
    if (!visual.total) return Math.max(finRotulos, finCorte);
    return texto(x, Math.max(finRotulos, finCorte) + 3, w, `Duración total: ${visual.total}`,
      { size: 13, mono: true, color: tonosReporte[visual.estadoVisual].texto });
  }
  function cabecera(x: number, y: number, w: number) {
    const datos = cabeceraExportacion(data.cabecera);
    const subtitulo = individual ? SUBTITULO_INDIVIDUAL : SUBTITULO_GENERAL;
    const letraTitulo = { ...destacado, size: 25 };
    const letraSubtitulo = { color: p.variant };
    const letraFecha = { mono: true };
    const anchoIdentidad = 44 + Math.max(anchoTexto(datos.titulo, letraTitulo), anchoTexto(subtitulo, letraSubtitulo));
    const emision = `Emisión: ${datos.fecha}`;
    const rango = `${ETIQUETA_RANGO_REPORTE}: ${datos.rango}`;
    const anchoEmision = anchoPill(emision, letraFecha);
    const anchoRango = anchoPill(rango, letraFecha);
    const anchoAmbas = anchoEmision + 8 + anchoRango;
    const espacioFechas = w - anchoIdentidad - 16;
    const alLado = espacioFechas >= Math.max(anchoRango, anchoEmision);
    const anchoFechas = alLado ? espacioFechas : w;
    const anchoTextoIdentidad = (alLado ? anchoIdentidad : w) - 44;
    insignia(x, y);
    const finTitulo = texto(x + 44, y, anchoTextoIdentidad, datos.titulo, letraTitulo);
    const finIdentidad = Math.max(y + 32, texto(x + 44, finTitulo, anchoTextoIdentidad, subtitulo, letraSubtitulo));
    const topFechas = alLado ? y : finIdentidad + 8;
    const juntas = anchoAmbas <= anchoFechas;
    const anchoCajaEmision = Math.min(anchoEmision, anchoFechas);
    const anchoCajaRango = Math.min(anchoRango, anchoFechas);
    const xRango = x + w - anchoCajaRango;
    const xEmision = juntas ? xRango - 8 - anchoCajaEmision : x + w - anchoCajaEmision;
    const finEmision = pill(xEmision, topFechas, anchoCajaEmision, emision, p.low, p.on, letraFecha, p.outline);
    const finRango = pill(xRango, juntas ? topFechas : finEmision + 6, anchoCajaRango, rango, p.soft, p.onSoft, letraFecha);
    y = Math.max(finIdentidad, finEmision, finRango);
    // La cabecera confirmada sigue disponible en el PNG por centro.
    return panel(x, y + 10, w, bajo, (x, y, w) => {
      y = texto(x, y, w, "RESPONSABLES", destacado) + 3;
      return fila(x, y, w, [1, 1, 1], datos.responsables.map(([label, valor]) => (x, y, w) => campo(x, y, w, label, valor)));
    });
  }
  function kpis(x: number, y: number, w: number) {
    return fila(x, y, w, [1, 1, 1, 1], indicadoresReporte(centros).map(({ key, label, valor }) => (x, y, w, fin) => {
      const tono = key === "activos" || key === "sinFallas" ? tonosKpiReporte[key] : null;
      return panel(x, y, w, { ...blanco, fondo: tono?.fondo ?? p.white, borde: tono?.borde ?? p.outline }, (x, y, w) => {
        y = texto(x, y, w, label, { bold: true, color: tono?.texto ?? p.on });
        return texto(x, y, w, String(valor), { size: 27, bold: true, mono: true, color: tono?.texto ?? p.primary });
      }, fin);
    }));
  }
  function contenidoNovedades(centro: ReporteCentro) {
    return lineasNovedades(centro.novedades?.trim() ? centro.novedades : sinDato);
  }
  function novedades(centro: ReporteCentro, x: number, y: number, w: number, fin?: () => number) {
    return panel(x, y, w, bajo, (x, y, w) => {
      y = texto(x, y, w, "NOVEDADES", etiqueta);
      for (const { vineta, partes } of contenidoNovedades(centro)) {
        const sangria = vineta ? 16 : 0;
        if (vineta) texto(x, y, sangria, "•");
        y = texto(x + sangria, y, w - sangria, partes);
      }
      return y;
    }, fin);
  }
  function fichaEvento(evento: ReporteEvento, x: number, y: number, w: number) {
    const visual = detalleVisualReporte(evento);
    const tono = tonosReporte[visual.estadoVisual];
    const critico = evento.tipo === "Falla";
    return panel(x, y, w, { ...blanco, borde: tono.borde, fondo: tono.fondo }, (x, y, w) => {
      y = identidadEvento(x, y, w, visual, critico);
      const parametro: Bloque = (x, y, w) => {
        y = texto(x, y, w, individual ? "PARÁMETRO AFECTADO" : "PARÁMETRO", etiqueta);
        y = texto(x, y, w, visual.parametro, { ...destacado, size: 17 });
        if (visual.titulo !== visual.parametro && visual.titulo !== visual.tipo) y = texto(x, y, w, visual.titulo, { size: 14 });
        return y;
      };
      const letraValor: Letra = { bold: true, mono: true, size: 21, color: visual.abierto ? p.critical : tono.texto };
      const valorMedido: Bloque = (x, y, w) => {
        const { valor } = visual;
        if (!valor) return y;
        const contenido: Bloque = (x, y, w) => texto(x, texto(x, y, w, "VALOR MEDIDO", etiqueta), w, valor, letraValor);
        return visual.abierto ? panel(x, y, w, { fondo: p.criticalSoft, radio: 4, pad: 5 }, contenido) : contenido(x, y, w);
      };
      const focal: Bloque = (x, y, w) => {
        if (!visual.valor) return parametro(x, y, w);
        const anchoValor = Math.max(anchoTexto("VALOR MEDIDO", etiqueta), anchoTexto(visual.valor, letraValor)) + 10;
        const anchoParametro = w - anchoValor - 16;
        if (!individual && anchoParametro >= w * 0.5 && !/[\r\n]/u.test(visual.valor)) {
          return Math.max(parametro(x, y, anchoParametro), valorMedido(x + w - anchoValor, y, anchoValor));
        }
        return valorMedido(x, parametro(x, y, w) + 4, w);
      };
      const comentario: Bloque = (x, y, w) => {
        y = texto(x, y, w, individual ? "COMENTARIO OPERACIONAL" : "COMENTARIO", etiqueta);
        return texto(x, y, w, visual.comentario ?? "Sin comentario registrado.", { color: p.on });
      };
      if (individual) {
        y = fila(x, y + 8, w, [1, 2], [focal, comentario].map((bloque) =>
          (x, y, w, fin) => panel(x, y, w, blanco, bloque, fin)));
      } else {
        y = panel(x, y + 8, w, blanco, focal);
        if (visual.comentario) y = panel(x, y + 6, w, blanco, comentario);
      }
      const campos = (individual ? camposTecnicosReporte(evento) : resumenEvento(evento))
        .flatMap(([label, valor]) => valor ? [[label, valor] as const] : []);
      const n = individual ? 3 : 2;
      y += 8;
      const yDivisor = y;
      operaciones.push(() => caja(x, yDivisor, w, 1, { fondo: tono.borde }));
      y += 8;
      for (let i = 0; i < campos.length; i += n) {
        y = fila(x, y, w, Array<number>(n).fill(1), campos.slice(i, i + n).map(([label, valor]) =>
          (x, y, w) => campo(x, y, w, label, valor, tono.texto, false, tono.texto))) + 5;
      }
      return y - 5;
    });
  }
  function tarjeta(centro: ReporteCentro, x: number, y: number, w: number) {
    const { estado, etiqueta: estadoTexto } = estadoCentroReporte(centro, individual);
    const tono = tonosReporte[estado];
    const badge = tonosBadgeCentroReporte[estado];
    return panel(x, y, w, { ...blanco, borde: individual || estado === "sinFallas" ? p.outline : tono.borde }, (x, y, w) => {
      if (individual) y = texto(x, y, w, "CENTRO DE CULTIVO", etiqueta);
      const letraNombre = { ...destacado, size: individual ? 29 : 22 };
      const anchoBadge = anchoPill(estadoTexto, {});
      const alLado = anchoTexto(centro.nombre, letraNombre) + 12 + anchoBadge <= w;
      const finNombre = texto(x, y, alLado ? w - anchoBadge - 12 : w, centro.nombre, letraNombre);
      y = Math.max(finNombre, pill(alLado ? x + w - anchoBadge : x, alLado ? y : finNombre + 3,
        alLado ? anchoBadge : w, estadoTexto, badge.fondo, badge.texto));
      if (!centro.activa) y = pill(x, y + 4, w, "Centro histórico (inactivo)", p.soft, p.onSoft);
      const turnos: ((x: number, y: number, w: number, fin: () => number) => number)[] = TURNOS_REPORTE.map(([key, label]) =>
        (x, y, w, fin) => panel(x, y, w, bajo, (x, y, w) =>
          campo(x, y, w, label, centro[key] || SIN_ASIGNAR, p.variant, !centro[key], centro[key] ? p.on : p.variant), fin));
      const lineas = contenidoNovedades(centro);
      const anchoCuartaTarjeta = (w - 3 * 8) / 4 - 2 * (bajo.pad ?? 12);
      const novedadCorta = individual && lineas.length === 1 &&
        anchoTexto("NOVEDADES", etiqueta) <= anchoCuartaTarjeta &&
        cabeEnUnaLinea(lineas[0].partes, anchoCuartaTarjeta - (lineas[0].vineta ? 16 : 0));
      y = novedadCorta
        ? fila(x, y + 9, w, [1, 1, 1, 1], [...turnos, (x, y, w, fin) => novedades(centro, x, y, w, fin)])
        : novedades(centro, x, fila(x, y + 9, w, [1, 1, 1], turnos) + 8, w);
      y = texto(x, y + 10, w, etiquetaFallas(centro.eventos.length), destacado);
      if (!centro.eventos.length) {
        const verde = tonosReporte.sinFallas;
        return panel(x, y + 4, w, { ...blanco, fondo: verde.fondo, borde: verde.borde }, (x, y, w) =>
          texto(x, y, w, EVENTOS_VACIO, { color: verde.texto }));
      }
      for (const evento of centro.eventos) y = fichaEvento(evento, x, y + 7, w);
      return y;
    });
  }

  let y = panel(margen, margen, anchoContenido, { ...blanco, pad: 16 }, cabecera) + separacion;
  if (!individual) {
    y = kpis(margen, y, anchoContenido) + separacion;
    y = texto(margen, y, anchoContenido, "Estado por centro", { ...destacado, size: 20 }) + 8;
  }
  if (!centros.length) y = texto(margen, y, anchoContenido, "No hay pisciculturas para este período.");
  const columnas = individual ? 1 : 2;
  const anchoCentro = (anchoContenido - separacion * (columnas - 1)) / columnas;
  for (let i = 0; i < centros.length; i += columnas) {
    const top = y;
    y = Math.max(...centros.slice(i, i + columnas).map((centro, columna) =>
      tarjeta(centro, margen + columna * (anchoCentro + separacion), top, anchoCentro))) + separacion;
  }
  const alto = Math.ceil(y + margen);
  comprobarAltura(alto);
  canvas.width = ancho * escala;
  canvas.height = alto * escala;
  ctx.scale(escala, escala);
  caja(0, 0, ancho, alto, { fondo: p.surface });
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
