import { useRef, useState } from "react";
import { buttonSecondary } from "@/components/eventos/evento-styles";
import { FRY_SENSORES, HORAS, type Codigo, type Hora, type Sistema } from "@/lib/parametros-rutina/constants";
import type { JornadaParametrosDia } from "@/lib/parametros-rutina/queries";
import { destinoFila } from "./autosave";
import { panel } from "./cabecera-jornada";
import { DialogoOxigeno, type SeleccionOxigeno } from "./dialogo-oxigeno";
import { EntradaDecimal } from "./entrada-decimal";
import {
  claveMedicion, coberturaOxigeno, columnasTabla, esDerivado, flujoEfectivo, parametroLabel, sistemasLabel, valorMedicion,
  type Columna,
} from "./modelo";
import type { useJornada } from "./use-jornada";

type Editor = ReturnType<typeof useJornada>;
type Resumen = JornadaParametrosDia["promedios"][number]["parametros"];
const th = "border-b border-border px-3 py-2 text-left text-xs font-semibold";
const td = "border-b border-border px-3 py-2 align-top";
const media = "font-mono text-sm tabular-nums";
const titulos: Record<Codigo, string> = { TEMP: "Temp", PH: "pH", SALINIDAD: "Salinidad", O2: "O₂" };

function FilaMediciones({ hora, sistema, editor, columnas, puntos, promedio, abrir }: {
  hora: Hora; sistema: Sistema; editor: Editor; columnas: Columna[]; puntos: Columna[]; promedio?: string | null;
  abrir: (seleccion: SeleccionOxigeno) => void;
}) {
  const muestra = editor.dia?.muestras.find((item) => item.sistema === sistema && item.hora === hora);
  const fry = sistema === "ONGROWING" ? editor.dia?.muestras.find((item) => item.sistema === "FRY" && item.hora === hora) : undefined;
  const borrador = editor.filas[hora];
  const flujo = flujoEfectivo(sistema, muestra, borrador);
  const fila = `${sistemasLabel[sistema]}, ${hora}`;
  const destino = destinoFila(sistema, hora);
  const cobertura = coberturaOxigeno(puntos, muestra, borrador);
  const conEstanques = sistema !== "HATCHERY" && sistema !== "FRY";

  return <tr className="even:bg-background/60">
    <th scope="row" className={`${td} bg-inherit text-left font-mono text-sm`}>{hora}</th>
    {sistema === "ONGROWING" && <td className={`${td} text-center`}>
      <input type="checkbox" checked={flujo} disabled={editor.noBotones} className="mt-2 size-4 accent-accent"
        aria-label={`Flujo abierto, ${fila}`} data-flujo-hora={hora}
        onChange={(event) => editor.editar({ tipo: "flujo", sistema, hora, valor: event.currentTarget.checked }, true)} />
    </td>}
    {columnas.map((columna) => {
      const { codigo, punto } = columna;
      const clave = claveMedicion(columna);
      const derivable = esDerivado(sistema, codigo);
      if (flujo && derivable) return <td key={clave} className={`${td} min-w-24`}>
        <span className={media}>{valorMedicion(fry, codigo, punto) ?? "—"}</span>
        <span className="block text-xs text-muted">De Fry</span>
      </td>;
      const texto = borrador?.valores[clave] ?? valorMedicion(muestra, codigo, punto) ?? "";
      const label = `${parametroLabel[codigo]}${sistema === "FRY" && codigo === "O2" ? ` ${punto}` : ""}, ${fila}`;
      return <td key={clave} className={`${td} min-w-24`}>
        <EntradaDecimal label={label} texto={texto} soloLectura={editor.noEditable}
          alEditar={(valor) => editor.editar({ tipo: "medicion", sistema, hora, codigo, punto, valor })}
          alConfirmar={() => editor.vaciar(destino)}
          alSalir={(event) => {
            // El clic en el flujo de esta fila tiene prioridad sobre el blur manual.
            if (derivable && !flujo && event.relatedTarget?.getAttribute("data-flujo-hora") === hora) return;
            editor.vaciar(destino);
          }} />
      </td>;
    })}
    {sistema !== "HATCHERY" && <td className={`${td} ${media} whitespace-nowrap`}>{promedio ?? "—"}</td>}
    {conEstanques && <td className={td}>
      <button type="button" className={`${buttonSecondary} px-2 py-1.5 whitespace-nowrap`} aria-haspopup="dialog"
        aria-label={`O₂ (${cobertura.presentes}/${cobertura.total}), estanques activos con lectura, ${fila}`}
        onClick={(event) => abrir({ hora, disparador: event.currentTarget })}>O₂ ({cobertura.presentes}/{cobertura.total})</button>
    </td>}
  </tr>;
}

export function TablaJornada({ sistema, editor, puntos, resumen }: { sistema: Sistema; editor: Editor; puntos: Columna[]; resumen: Resumen }) {
  const [seleccion, setSeleccion] = useState<SeleccionOxigeno>();
  const titulo = useRef<HTMLHeadingElement>(null);
  const unidad = (codigo: Codigo) => editor.dia?.catalogo.find((item) => item.codigo === codigo)?.unidad;
  const columnas = columnasTabla(sistema);
  const oxigeno = resumen.find(({ codigo }) => codigo === "O2");
  const ongrowing = sistema === "ONGROWING";
  const fry = sistema === "FRY";
  const conEstanques = sistema !== "HATCHERY" && !fry;
  const horasRetiradasFry = fry ? HORAS.filter((hora) => editor.dia?.muestras
    .find((muestra) => muestra.sistema === "FRY" && muestra.hora === hora)?.mediciones
    .some((medicion) => medicion.codigo === "O2" && puntos.some((p) => p.retirada && p.punto === medicion.punto))) : [];
  return <section className={panel} aria-labelledby="titulo-tabla">
    <h2 ref={titulo} tabIndex={-1} id="titulo-tabla" className="text-base font-semibold">Mediciones · {sistemasLabel[sistema]}</h2>
    <p id="ayuda-tabla" className="mt-1 mb-3 text-sm text-muted">Las entradas se guardan automáticamente. Usa Tab o Enter; un campo vacío no equivale a cero.</p>
    {ongrowing && <p className="mb-3 text-sm text-muted">Al abrir el flujo se eliminan las lecturas propias de Temp, pH y Salinidad de esa hora y se muestran las guardadas en Fry. O₂ sigue siendo propio.</p>}
    <div role="region" aria-labelledby="titulo-tabla" aria-describedby="ayuda-tabla" tabIndex={0}
      className="overflow-x-auto rounded-md border border-border focus-visible:outline-2 focus-visible:outline-accent">
      <table className="w-full border-collapse">
        <caption className="sr-only">Seis horarios de medición en {sistemasLabel[sistema]}</caption>
        <thead className="bg-background">
          <tr>
            <th scope="col" className={th}>Hora</th>
            {ongrowing && <th scope="col" className={th}>Flujo</th>}
            {columnas.map((columna) => {
              const sensor = fry && FRY_SENSORES.find((item) => item === columna.punto);
              const estanque = sensor ? editor.configuracion?.fryEstanques[sensor]?.trim() : undefined;
              return <th scope="col" className={`${th} whitespace-nowrap`} key={claveMedicion(columna)}>
                {sensor || titulos[columna.codigo]}
                {unidad(columna.codigo) && <span className="ml-1 font-normal text-muted">({unidad(columna.codigo)})</span>}
                {estanque && <span className="block font-normal text-muted">{estanque}</span>}
              </th>;
            })}
            {sistema !== "HATCHERY" && <th scope="col" className={`${th} whitespace-nowrap`}>Prom O₂{unidad("O2") && ` (${unidad("O2")})`}</th>}
            {conEstanques && <th scope="col" className={th}>O₂</th>}
          </tr>
        </thead>
        <tbody>
          {HORAS.map((hora, indice) => <FilaMediciones key={hora} hora={hora} sistema={sistema} editor={editor}
            columnas={columnas} puntos={puntos} promedio={oxigeno?.horas[indice].formato} abrir={setSeleccion} />)}
        </tbody>
        <tfoot className="bg-accent-soft">
          <tr>
            <th scope="row" className="px-3 py-3 text-left text-sm">Promedios diarios</th>
            <td className="px-3 py-3" colSpan={columnas.length + Number(ongrowing) + Number(sistema !== "HATCHERY") + Number(conEstanques)}>
              <dl className="flex flex-wrap gap-x-6 gap-y-2">
                {resumen.map((parametro) => <div key={parametro.codigo} className="text-sm">
                  <dt className="font-medium">{parametroLabel[parametro.codigo]}{unidad(parametro.codigo) ? ` (${unidad(parametro.codigo)})` : ""}</dt>
                  <dd><span className={media}>{parametro.formato ?? "—"}</span> <span className="text-xs text-muted">
                    {parametro.cobertura.presentes}/{parametro.cobertura.total} horarios</span></dd>
                </div>)}
              </dl>
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
    {sistema !== "HATCHERY" && <p className="mt-3 text-xs text-muted">El promedio incluye las lecturas de puntos retirados. La cobertura de O₂ cuenta solo los activos con lectura.</p>}
    {horasRetiradasFry.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted">Lecturas retiradas de Fry</span>
      {horasRetiradasFry.map((hora) => <button key={hora} type="button" aria-haspopup="dialog"
        aria-label={`Lecturas retiradas de Fry, ${hora}`} className={`${buttonSecondary} px-2 py-1 text-xs`}
        onClick={(event) => setSeleccion({ hora, disparador: event.currentTarget })}>{hora}</button>)}
    </div>}
    {sistema !== "HATCHERY" && seleccion && <DialogoOxigeno sistema={sistema} seleccion={seleccion} columnas={puntos}
      promedio={oxigeno?.horas.find(({ hora }) => hora === seleccion.hora)?.formato} focoAlternativo={titulo}
      editor={editor} alCerrar={() => setSeleccion(undefined)} />}
  </section>;
}
