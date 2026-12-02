"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type CSSProperties, type FormEvent } from "react";
import { alertClass, buttonPrimary, buttonSecondary, inputControlClass } from "@/components/eventos/evento-styles";
import { parametrosNavigation } from "@/lib/navigation";
import { HORAS, type Codigo, type Sistema } from "@/lib/parametros-rutina/constants";
import { parseFechaCivil } from "@/lib/parametros-rutina/dates";
import {
  DIAS_FICHA, DIAS_FICHA_ABREVIADOS, PARAMETROS_FICHA_LABEL, SISTEMAS_FICHA_LABEL,
} from "@/lib/parametros-rutina/ficha";
import type { FichaCrianzaSemanal } from "@/lib/parametros-rutina/queries";
import { copiarCapturaFicha, fechaVisible, PALETA_FICHA, TINTA_FICHA, type ResultadoCaptura } from "./captura-ficha-png";
import { fichaHref, registroHref } from "./ruta";

export type FichaSemanalVista = Omit<FichaCrianzaSemanal, "centro" | "fechas"> & { centroActivo: boolean };

type ContextoFicha = { fecha: string; hoy: string; sistema?: Sistema };
type PropsFicha = ContextoFicha & {
  ficha: FichaSemanalVista | null;
  fechaInvalida: boolean;
  emision: { iso: string; hora: string };
};
type UnidadPara = (codigo: Codigo) => string | null;
type Cobertura = { presentes: number; total: number };

const unidadesRespaldo: Record<Codigo, string | null> = { TEMP: "°C", PH: null, SALINIDAD: "ppt", O2: "mg/L" };
const enlaceTexto = "font-medium text-accent underline underline-offset-2";
const tinta: CSSProperties & { "--ficha-tinta": string } = { "--ficha-tinta": TINTA_FICHA };

function colorGrupo(sistema: Sistema): CSSProperties & { "--ficha-grupo": string; "--ficha-grupo-suave": string } {
  const [base, suave] = PALETA_FICHA[sistema];
  return { "--ficha-grupo": base, "--ficha-grupo-suave": suave };
}

const mensajesCaptura = {
  copiada: "Captura copiada al portapapeles.",
  "descarga-iniciada": "No se pudo copiar al portapapeles. Se inició la descarga del PNG.",
  "error-generacion": "No se pudo generar la captura PNG. Vuelve a intentarlo.",
  "error-descarga": "No se pudo copiar ni descargar la captura PNG. Vuelve a intentarlo.",
} satisfies Record<ResultadoCaptura, string>;

function AccionesFicha({ ficha, hoy, csv, responsables, unidadPara }: {
  ficha: FichaSemanalVista; hoy: string; csv: string; responsables: string[]; unidadPara: UnidadPara;
}) {
  const [estado, setEstado] = useState<ResultadoCaptura | "copiando" | null>(null);
  const enCurso = useRef(false);
  const copiando = estado === "copiando";

  useEffect(() => {
    if (estado !== "copiada") return;
    const timer = window.setTimeout(() => setEstado((actual) => actual === "copiada" ? null : actual), 4000);
    return () => window.clearTimeout(timer);
  }, [estado]);

  async function copiar() {
    if (enCurso.current) return;
    enCurso.current = true;
    setEstado("copiando");
    try {
      setEstado(await copiarCapturaFicha({ ficha, hoy, responsables, unidadPara }));
    } finally {
      enCurso.current = false;
    }
  }

  const mensaje = estado === "copiando" ? "Copiando…" : estado && mensajesCaptura[estado];
  const error = estado === "error-generacion" || estado === "error-descarga";
  return <>
    <a href={csv} className={buttonSecondary}>Exportar CSV (Excel)</a>
    <button type="button" className={`${buttonSecondary} aria-disabled:cursor-wait`}
      aria-disabled={copiando || undefined} onClick={copiar}>
      {copiando ? "Copiando…" : "Copiar captura"}
    </button>
    <button type="button" className={buttonPrimary} onClick={() => window.print()}>Exportar PDF detallado</button>
    <p role="status" className={`basis-full text-sm ${error ? "text-red-800" : ""} ${mensaje ? "" : "sr-only"}`}>{mensaje}</p>
  </>;
}

function NavegacionFicha({ contexto, ficha, pendiente, navegar }: {
  contexto: ContextoFicha;
  ficha: FichaSemanalVista | null;
  pendiente: boolean;
  navegar: (href: string) => void;
}) {
  const { fecha, hoy, sistema } = contexto;
  const id = useId();

  function irAFecha(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const elegida = new FormData(event.currentTarget).get("fecha");
    if (typeof elegida === "string" && parseFechaCivil(elegida)) navegar(fichaHref(elegida, sistema));
  }

  const semanas = ficha ? [
    { label: "Semana anterior", fecha: ficha.anterior },
    { label: "Semana actual", fecha: hoy },
    { label: "Semana siguiente", fecha: ficha.siguiente },
  ] : [{ label: "Semana actual", fecha: hoy }];

  return <nav aria-label="Navegación semanal" className="ficha-solo-pantalla flex flex-wrap items-end gap-2">
    {semanas.map(({ label, fecha: destino }) => {
      if (!destino) return <span key={label} aria-disabled="true" className={`${buttonSecondary} opacity-60`}>{label}</span>;
      const href = fichaHref(destino, sistema);
      return <Link key={label} href={href} prefetch={false} className={buttonSecondary}
        onNavigate={(event) => { event.preventDefault(); navegar(href); }}>{label}</Link>;
    })}
    <form action={parametrosNavigation[1].href} method="get" onSubmit={irAFecha} className="flex items-end gap-2">
      <div>
        <label htmlFor={id} className="block text-xs font-medium text-muted">Fecha de consulta</label>
        <input id={id} key={fecha} type="date" name="fecha" min="0001-01-01" max="9999-12-31"
          required defaultValue={fecha} className={`${inputControlClass} mt-1`} />
      </div>
      {sistema && <input type="hidden" name="sistema" value={sistema} />}
      <button type="submit" disabled={pendiente} className={buttonSecondary}>Ir</button>
    </form>
  </nav>;
}

function Valor({ formato }: { formato: string | null }) {
  return formato === null
    ? <><span aria-hidden="true" className="ficha-sin-dato">—</span><span className="sr-only">Sin dato</span></>
    : <span className="ficha-valor">{formato}</span>;
}

function ValorConCobertura({ formato, cobertura, tipo }: {
  formato: string | null; cobertura: Cobertura; tipo: "horarios" | "días";
}) {
  const { presentes, total } = cobertura;
  return <>
    <Valor formato={formato} />
    {" "}
    <span className="ficha-cobertura" aria-hidden="true">{presentes}/{total}</span>
    <span className="sr-only">; {presentes} de {total} {tipo} con datos</span>
  </>;
}

function Parametro({ codigo, unidadPara }: { codigo: Codigo; unidadPara: UnidadPara }) {
  const unidad = unidadPara(codigo);
  return <>{PARAMETROS_FICHA_LABEL[codigo]}{unidad && <span className="ficha-unidad"> ({unidad})</span>}</>;
}

function ResumenSemanal({ ficha, contexto, unidadPara }: {
  ficha: FichaSemanalVista; contexto: ContextoFicha; unidadPara: UnidadPara;
}) {
  const titulo = useId();
  return <div role="region" aria-labelledby={titulo} tabIndex={0} className="ficha-tabla-scroll ficha-resumen-scroll">
    <table className="ficha-tabla ficha-resumen">
      <caption id={titulo} className="sr-only">Resumen semanal de parámetros por sistema</caption>
      <colgroup><col className="ficha-col-sistema" /><col className="ficha-col-parametro" /></colgroup>
      <colgroup span={8} />
      <thead>
        <tr>
          <th scope="col">Sistema</th>
          <th scope="col">Parámetro</th>
          {ficha.dias.map(({ fecha }, indice) => {
            const esHoy = fecha === contexto.hoy;
            const etiqueta = <>{DIAS_FICHA_ABREVIADOS[indice]} {fechaVisible(fecha, false)}
              {esHoy && <span className="ficha-hoy-label" aria-hidden="true"> · Hoy</span>}</>;
            return <th key={fecha} scope="col" className={esHoy ? "ficha-hoy" : undefined} aria-current={esHoy ? "date" : undefined}>
              {parseFechaCivil(fecha)
                ? <>
                  <Link href={registroHref(fecha, contexto.sistema)} prefetch={false}
                     className="ficha-solo-pantalla underline underline-offset-2"
                    aria-label={`Registro diario: ${DIAS_FICHA[indice]} ${fechaVisible(fecha)}${esHoy ? ", hoy" : ""}`}>{etiqueta}</Link>
                  <span className="ficha-dia-texto">{etiqueta}</span>
                </>
                : <>{etiqueta}<span className="sr-only">; fuera del rango del registro diario</span></>}
            </th>;
          })}
          <th scope="col" className="ficha-promedio">Promedio semanal</th>
        </tr>
      </thead>
      {ficha.sistemas.map(({ sistema, parametros }) => <tbody key={sistema} style={colorGrupo(sistema)}>
        {parametros.map(({ codigo, dias, formato, cobertura }, fila) => <tr key={codigo}>
          {fila === 0 && <th scope="rowgroup" rowSpan={parametros.length} className="ficha-sistema">{SISTEMAS_FICHA_LABEL[sistema]}</th>}
          <th scope="row" className="ficha-parametro"><Parametro codigo={codigo} unidadPara={unidadPara} /></th>
          {dias.map((dia, indice) => {
            // Marca del sistema, no del parámetro: solo en la primera fila de Ongrowing.
            const horasFA = sistema === "ONGROWING" && fila === 0 ? ficha.dias[indice].horasFlujoAbierto.length : 0;
            return <td key={dia.fecha} className={dia.fecha === contexto.hoy ? "ficha-hoy" : undefined}>
              <ValorConCobertura formato={dia.formato} cobertura={dia.cobertura} tipo="horarios" />
              {horasFA > 0 && <span>
                {" "}<abbr title={`Flujo abierto: ${horasFA}/${HORAS.length} horarios`}
                  className="ficha-fa" aria-hidden="true">FA</abbr>
                <span className="sr-only">; Flujo abierto en {horasFA} de {HORAS.length} horarios</span>
              </span>}
            </td>;
          })}
          <td className="ficha-promedio"><ValorConCobertura formato={formato} cobertura={cobertura} tipo="días" /></td>
        </tr>)}
      </tbody>)}
    </table>
  </div>;
}

function AnexoHorario({ ficha, unidadPara }: { ficha: FichaSemanalVista; unidadPara: UnidadPara }) {
  const [abierto, setAbierto] = useState(false);
  const id = useId();
  const diasConRegistro = ficha.dias.flatMap((dia, indice) => dia.tieneRegistro ? [{ dia, indice }] : []);

  return <>
    {diasConRegistro.length > 0 && <button type="button" className={`ficha-solo-pantalla mt-4 ${buttonSecondary}`}
      aria-expanded={abierto} aria-controls={id} onClick={() => setAbierto((actual) => !actual)}>
      {abierto ? "Ocultar detalle horario" : "Ver detalle horario"}
    </button>}
    {/* CSS lo pliega en pantalla: la salida impresa nunca depende de abrir el control. */}
    <section id={id} aria-labelledby={`${id}-titulo`} className="ficha-anexo mt-4"
      data-abierto={abierto} data-vacio={diasConRegistro.length === 0}>
      <h2 id={`${id}-titulo`} className="text-lg font-semibold">Anexo · Detalle horario semanal</h2>
      {diasConRegistro.length > 0
        ? <p className="ficha-anexo-nota text-sm text-muted">Los horarios corresponden a Santiago. FA indica flujo abierto; en Ongrowing la temperatura, el pH y la salinidad se toman de Fry cuando el flujo está abierto. El oxígeno siempre es propio.</p>
        : <p>No hay días con registro horario para mostrar.</p>}
      {diasConRegistro.map(({ dia, indice }) => {
        const titulo = `${id}-dia-${dia.fecha}`;
        const fecha = `${DIAS_FICHA[indice]} ${fechaVisible(dia.fecha)}`;
        return <section key={dia.fecha} aria-labelledby={titulo} className="ficha-anexo-dia">
          <header>
            <h3 id={titulo} className="font-semibold">{fecha}</h3>
            <p className="text-sm text-muted">Responsable: {dia.responsable || "Sin responsable indicado"}</p>
          </header>
          <div role="region" aria-label={`Tablas del ${fecha}`} tabIndex={0} className="ficha-tabla-scroll">
            {ficha.sistemas.map(({ sistema, parametros }) => {
              const esOngrowing = sistema === "ONGROWING";
               return <div key={sistema} className="ficha-anexo-sistema" style={colorGrupo(sistema)}>
                <table className="ficha-tabla ficha-horaria">
                  <caption>{SISTEMAS_FICHA_LABEL[sistema]} <span className="ficha-solo-impresion">· {fecha}</span></caption>
                  <thead>
                    <tr>
                      <th scope="col">Hora</th>
                      {esOngrowing && <th scope="col">Flujo abierto (FA)</th>}
                      {parametros.map(({ codigo }) => <th key={codigo} scope="col"><Parametro codigo={codigo} unidadPara={unidadPara} /></th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {HORAS.map((hora, horaIndice) => <tr key={hora}>
                      <th scope="row">{hora}</th>
                      {esOngrowing && (dia.horasFlujoAbierto.includes(hora)
                        ? <td className="ficha-fa">Sí · FA</td>
                        : <td>No</td>)}
                      {parametros.map(({ codigo, dias }) => {
                        const { formato, lecturas, origen } = dias[indice].horas[horaIndice];
                        return <td key={codigo}>
                          <Valor formato={formato} />
                          {lecturas > 0 && <span className="ficha-detalle-meta"> · {lecturas} {lecturas === 1 ? "punto" : "puntos"}</span>}
                          {origen === "FRY" && <span className="ficha-detalle-meta"> · Fry</span>}
                        </td>;
                      })}
                    </tr>)}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row" colSpan={esOngrowing ? 2 : 1}>Promedio diario</th>
                      {parametros.map(({ codigo, dias }) => <td key={codigo}>
                        <ValorConCobertura formato={dias[indice].formato} cobertura={dias[indice].cobertura} tipo="horarios" />
                      </td>)}
                    </tr>
                  </tfoot>
                </table>
              </div>;
            })}
          </div>
        </section>;
      })}
    </section>
  </>;
}

export function FichaCrianza({ ficha, fecha, hoy, sistema, fechaInvalida, emision }: PropsFicha) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const contexto = { fecha, hoy, sistema };
  const registro = registroHref(fecha, sistema);
  const csv = `/api/parametros/ficha-crianza/csv?${new URLSearchParams({ fecha })}`;
  const unidades = new Map(ficha?.catalogo.map(({ codigo, unidad }) => [codigo, unidad]));
  const unidadPara: UnidadPara = (codigo) => {
    const unidad = unidades.get(codigo);
    return unidad === undefined ? unidadesRespaldo[codigo] : unidad;
  };
  const responsables = [...new Set(ficha?.dias.flatMap(({ responsable }) => responsable ? [responsable] : []))];
  const tieneMediciones = ficha?.sistemas.some(({ parametros }) => parametros.some(({ cobertura }) => cobertura.presentes > 0));

  return <article className="ficha-crianza min-w-0 space-y-4" style={tinta}>
    <header className="ficha-cabecera flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div>
        <h1 className="text-2xl font-semibold">
          <span className="ficha-solo-pantalla">Ficha de Crianza · Santa Juana</span>
          <span className="ficha-solo-impresion">Control Total · Ficha de Crianza Semanal · Santa Juana</span>
        </h1>
        {ficha && <>
          <p className="ficha-periodo mt-1 text-sm font-medium">
            Lunes {fechaVisible(ficha.lunes)} – Domingo {fechaVisible(ficha.domingo)}
          </p>
          <p className="ficha-emision mt-1 text-xs text-muted">
            Emitida el <time dateTime={emision.iso}>{fechaVisible(hoy)} a las {emision.hora}</time> (America/Santiago).
          </p>
        </>}
      </div>
      <div className="ficha-solo-pantalla flex flex-wrap items-center gap-2">
        <Link href={registro} prefetch={false} className={buttonSecondary}>Volver al registro diario</Link>
        {ficha && <AccionesFicha key={ficha.lunes} ficha={ficha} hoy={hoy} csv={csv}
          responsables={responsables} unidadPara={unidadPara} />}
      </div>
    </header>

    <NavegacionFicha contexto={contexto} ficha={ficha} pendiente={pendiente}
      navegar={(href) => startTransition(() => router.push(href))} />
    <p role="status" className={`ficha-solo-pantalla text-sm text-muted ${pendiente ? "" : "sr-only"}`}>
      {pendiente ? "Cargando ficha semanal…" : ""}
    </p>

    {fechaInvalida && <p role="status" className="ficha-solo-pantalla rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      La fecha de la URL no es válida. Se usa hoy en Santiago ({fechaVisible(hoy)}).{" "}
      <Link href={fichaHref(hoy, sistema)} prefetch={false} className={enlaceTexto}>Corregir URL</Link>
    </p>}

    {ficha ? <section aria-label="Ficha semanal">
      {(!ficha.centroActivo || ficha.codigosFaltantes.length > 0) && <ul
        className="ficha-avisos mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
        {!ficha.centroActivo && <li>Santa Juana está inactiva. Se conserva la consulta del histórico.</li>}
        {ficha.codigosFaltantes.length > 0 && <li>Faltan códigos en el catálogo: {ficha.codigosFaltantes.join(", ")}. Los datos disponibles se mantienen visibles.</li>}
      </ul>}
      {!tieneMediciones && <p className="ficha-vacio mb-3 text-sm text-muted">
        No hay mediciones de parámetros en esta semana.{" "}
        <Link href={registro} prefetch={false} className={`ficha-solo-pantalla ${enlaceTexto}`}>Ir al registro diario</Link>
      </p>}

      <p className="ficha-solo-pantalla mb-2 text-xs text-muted sm:hidden">Desliza la tabla para ver todos los días.</p>
      <ResumenSemanal ficha={ficha} contexto={contexto} unidadPara={unidadPara} />
      <footer className="ficha-pie mt-3 space-y-1 text-xs">
        <p>
          <strong>Santa Juana · Semana {fechaVisible(ficha.lunes)} al {fechaVisible(ficha.domingo)}</strong>
          {" · "}<strong>Responsables:</strong> {responsables.length > 0 ? responsables.join(" · ") : "Sin responsables indicados"}
        </p>
        <p className="text-muted">
          —: sin dato. Cobertura: horarios con datos de 6 y días con datos de 7. FA: flujo abierto en Ongrowing. El oxígeno siempre es propio.
        </p>
      </footer>
      <AnexoHorario key={ficha.lunes} ficha={ficha} unidadPara={unidadPara} />
    </section> : <section className={alertClass}>
      <p role="alert">No se pudo consultar la Ficha de Crianza.</p>
      <button type="button" disabled={pendiente} className={`ficha-solo-pantalla mt-2 ${buttonSecondary}`}
        onClick={() => startTransition(() => router.refresh())}>Reintentar consulta</button>
    </section>}
  </article>;
}
