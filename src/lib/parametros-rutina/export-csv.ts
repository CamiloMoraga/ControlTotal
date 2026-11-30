import { HORAS, SANTIAGO_ZONE, type Codigo } from "./constants";
import { hoySantiago } from "./dates";
import { DIAS_FICHA, DIAS_FICHA_ABREVIADOS, PARAMETROS_FICHA_LABEL, SISTEMAS_FICHA_LABEL } from "./ficha";
import type { FichaCrianzaSemanal } from "./queries";

type Celda = string | number | null;
const unidadesRespaldo: Record<Codigo, string | null> = {
  TEMP: "°C", PH: null, SALINIDAD: "ppt", O2: "mg/L",
};

// Solo los datos de texto libre necesitan neutralización; `.formato` ya es un decimal canónico.
function textoLibre(valor: string | null): string | null {
  return valor !== null && /^\s*[=+\-@\t\r\n]/u.test(valor) ? `'${valor}` : valor;
}

function fila(celdas: readonly Celda[]): string {
  return celdas.map((celda) => {
    const valor = String(celda ?? "");
    return /[;"\t\r\n]/u.test(valor) ? `"${valor.replaceAll('"', '""')}"` : valor;
  }).join(";");
}

export function serializarFichaCrianzaCsv(ficha: FichaCrianzaSemanal, emision: Date): string {
  const unidades = new Map(ficha.catalogo.map(({ codigo, unidad }) => [codigo, textoLibre(unidad)]));
  const unidadPara = (codigo: Codigo) => {
    const unidad = unidades.get(codigo);
    return unidad === undefined ? unidadesRespaldo[codigo] : unidad;
  };
  const resumen: Celda[][] = ficha.sistemas.flatMap(({ sistema, parametros }) =>
    parametros.map(({ codigo, dias, formato, cobertura }) => [
      SISTEMAS_FICHA_LABEL[sistema], PARAMETROS_FICHA_LABEL[codigo], unidadPara(codigo),
      ...dias.map((dia) => dia.formato), formato, `${cobertura.presentes}/${cobertura.total}`,
    ]));

  const detalle: Celda[][] = [];
  for (const [diaIndex, dia] of ficha.dias.entries()) {
    const responsable = textoLibre(dia.responsable);
    for (const { sistema, parametros } of ficha.sistemas) {
      for (const [horaIndex, hora] of HORAS.entries()) {
        const flujoAbierto = sistema === "ONGROWING" && dia.horasFlujoAbierto.includes(hora);
        for (const { codigo, dias } of parametros) {
          const { formato, lecturas } = dias[diaIndex].horas[horaIndex];
          // Un horario con FA sigue siendo relevante aunque no tenga ninguna lectura efectiva.
          if (formato === null && !flujoAbierto) continue;
          detalle.push([
            dia.fecha, DIAS_FICHA[diaIndex], responsable, SISTEMAS_FICHA_LABEL[sistema], hora,
            sistema === "ONGROWING" ? (flujoAbierto ? "Sí" : "No") : null,
            PARAMETROS_FICHA_LABEL[codigo], unidadPara(codigo), formato, lecturas,
          ]);
        }
      }
    }
  }

  const filas: Celda[][] = [
    ["Ficha de Crianza"],
    ["Piscicultura", "Santa Juana"],
    ["Lunes", ficha.lunes, "Domingo", ficha.domingo],
    ["Fecha de emisión", hoySantiago(emision), SANTIAGO_ZONE],
    [],
    ["Resumen Semanal"],
    // Cortar desde el final conserva DD/MM incluso con año ISO extendido.
    ["Sistema", "Parámetro", "Unidad",
      ...ficha.fechas.map((fecha, i) => `${DIAS_FICHA_ABREVIADOS[i]} ${fecha.slice(-2)}/${fecha.slice(-5, -3)}`),
      "Promedio Semanal", "Días con dato"],
    ...resumen,
    [],
    ["Detalle Horario Semanal"],
    ["Fecha", "Día", "Responsable", "Sistema", "Hora", "Flujo abierto", "Parámetro", "Unidad", "Valor", "Puntos medidos"],
    ...detalle,
  ];
  return `\uFEFF${filas.map(fila).join("\r\n")}\r\n`;
}
