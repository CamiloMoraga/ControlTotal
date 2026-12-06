import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { getResumenInicio } from "../../src/lib/inicio/queries.ts";
import { snapshot, testClient, withRollback } from "./helpers.ts";

const fecha = (dia) => new Date(`${dia}T00:00:00.000Z`);
const hora = (hhmm) => new Date(`1970-01-01T${hhmm}:00.000Z`);
const instante = (iso) => new Date(iso);
const nombre = () => `Inicio QA ${randomUUID()}`;
const centro = (tx, datos = {}) => tx.piscicultura.create({ data: { nombre: nombre(), ...datos } });
async function centroCodigo(tx, codigo) {
  return await tx.piscicultura.findUnique({ where: { codigo } }) ?? await centro(tx, { codigo });
}

// Con fixtures se reutiliza la transacción externa que siempre revierte. El modo
// efectivo de la transacción propia se comprueba aparte, sin escrituras.
async function consultarEnFixtures(tx, now) {
  let transacciones = 0;
  let modoLectura = 0;
  const soloLectura = new Proxy(tx, {
    get(target, key) {
      if (key === "$executeRaw") return (strings, ...args) => {
        assert.deepEqual([...strings], ["SET TRANSACTION READ ONLY"]);
        assert.deepEqual(args, []);
        assert.equal(++modoLectura, 1);
        return 0;
      };
      return Reflect.get(target, key);
    },
  });
  const resultado = await getResumenInicio({
    $transaction(work, options) {
      assert.equal(++transacciones, 1);
      assert.deepEqual(options, { isolationLevel: "RepeatableRead" });
      return work(soloLectura);
    },
  }, now);
  assert.equal(transacciones, 1);
  assert.equal(modoLectura, 1);
  return resultado;
}

async function verificarEventos(tx) {
  // Coloca los seis eventos QA por encima de cualquier abierto preexistente;
  // los conteos globales se comparan por delta, sin borrar ni alterar esos datos.
  const ultimo = await tx.eventoOperacional.findFirst({ where: { fin: null }, orderBy: { inicio: "desc" } });
  const ahora = new Date(Math.max(Date.parse("2001-07-15T13:00:00Z"), ultimo?.inicio.getTime() ?? 0) + 86_400_000);
  const relativo = (ms) => new Date(ahora.getTime() + ms);
  const previo = (await consultarEnFixtures(tx, ahora)).eventos;
  const piscicultura = await centro(tx, { activa: false });
  const motivo = await tx.motivoEvento.create({ data: { nombre: nombre(), activo: false } });
  const submotivo = await tx.submotivoEvento.create({ data: { nombre: nombre(), motivoId: motivo.id, activo: false } });
  const parametro = await tx.parametro.create({ data: { nombre: nombre(), codigo: randomUUID(), unidad: "mg/L", activo: false } });
  const crear = (ms, tipo, extra = {}) => tx.eventoOperacional.create({ data: {
    pisciculturaId: piscicultura.id, inicio: relativo(ms), tipo, ...extra,
  } });
  const exacto = await crear(0, "Alarma", {
    motivoId: motivo.id, submotivoId: submotivo.id, parametroId: parametro.id, valor: "0", ocurrencias: 4,
  });
  const empateA = await crear(-3_661_000, "Falla");
  const empateB = await crear(-3_661_000, "Incidencia");
  const historico = await crear(-3_662_000, "Tipo histórico");
  const nulo = await crear(-3_663_000, null);
  await crear(-3_664_000, "Falla"); // Sexto: suma al KPI, pero no a la lista.
  await crear(1, "Alarma");
  await crear(-100, "Incidencia", { fin: relativo(-1) });
  await tx.eventoEstanque.createMany({ data: ["1", "2"].map((estanque) => ({ eventoId: exacto.id, estanque })) });

  const { eventos } = await consultarEnFixtures(tx, ahora);
  assert.equal(eventos.totalEnCurso - previo.totalEnCurso, 6);
  assert.deepEqual(eventos.porTipo, {
    fallas: previo.porTipo.fallas + 2, alarmas: previo.porTipo.alarmas + 1,
    incidencias: previo.porTipo.incidencias + 1, sinTipo: previo.porTipo.sinTipo + 2,
  });
  assert.deepEqual(eventos.recientes.map(({ id }) => id),
    [exacto.id, ...[empateA.id, empateB.id].sort().reverse(), historico.id, nulo.id]);
  assert.deepEqual(eventos.recientes[0], {
    id: exacto.id, tipo: "Alarma", inicio: ahora.toISOString(), valor: "0", duracion: "En curso · 0 s",
    piscicultura: { id: piscicultura.id, nombre: piscicultura.nombre },
    motivo: { id: motivo.id, nombre: motivo.nombre }, submotivo: { id: submotivo.id, nombre: submotivo.nombre },
    parametro: { id: parametro.id, nombre: parametro.nombre, unidad: "mg/L" },
    href: `/eventos?vista=tarjetas&detalle=${exacto.id}#evento-detalle`,
  });
  assert.equal(eventos.recientes[1].duracion, "En curso · 1 h 1 min 1 s");
  assert.equal(eventos.recientes[4].motivo, null);
}

async function verificarCamaras(tx) {
  const now = instante("2001-07-15T12:00:00Z");
  const previo = (await consultarEnFixtures(tx, now)).camaras.totales;
  const afectado = await centro(tx);
  const intermitente = await centro(tx);
  const inactivo = await centro(tx, { activa: false });
  const crear = (pisciculturaId, activa = true) => tx.camara.create({ data: { nombre: nombre(), pisciculturaId, activa } });
  const incidencia = (camaraId, tipo, cerrada = false) => tx.incidenciaCamara.create({ data: {
    camaraId, tipo, inicio: instante("2001-07-15T09:00:00Z"), fin: cerrada ? instante("2001-07-15T10:00:00Z") : null,
  } });
  await incidencia((await crear(afectado.id)).id, "FALLA");
  await incidencia((await crear(afectado.id)).id, "INTERMITENTE");
  const recuperada = await crear(afectado.id);
  await incidencia(recuperada.id, "FALLA", true);
  await incidencia(recuperada.id, "INTERMITENTE", true);
  await incidencia((await crear(afectado.id, false)).id, "FALLA");
  await incidencia((await crear(inactivo.id)).id, "FALLA");
  await incidencia((await crear(intermitente.id)).id, "INTERMITENTE");
  const { camaras } = await consultarEnFixtures(tx, now);
  const { totales, centrosAfectados } = camaras;
  assert.deepEqual([totales.totalActivas - previo.totalActivas, totales.ok - previo.ok,
    totales.fallas - previo.fallas, totales.intermitentes - previo.intermitentes, totales.afectadas - previo.afectadas],
  [4, 1, 1, 2, 3]);
  assert.equal(totales.porcentajeAfectacion, Math.round(totales.afectadas * 100 / totales.totalActivas));
  const ids = [afectado.id, intermitente.id, inactivo.id];
  assert.deepEqual(centrosAfectados.filter(({ pisciculturaId }) => ids.includes(pisciculturaId)), [
    { pisciculturaId: afectado.id, nombre: afectado.nombre,
      totalActivas: 3, ok: 1, fallas: 1, intermitentes: 1, afectadas: 2, porcentajeAfectacion: 67 },
    { pisciculturaId: intermitente.id, nombre: intermitente.nombre,
      totalActivas: 1, ok: 0, fallas: 0, intermitentes: 1, afectadas: 1, porcentajeAfectacion: 100 },
  ]);
}

async function verificarReporte(tx) {
  const emision = "2001-07-16";
  const dia = "2001-07-15";
  const antes07h30 = instante(`${dia}T07:29:59.999-04:00`);
  const a07h30 = instante(`${dia}T07:30:00-04:00`);
  const centros = [];
  for (const codigo of ["SANTA_JUANA", "RAHUE", "PCC", "TRAFUN", "LIQUINE", "LOS_CIPRESES"]) {
    centros.push(await centroCodigo(tx, codigo));
  }
  const ajeno = await centro(tx, { codigo: randomUUID() });
  const reporteAntes = await consultarEnFixtures(tx, antes07h30);
  assert.equal(reporteAntes.hoyStr, dia);
  assert.equal(reporteAntes.fechaCierreReporte, dia);
  assert.equal(reporteAntes.reporte.fechaEmision, dia);
  const reporteAlCorte = await consultarEnFixtures(tx, a07h30);
  assert.equal(reporteAlCorte.hoyStr, dia);
  assert.equal(reporteAlCorte.fechaCierreReporte, emision);
  assert.equal(reporteAlCorte.reporte.fechaEmision, emision);
  assert.equal(reporteAlCorte.reporte.existe, false, "Fecha QA ocupada: preservar reporte preexistente");
  assert.equal(reporteAlCorte.reporte.rango, "15/07/2001 07:30 a 16/07/2001 07:30");

  const responsables = ["Ana QA", "", "Luis QA"];
  const reporte = await tx.reporteUnificado.create({ data: {
    fechaEmision: fecha(emision), horaInicio: hora("08:45"), horaFin: hora("06:10"), responsables,
  } });
  const previo = (await consultarEnFixtures(tx, a07h30)).reporte;
  const novedades = ["Novedad QA", "  \t", "", null, null, "Otra novedad QA", "Excluir centro ajeno"];
  await tx.reporteUnificadoPiscicultura.createMany({ data: [...centros, ajeno].map(({ id }, i) => ({
    reporteId: reporte.id, pisciculturaId: id, novedades: novedades[i],
  })) });
  const desde = Date.parse(`${dia}T08:45:00-04:00`);
  const hasta = Date.parse(`${emision}T06:10:00-04:00`);
  const crear = (pisciculturaId, inicio, fin) => tx.eventoOperacional.create({ data: {
    pisciculturaId, inicio: new Date(inicio), fin: fin === null ? null : new Date(fin),
  } });
  for (const { id } of centros) await crear(id, desde, desde + 1);
  await crear(centros[0].id, desde - 100, desde + 1);
  await crear(centros[1].id, hasta - 1, hasta + 1);
  await crear(centros[2].id, desde - 100, desde);
  await crear(centros[3].id, hasta, null);
  await crear(ajeno.id, desde, hasta);
  assert.deepEqual((await consultarEnFixtures(tx, a07h30)).reporte, {
    fechaEmision: emision, rango: "15/07/2001 08:45 a 16/07/2001 06:10", existe: true,
    responsables, centrosConNovedades: 2, eventosEnVentana: previo.eventosEnVentana + 8,
  });
}

async function verificarBitacoraYParametros(tx) {
  const dia = fecha("2001-07-19");
  const anterior = fecha("2001-07-18");
  const now = instante("2001-07-20T01:00:00Z"); // En Santiago aún es 19/07.
  const santa = await centroCodigo(tx, "SANTA_JUANA");
  const rahue = await centroCodigo(tx, "RAHUE");
  const pcc = await centroCodigo(tx, "PCC");
  const otro = await centroCodigo(tx, "TRAFUN");
  const previo = await consultarEnFixtures(tx, now);
  assert.equal(previo.hoyStr, "2001-07-19");
  assert.deepEqual(previo.bitacora.map(({ tieneRegistro }) => tieneRegistro), [false, false, false]);
  assert.equal(previo.parametros.existeJornada, false, "Fecha QA ocupada: preservar jornada preexistente");
  await tx.bitacoraDiaria.createMany({ data: [
    { pisciculturaId: santa.id, fecha: dia, cabana: "  Ana   QA  ", tarde: " ", noche: "Luis QA", contenido: "Activa" },
    { pisciculturaId: rahue.id, fecha: dia, contenido: " \t " },
    { pisciculturaId: pcc.id, fecha: anterior, tarde: "Otro día" },
    { pisciculturaId: otro.id, fecha: dia, tarde: "Centro fuera del alcance", contenido: "No mostrar" },
  ] });

  const responsable = "Responsable QA";
  const crearJornada = (pisciculturaId, fecha) => tx.jornadaParametros.create({ data: { pisciculturaId, fecha, responsable } });
  const jornada = await crearJornada(santa.id, dia);
  const distractor = await crearJornada(otro.id, dia);
  const parametro = await tx.parametro.create({ data: { nombre: nombre(), codigo: randomUUID() } });
  const muestra = (sistema, h, jornadaId = jornada.id) => tx.muestraParametro.create({ data: {
    jornadaId, sistema, hora: hora(h),
  } });
  const medir = (muestraId, valor, punto = "GENERAL") => tx.medicionParametro.create({ data: {
    muestraId, parametroId: parametro.id, valor, punto,
  } });
  await medir((await muestra("HATCHERY", "00:00")).id, 0);
  const fry = await muestra("FRY", "04:00");
  await medir(fry.id, 0, "F1");
  await medir(fry.id, 2, "F2");
  await muestra("ONGROWING", "08:00"); // Muestra sin ninguna medición.
  await medir((await muestra("ONGROWING", "08:01")).id, 3); // Fuera de la grilla.
  await medir((await muestra("SMOLT_1", "12:00")).id, 4);
  await medir((await muestra("SMOLT_1", "16:00")).id, 5);
  await medir((await muestra("SMOLT_2", "20:00", distractor.id)).id, 6);

  const { bitacora, parametros } = await consultarEnFixtures(tx, now);
  assert.deepEqual(bitacora, [
    { id: santa.id, codigo: "SANTA_JUANA", nombre: santa.nombre,
      tieneRegistro: true, tienePersonal: true, personal: "Cabaña: Ana QA · Noche: Luis QA", tieneActividades: true },
    { id: rahue.id, codigo: "RAHUE", nombre: rahue.nombre,
      tieneRegistro: true, tienePersonal: false, personal: null, tieneActividades: false },
    { id: pcc.id, codigo: "PCC", nombre: pcc.nombre,
      tieneRegistro: false, tienePersonal: false, personal: null, tieneActividades: false },
  ]);
  assert.deepEqual(parametros, {
    existeJornada: true, responsable, horariosCompletados: 4, horariosTotales: 30,
    sistemas: ["HATCHERY", "FRY", "ONGROWING", "SMOLT_1", "SMOLT_2"].map((sistema, i) => ({
      sistema, horariosCompletados: [1, 1, 0, 2, 0][i], horariosTotales: 6,
    })),
  });
}

test("Inicio: integración PostgreSQL real y conservación de 20 tablas", async (t) => {
  const db = testClient();
  t.after(() => db.$disconnect());
  for (const [name, verificar] of [
    ["eventos: KPI, top cinco, límites y referencias históricas", verificarEventos],
    ["cámaras: estados activos, exclusiones y orden", verificarCamaras],
    ["reporte: corte 07:30, horas persistidas, intersección y seis centros", verificarReporte],
    ["bitácora y parámetros: día civil, códigos, mediciones y cinco sistemas", verificarBitacoraYParametros],
  ]) {
    await t.test(name, async (subtest) => {
      const antes = await snapshot(db);
      assert.equal(Object.keys(antes).length, 20);
      try {
        await withRollback(db, verificar);
      } finally {
        const despues = await snapshot(db);
        assert.deepEqual(despues, antes, "Conteos de filas distintos después de rollback");
        subtest.diagnostic("Conteos tras rollback: 20/20 tablas intactas");
      }
    });
  }
});

test("Inicio: PostgreSQL confirma una transacción Repeatable Read efectivamente de solo lectura", async (t) => {
  const db = testClient();
  t.after(() => db.$disconnect());
  let transacciones = 0;
  const resultado = await getResumenInicio({
    $transaction(work, options) {
      assert.equal(++transacciones, 1);
      assert.deepEqual(options, { isolationLevel: "RepeatableRead" });
      return db.$transaction(async (tx) => {
        const resumen = await work(tx);
        assert.deepEqual(await tx.$queryRaw`SHOW transaction_isolation`, [{ transaction_isolation: "repeatable read" }]);
        assert.deepEqual(await tx.$queryRaw`SHOW transaction_read_only`, [{ transaction_read_only: "on" }]);
        return resumen;
      }, options);
    },
  }, instante("2001-07-15T12:00:00Z"));
  assert.equal(transacciones, 1);
  assert.equal(resultado.hoyStr, "2001-07-15");
});
