import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { getEstadisticasOperacionales } from "../../src/lib/estadisticas/queries.ts";
import { snapshot, testClient, withRollback } from "./helpers.ts";

const dia = "2001-07-15";
const raw = { periodo: "personalizado", desde: dia, hasta: dia };
const inicioDia = new Date(`${dia}T04:00:00.000Z`);
const hora = (n) => new Date(inicioDia.getTime() + n * 3_600_000);
const ahora = hora(10);
const filtroCentro = (piscicultura) => ({ pisciculturaId: piscicultura.id });

function ok(result) {
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  return result;
}

// Un savepoint mantiene visibles los fixtures no confirmados y registra el contrato
// del servicio. No inicia otra transacción ni cambia el aislamiento efectivo del helper.
function scopedDatabase(tx, aislamientos) {
  return {
    async $transaction(work, { isolationLevel }) {
      aislamientos.push(isolationLevel);
      await tx.$executeRaw`SAVEPOINT estadisticas_service`;
      try {
        return await work(tx);
      } catch (error) {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT estadisticas_service`;
        throw error;
      } finally {
        await tx.$executeRaw`RELEASE SAVEPOINT estadisticas_service`;
      }
    },
  };
}

async function prepararFixtures(tx) {
  const marca = `QA estadísticas ${randomUUID()}`;
  const santa = await tx.piscicultura.findUniqueOrThrow({ where: { codigo: "SANTA_JUANA" } });
  const otro = await tx.piscicultura.create({ data: { nombre: `${marca} centro`, activa: false } });
  const area = await tx.areaOperacional.create({ data: { nombre: `${marca} área`, activa: false } });
  const parametro = await tx.parametro.create({ data: { nombre: marca, codigo: randomUUID(), unidad: "mg/L", activo: false } });
  const motivo = await tx.motivoEvento.create({ data: { nombre: marca, activo: false } });
  const submotivo = await tx.submotivoEvento.create({ data: { nombre: marca, motivoId: motivo.id, activo: false } });
  const refs = { areaId: area.id, parametroId: parametro.id, motivoId: motivo.id, submotivoId: submotivo.id };
  const crear = (piscicultura, desde, hasta, extra = {}) => tx.eventoOperacional.create({
    data: {
      ...filtroCentro(piscicultura), inicio: hora(desde), fin: hasta === null ? null : hora(hasta),
      observacion: marca, ...extra,
    },
  });
  const abierto = await crear(santa, -2, null, { ...refs, tipo: "Alarma", ocurrencias: 7, valor: "3.4", personal: "Turno QA" });
  await tx.eventoEstanque.createMany({ data: ["10", "B", "2"].map((estanque) => ({ eventoId: abierto.id, estanque })) });
  await crear(otro, 0, 2, { tipo: "Falla", ocurrencias: 3 }); // Inicio inclusivo.
  await crear(otro, 5, 7, { tipo: "alarma", ocurrencias: 2 }); // Texto histórico, no se reclasifica.
  await crear(santa, 12, null, { tipo: null, ocurrencias: 5 }); // Futuro: interseca, pero no está en curso.
  await crear(santa, -2, 0, { ...refs, tipo: "Alarma", ocurrencias: 100 }); // Fin en el límite inferior.
  await crear(santa, 24, null, { ...refs, tipo: "Alarma", ocurrencias: 200 }); // Inicio en el límite superior.
  return { marca, santa, otro, area, parametro, motivo, submotivo, refs, abierto, crear };
}

test("Estadísticas: PostgreSQL local, rollback incondicional, 20 tablas y cero avisos pg", async (t) => {
  const db = testClient();
  const warnings = [];
  const listener = (warning) => {
    if (warning.name === "DeprecationWarning" &&
        warning.message.startsWith("Calling client.query() when the client is already executing a query")) {
      warnings.push(warning.message);
    }
  };
  process.on("warning", listener);
  const errores = [];
  let before;
  let seedBefore;
  const santaJuana = () => db.piscicultura.findUniqueOrThrow({ where: { codigo: "SANTA_JUANA" } });
  try {
    before = await snapshot(db);
    assert.equal(Object.keys(before).length, 20);
    assert.ok(Object.values(before).every(Number.isInteger));
    seedBefore = await santaJuana();
    t.diagnostic(`Antes (20 tablas): ${JSON.stringify(before)}`);
    const aislamientos = [];
    await withRollback(db, async (tx) => {
      assert.equal(await tx.eventoOperacional.count({
        where: { inicio: { lt: hora(24) }, OR: [{ fin: null }, { fin: { gt: inicioDia } }] },
      }), 0, "La ventana QA no debe contener eventos preexistentes");
      const service = scopedDatabase(tx, aislamientos);
      const consultar = (filtros = {}, clock = ahora) => getEstadisticasOperacionales(service, { ...raw, ...filtros }, clock);
      const { marca, santa, otro, area, parametro, motivo, submotivo, refs, abierto, crear } = await prepararFixtures(tx);
      const relevantes = () => tx.eventoOperacional.findMany({
        where: { observacion: marca }, orderBy: { id: "asc" },
      });
      const originales = await relevantes();

      await t.test("ventana semiabierta, KPI exactos, histórico y estanques sin multiplicar el evento", async () => {
        const clock = new Date(ahora);
        const result = ok(await consultar({}, clock));
        assert.notEqual(result.asOf, clock);
        assert.equal(result.asOf.getTime(), clock.getTime());
        assert.deepEqual(result.search.ventana, { desde: inicioDia, hasta: hora(24), dias: [dia] });
        const { resumen, catalogos } = result;
        assert.deepEqual(resumen.kpis,
          { totalEventos: 4, totalOcurrencias: 17, horasImpacto: 14, enCurso: 1, centrosAfectados: 2 });
        assert.deepEqual(resumen.porTipo, { FALLA: 1, ALARMA: 1, INCIDENCIA: 0, SIN_TIPO: 2 });
        assert.deepEqual(resumen.enCursoPorTipo, { FALLA: 0, ALARMA: 1, INCIDENCIA: 0, SIN_TIPO: 0 });
        assert.equal(resumen.centrosEnCurso, 1);
        assert.deepEqual(resumen.evolucion, [{ fecha: dia, etiqueta: "15/07", eventos: 4, iniciados: 3, horas: 14 }]);
        assert.deepEqual(resumen.porPiscicultura.find(({ pisciculturaId }) => pisciculturaId === otro.id), {
          pisciculturaId: otro.id, nombre: otro.nombre, activa: false, fallas: 1, alarmas: 0, incidencias: 0,
          sinTipo: 1, total: 2, ocurrencias: 5, horas: 4,
        });
        assert.deepEqual(resumen.rankingParametros, [{
          parametroId: parametro.id, nombre: parametro.nombre, unidad: "mg/L", activo: false,
          eventos: 1, ocurrencias: 7, horas: 10,
        }]);
        assert.deepEqual(resumen.enCurso, [{
          id: abierto.id, inicio: hora(-2), tipo: "ALARMA", tipoOriginal: "Alarma", ocurrencias: 7,
          piscicultura: { id: santa.id, nombre: santa.nombre, activa: santa.activa, orden: santa.orden },
          area: { id: area.id, nombre: area.nombre, activa: false },
          parametro: { id: parametro.id, nombre: parametro.nombre, activo: false, unidad: "mg/L" },
          motivo: { id: motivo.id, nombre: motivo.nombre, activo: false },
          submotivo: { id: submotivo.id, nombre: submotivo.nombre, motivoId: motivo.id, activo: false },
          valor: "3.4", personal: "Turno QA", observacion: marca, estanques: ["10", "2", "B"],
          horasTranscurridas: 12, horasEnPeriodo: 10,
        }]);
        for (const [campo, fila] of [
          ["pisciculturas", otro], ["areas", area], ["parametros", parametro],
          ["motivos", motivo], ["submotivos", submotivo],
        ]) {
          assert.ok(!catalogos[campo].some(({ id }) => id === fila.id), `${campo}: inactivo no seleccionado`);
        }
        const historico = ok(await consultar(filtroCentro(otro)));
        assert.deepEqual(historico.catalogos.pisciculturas.find(({ id }) => id === otro.id),
          { id: otro.id, nombre: otro.nombre, orden: otro.orden, activa: false });
        assert.equal(historico.resumen.kpis.totalEventos, 2);
        assert.equal(ok(await consultar({ ...filtroCentro(otro), tipo: "FALLA" })).resumen.kpis.totalEventos, 1);
        assert.deepEqual(await relevantes(), originales, "La lectura no altera las filas existentes del fixture");
      });

      await t.test("AND de todos los filtros, catálogos activos más selección histórica, y sin paginar", async () => {
        const alternativa = await tx.motivoEvento.create({ data: { nombre: `${marca} alternativo` } });
        const otroSub = await tx.submotivoEvento.create({ data: { motivoId: motivo.id, nombre: `${marca} alternativo` } });
        const subIncompatible = await tx.submotivoEvento.create({ data: { motivoId: alternativa.id, nombre: marca } });
        await crear(otro, 1, 2, { ...refs, tipo: "Alarma" });
        await crear(santa, 1, 2, { ...refs, areaId: null, tipo: "Alarma" });
        await crear(santa, 1, 2, { ...refs, parametroId: null, tipo: "Alarma" });
        await crear(santa, 1, 2, { ...refs, submotivoId: otroSub.id, tipo: "Alarma" });
        await crear(santa, 1, 2, { ...refs, motivoId: alternativa.id, submotivoId: subIncompatible.id, tipo: "Alarma" });
        await crear(santa, 1, 2, { ...refs, tipo: "Incidencia" });
        await tx.eventoOperacional.createMany({ data: Array.from({ length: 30 }, () => ({
          ...filtroCentro(otro), inicio: hora(1), fin: hora(2), tipo: "Incidencia", observacion: marca,
        })) });
        const seleccion = { ...filtroCentro(santa), ...refs, tipo: "ALARMA" };
        const { catalogos, resumen, search } = ok(await consultar(seleccion));
        assert.deepEqual(search.filtros, seleccion);
        assert.deepEqual(resumen.kpis,
          { totalEventos: 1, totalOcurrencias: 7, horasImpacto: 10, enCurso: 1, centrosAfectados: 1 });
        assert.deepEqual(resumen.enCurso.map(({ id }) => id), [abierto.id]);
        for (const [campo, fila, flag] of [
          ["areas", area, "activa"], ["parametros", parametro, "activo"], ["motivos", motivo, "activo"],
          ["submotivos", submotivo, "activo"],
        ]) {
          assert.equal(catalogos[campo].find(({ id }) => id === fila.id)?.[flag], false, campo);
          assert.deepEqual(catalogos[campo].filter((ref) => !ref[flag]).map(({ id }) => id), [fila.id], campo);
        }
        assert.ok(catalogos.motivos.some(({ id, activo }) => id === alternativa.id && activo));
        for (const campo of ["pisciculturaId", "areaId", "parametroId", "submotivoId", "tipo"]) {
          const sinFiltro = { ...seleccion };
          delete sinFiltro[campo];
          // Sin submotivo sigue excluido el evento cuyo motivo es distinto.
          assert.equal(ok(await consultar(sinFiltro)).resumen.kpis.totalEventos, 2, campo);
        }
        const { resumen: porMotivo } = ok(await consultar({ ...filtroCentro(santa), motivoId: alternativa.id }));
        assert.equal(porMotivo.kpis.totalEventos, 1);
        assert.equal(porMotivo.motivosCompletos[0].motivoId, alternativa.id);
        const { resumen: lote } = ok(await consultar({ ...filtroCentro(otro), tipo: "INCIDENCIA" }));
        assert.equal(lote.kpis.totalEventos, 30);
        assert.equal(lote.kpis.horasImpacto, 30);
        assert.deepEqual(await consultar({ motivoId: motivo.id, submotivoId: subIncompatible.id }),
          { ok: false, errors: { submotivoId: "El submotivo no pertenece al motivo seleccionado." } });
      });

      await t.test("referencias bien formadas pero inexistentes y lectura sin coincidencias", async () => {
        const campos = ["pisciculturaId", "areaId", "parametroId", "motivoId", "submotivoId"];
        const inexistentes = Object.fromEntries(campos.map((campo) => [campo, randomUUID()]));
        const result = await consultar(inexistentes);
        assert.equal(result.ok, false);
        assert.deepEqual(Object.keys(result.errors).sort(), campos.sort());
        const vacio = ok(await consultar({ ...filtroCentro(otro), tipo: "ALARMA", parametroId: parametro.id,
          motivoId: motivo.id, submotivoId: submotivo.id, desde: "2001-07-14", hasta: "2001-07-14" }));
        assert.deepEqual(vacio.resumen.kpis,
          { totalEventos: 0, totalOcurrencias: 0, horasImpacto: 0, enCurso: 0, centrosAfectados: 0 });
        assert.deepEqual(vacio.resumen.evolucion, [{ fecha: "2001-07-14", etiqueta: "14/07", eventos: 0, iniciados: 0, horas: 0 }]);
      });
    });
    assert.equal(aislamientos.length, 14, "Una transacción solicitada por consulta válida sintácticamente");
    assert.ok(aislamientos.every((aislamiento) => aislamiento === "RepeatableRead"));
    t.diagnostic(`Solicitudes RepeatableRead: ${aislamientos.length}; adaptador con savepoint, no prueba de snapshot concurrente`);
  } catch (error) {
    errores.push(error);
  } finally {
    try {
      if (before) {
        const after = await snapshot(db);
        t.diagnostic(`Después (20 tablas): ${JSON.stringify(after)}`);
        assert.deepEqual(after, before, "Los 20 conteos deben quedar intactos");
      }
      if (seedBefore) assert.deepEqual(await santaJuana(), seedBefore, "Santa Juana debe quedar intacta");
    } catch (error) {
      errores.push(error);
    }
    try {
      await db.$disconnect();
    } catch (error) {
      errores.push(error);
    } finally {
      await setImmediate();
      process.off("warning", listener);
      t.diagnostic(`DeprecationWarning de pg por consultas solapadas: ${warnings.length}`);
      if (warnings.length) errores.push(new Error("No deben solaparse consultas en el cliente pg"));
    }
  }
  if (errores.length === 1) throw errores[0];
  if (errores.length) throw new AggregateError(errores, "Fallaron comprobaciones de Estadísticas");
});
