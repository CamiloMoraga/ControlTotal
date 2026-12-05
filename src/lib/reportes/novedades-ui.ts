export type FragmentoNovedad = { texto: string; negrita?: boolean };

export function lineasNovedades(texto: string) {
  return texto.split(/\r\n|\r|\n/u).map((linea) => {
    const vineta = linea.startsWith("- ");
    const partes = (vineta ? linea.slice(2) : linea).split(/(\*\*[^*]+\*\*)/u);
    return { vineta, partes: partes.map((texto, i): FragmentoNovedad => i % 2
      ? { texto: texto.slice(2, -2), negrita: true } : { texto }) };
  });
}

export function editarFormatoNovedades(texto: string, inicio: number, fin: number, tipo: "negrita" | "vineta") {
  if (tipo === "negrita") {
    const seleccion = texto.slice(inicio, fin);
    const formato = seleccion.split("\n").map((linea) => linea ? `**${linea}**` : linea).join("\n") || "**texto**";
    return {
      texto: `${texto.slice(0, inicio)}${formato}${texto.slice(fin)}`,
      inicio: seleccion ? inicio : inicio + 2,
      fin: seleccion ? inicio + formato.length : inicio + 2 + "texto".length,
    };
  }
  const desde = inicio === 0 ? 0 : texto.lastIndexOf("\n", inicio - 1) + 1;
  const siguienteSalto = texto.indexOf("\n", Math.max(inicio, fin - 1));
  const hasta = siguienteSalto === -1 ? texto.length : siguienteSalto;
  const prefijo = texto.slice(desde, hasta).split("\n").map((linea) => linea.startsWith("- ") ? linea : `- ${linea}`).join("\n");
  const textoNuevo = texto.slice(0, desde) + prefijo + texto.slice(hasta);
  const inicioNuevo = inicio === fin ? inicio + prefijo.length - (hasta - desde) : desde;
  return { texto: textoNuevo, inicio: inicioNuevo, fin: inicio === fin ? inicioNuevo : desde + prefijo.length };
}
