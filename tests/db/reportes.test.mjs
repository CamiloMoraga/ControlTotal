import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { getReporteDiarioConsolidado } from "../../src/lib/reportes/queries.ts";
import { upsertReporteCabecera, upsertReportePiscicultura } from "../../src/lib/reportes/writes.ts";
import { validarReporteCabecera, validarReporteDetalle } from "../../src/lib/reportes/validation.ts";
import { snapshot, testClient, withRollback } from "./helpers.ts";

const fecha = "2026-07-15";
const siguiente = "2026-07-16";
const dia = (value = fecha) => new Date(`${value}T00:00:00.000Z`);
const universo = ["SANTA_JUANA", "RAHUE", "PCC", "TRAFUN", "LIQUINE", "LOS_CIPRESES"];
const soloCamaras = ["COLLIN", "LICAN", "RIO_PESCADO"];
const actor = { id: randomUUID(), email: `reportes-${randomUUID()}@example.test` };

const centrosSeed = (db) => db.piscicultura.findMany({
  where: { codigo: { in: [...universo, ...soloCamaras] } }, orderBy: { codigo: "asc" },
});

async function seed(tx, codigo, cambios = {}) {
  const row = await tx.piscicultura.findUniqueOrThrow({ where: { codigo } });
  return Object.entries(cambios).some(([key, value]) => row[key] !== value)
    ? tx.piscicultura.update({ where: { id: row.id }, data: cambios }) : row;
}

// El cliente raíz nunca llega al servicio. Los savepoints prueban el límite
// transaccional del servicio sin confirmar las escrituras de la prueba.
function scopedDatabase(tx, auditFault) {
  const isolations = [];
  const rolledBack = [];
  return {
    isolations,
    rolledBack,
    async $transaction(work, { isolationLevel }) {
      isolations.push(isolationLevel);
      await tx.$executeRaw`SAVEPOINT reporte_service`;
      try {
        const scoped = auditFault ? {
          $queryRaw: tx.$queryRaw.bind(tx),
          reporteUnificado: tx.reporteUnificado,
          reporteUnificadoPiscicultura: tx.reporteUnificadoPiscicultura,
          auditoria: { create: auditFault },
        } : tx;
        return await work(scoped);
      } catch (error) {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT reporte_service`;
        rolledBack.push(error);
        throw error;
      } finally {
        await tx.$executeRaw`RELEASE SAVEPOINT reporte_service`;
      }
    },
  };
}

function ok(result) {
  assert.equal(result.ok, true, JSON.stringify(result));
  return result;
}

function falla(result, code, field) {
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(result.code, code);
  if (field) assert.equal(result.field, field);
}

const cabecera = (db, expectedUpdatedAt, patch, fechaEmision = fecha) =>
  upsertReporteCabecera(db, ok(validarReporteCabecera({ fechaEmision, expectedUpdatedAt, patch })).data, actor);
const detalle = (db, pisciculturaId, expectedUpdatedAt, patch) =>
  upsertReportePiscicultura(db, ok(validarReporteDetalle({ fechaEmision: fecha, expectedUpdatedAt, pisciculturaId, patch })).data, actor);

async function assertFechasLibres(tx, ...fechas) {
  assert.equal(await tx.reporteUnificado.count({ where: { fechaEmision: { in: fechas.map(dia) } } }), 0,
    "La fecha de prueba ya tiene un reporte real; no se admite modificarlo");
}

const audits = (tx) => tx.auditoria.findMany({ where: { actorEmail: actor.email, modulo: "reportes" } });
const cabeceraDb = (tx) => tx.reporteUnificado.findUnique({ where: { fechaEmision: dia() } });
const detallesDb = (tx, reporteId) =>
  tx.reporteUnificadoPiscicultura.findMany({ where: { reporteId }, orderBy: { id: "asc" } });

test("Reportes en PostgreSQL local, rollback incondicional, 20 conteos y seed intactos", async (t) => {
  const db = testClient(); // Guardia de controltotal_dev, loopback, puerto 5434, antes de crear el cliente.
  try {
    const before = await snapshot(db);
    const seedBefore = await centrosSeed(db);
    assert.equal(Object.keys(before).length, 20);
    assert.ok(Object.values(before).every(Number.isInteger));
    assert.deepEqual(seedBefore.map(({ codigo }) => codigo).sort(), [...universo, ...soloCamaras].sort());
    t.diagnostic(`Antes: ${JSON.stringify(before)}`);
    let originalError;
    try {
      await t.test("consolidado: cobertura, intersección exacta, IDs y duración desde el inicio real", async (st) =>
        withRollback(db, async (tx) => {
          await assertFechasLibres(tx, fecha, siguiente);
          const service = scopedDatabase(tx);
          const santa = await seed(tx, "SANTA_JUANA", { activa: true, orden: 1 });
          const activoB = await seed(tx, "RAHUE", { activa: true, orden: 2 });
          const activoA = await seed(tx, "PCC", { activa: true, orden: 2 });
          const soloDetalle = await seed(tx, "TRAFUN", { activa: false, orden: 4 });
          const soloEvento = await seed(tx, "LIQUINE", { activa: false, orden: 5 });
          const omitido = await seed(tx, "LOS_CIPRESES", { activa: false, orden: 6 });
          assert.equal(await tx.eventoOperacional.count({ where: {
            pisciculturaId: { in: [soloDetalle.id, omitido.id] },
            inicio: { lt: new Date("2026-07-15T11:30Z") },
            OR: [{ fin: null }, { fin: { gt: new Date("2026-07-14T11:30Z") } }],
          } }), 0, "La ventana QA requiere que Trafun y Los Cipreses no tengan eventos preexistentes intersectantes");
          const reporte = await tx.reporteUnificado.create({
            data: { fechaEmision: dia(), horaInicio: new Date("1970-01-01T07:30Z"),
              horaFin: new Date("1970-01-01T07:30Z"), responsables: [" Nombre histórico "] },
          });
          const historico = await tx.reporteUnificadoPiscicultura.create({
            data: { reporteId: reporte.id, pisciculturaId: soloDetalle.id, cabana: "", noche: "   ", tarde: "Turno histórico" },
          });
          const makeEvent = (pisciculturaId, inicio, fin, extra = {}) =>
            tx.eventoOperacional.create({
              data: { pisciculturaId, inicio: new Date(inicio), fin: fin && new Date(fin),
                tipo: "Alarma", observacion: `QA ${reporte.id}`, ...extra },
            });
           const nombreFixture = `QA ${reporte.id}`;
           const categoria = await tx.categoriaEvento.create({ data: { nombre: nombreFixture, activa: false } });
           const condicion = await tx.condicionEvento.create({ data: { nombre: nombreFixture } });
           const area = await tx.areaOperacional.create({ data: { nombre: nombreFixture } });
           const motivo = await tx.motivoEvento.create({ data: { nombre: nombreFixture } });
           const submotivo = await tx.submotivoEvento.create({ data: { nombre: nombreFixture, motivoId: motivo.id } });
           const parametro = await tx.parametro.create({ data: { codigo: reporte.id, nombre: nombreFixture, unidad: "mg/L" } });
           const largo = await makeEvent(soloEvento.id, "2026-07-14T10:00Z", "2026-07-16T13:00Z", {
             reporteOrigenId: reporte.id, categoriaId: categoria.id, condicionId: condicion.id,
             areaId: area.id, motivoId: motivo.id, submotivoId: submotivo.id, parametroId: parametro.id,
           });
           await tx.eventoEstanque.create({ data: { eventoId: largo.id, estanque: "35" } });
          const similar = await makeEvent(soloEvento.id, "2026-07-14T10:00Z", "2026-07-16T13:00Z", { reporteOrigenId: reporte.id });
          const finEnInicio = await makeEvent(omitido.id, "2026-07-14T10:00Z", "2026-07-14T11:30Z");
          const inicioEnFin = await makeEvent(soloEvento.id, "2026-07-15T11:30Z", null);
          const inicioExacto = await makeEvent(santa.id, "2026-07-14T11:30Z", "2026-07-14T12:20:59Z");
          const finExacto = await makeEvent(activoA.id, "2026-07-15T07:45Z", "2026-07-15T11:30Z");
          const abierto = await makeEvent(activoA.id, "2026-07-15T07:00Z", null);
          const futuro = await makeEvent(activoA.id, "2026-07-15T09:15Z", null);
          const ids = [largo, similar, finEnInicio, inicioEnFin, inicioExacto, finExacto, abierto, futuro].map(({ id }) => id);
          const matchingEvents = () => tx.eventoOperacional.findMany({
            where: { observacion: `QA ${reporte.id}` }, orderBy: { id: "asc" },
          });
          const originales = await matchingEvents();
          assert.equal(originales.length, ids.length);
          st.mock.timers.enable({ apis: ["Date"], now: new Date("2026-07-15T08:00:45Z") });
           let actual;
           let prox;
           let cerrado;
           const pgWarnings = [];
           // pg emite esta deprecación sin código; seguir dejando que Node la imprima.
           const onWarning = (warning) => {
             if (warning.name === "DeprecationWarning" &&
                 warning.message.startsWith("Calling client.query() when the client is already executing a query is deprecated")) {
               pgWarnings.push(warning.message);
             }
           };
           process.on("warning", onWarning);
           try {
            actual = await getReporteDiarioConsolidado(service);
            st.mock.timers.setTime(Date.parse("2026-07-15T11:30:00Z"));
            prox = await getReporteDiarioConsolidado(service);
            st.mock.timers.setTime(Date.parse("2026-07-15T13:00:00Z"));
            cerrado = await getReporteDiarioConsolidado(service, fecha);
           } finally {
             try {
               // Node puede emitir los avisos de forma diferida.
               await setImmediate();
             } finally {
               process.off("warning", onWarning);
               st.mock.timers.reset();
             }
           }
           st.diagnostic(`Avisos pg de consulta concurrente durante la lectura consolidada: ${pgWarnings.length}`);
          assert.deepEqual(service.isolations, ["RepeatableRead", "RepeatableRead", "RepeatableRead"]);
          assert.equal(actual.cabecera.fechaEmision, fecha);
          assert.deepEqual(actual.cabecera.ventana, {
            fechaInicioStr: "2026-07-14", periodoInicio: "2026-07-14T11:30:00.000Z", periodoFin: "2026-07-15T11:30:00.000Z",
          });
          assert.deepEqual(actual.cabecera.responsables, [" Nombre histórico ", "", ""]);
          assert.deepEqual(prox.cabecera, {
            id: null, fechaEmision: siguiente, horaInicio: "07:30", horaFin: "07:30", responsables: ["", "", ""],
            updatedAt: null, existeEnBd: false,
            ventana: { fechaInicioStr: fecha, periodoInicio: "2026-07-15T11:30:00.000Z", periodoFin: "2026-07-16T11:30:00.000Z" },
          });

          const centros = new Map(actual.pisciculturas.map((row) => [row.pisciculturaId, row]));
          assert.deepEqual([...centros.keys()], [santa, activoA, activoB, soloDetalle, soloEvento].map(({ id }) => id));
          assert.ok(!centros.has(omitido.id));
          assert.equal(centros.get(soloDetalle.id).id, historico.id);
          assert.equal(centros.get(soloDetalle.id).tarde, "Turno histórico");
          assert.deepEqual(centros.get(soloDetalle.id).eventos, []);
          assert.equal(centros.get(soloEvento.id).id, null);
          assert.equal(centros.get(soloEvento.id).activa, false);
          assert.equal(centros.get(activoB.id).id, null);

          const eventos = (data) => data.pisciculturas.flatMap(({ eventos }) => eventos).filter(({ id }) => ids.includes(id));
           const enActual = eventos(actual);
           const enProx = eventos(prox);
           const eventoRelacionado = enActual.find(({ id }) => id === largo.id);
           assert.deepEqual(
             [eventoRelacionado.piscicultura.id, eventoRelacionado.categoria.id, eventoRelacionado.condicion.id,
               eventoRelacionado.area.id, eventoRelacionado.motivo.id, eventoRelacionado.submotivo.id,
               eventoRelacionado.parametro.id, eventoRelacionado.estanques],
             [soloEvento.id, categoria.id, condicion.id, area.id, motivo.id, submotivo.id, parametro.id, ["35"]],
           );
           assert.equal(eventoRelacionado.categoria.activa, false);
          const minutos = (evs, evt) => evs.find(({ id }) => id === evt.id)?.duracionMinutosAlCorte;
          assert.deepEqual(enActual.map(({ id }) => id).sort(), [largo, similar, inicioExacto, finExacto, abierto, futuro].map(({ id }) => id).sort());
          assert.deepEqual(centros.get(soloEvento.id).eventos.filter(({ id }) => ids.includes(id)).map(({ id }) => id),
            [largo.id, similar.id].sort().reverse());
          assert.deepEqual(enProx.map(({ id }) => id).sort(), [largo, similar, inicioEnFin, abierto, futuro].map(({ id }) => id).sort());
          assert.equal(enProx.find(({ id }) => id === largo.id).reporteOrigenId, reporte.id);
          assert.equal(minutos(enActual, largo), 1320); // Desde 10:00 de ayer, no desde las 11:30.
          assert.equal(minutos(enActual, inicioExacto), 50); // Cierre real, segundos truncados.
          assert.equal(minutos(enActual, finExacto), 15); // Fin igual al corte: el reloj aún manda.
          assert.equal(minutos(enActual, abierto), 60);
          assert.equal(minutos(enActual, futuro), 0);
          assert.equal(minutos(eventos(cerrado), largo), 1530);
          assert.deepEqual(await matchingEvents(), originales);
          assert.equal((await cabeceraDb(tx)).id, reporte.id);
          assert.equal(await tx.reporteUnificado.count({ where: { fechaEmision: dia(siguiente) } }), 0);
          falla(await detalle(service, soloEvento.id, reporte.updatedAt.toISOString(), { tarde: "No permitido" }),
            "INACTIVE_CENTER", "pisciculturaId");
          const limpio = ok(await detalle(service, soloDetalle.id, reporte.updatedAt.toISOString(), { cabana: null, noche: " " }));
          assert.ok(limpio.changed && limpio.updatedAt > reporte.updatedAt.toISOString());
          const persistido = await tx.reporteUnificadoPiscicultura.findUniqueOrThrow({ where: { id: historico.id } });
          assert.deepEqual([persistido.cabana, persistido.noche, persistido.tarde], [null, null, "Turno histórico"]);
          const [limpieza] = await audits(tx);
          assert.deepEqual([limpieza.antes.cabana, limpieza.antes.noche], ["", "   "]);
          assert.deepEqual([limpieza.despues.cabana, limpieza.despues.noche], [null, null]);
          const repetido = ok(await detalle(service, soloDetalle.id, limpio.updatedAt, { cabana: null, noche: "" }));
          assert.equal(repetido.changed, false);
           assert.equal(repetido.updatedAt, limpio.updatedAt);
           assert.equal((await audits(tx)).length, 1);
           assert.deepEqual(pgWarnings, [], "La lectura consolidada no debe solapar consultas en el cliente pg");
        }));

      await t.test("universo de seis: excluye centros de cámaras y ajenos aunque tengan histórico", () =>
        withRollback(db, async (tx) => {
          await assertFechasLibres(tx, fecha);
          const service = scopedDatabase(tx);
          const permitidos = [];
          for (const [i, codigo] of universo.entries()) {
            permitidos.push(await seed(tx, codigo, { activa: true, orden: i + 1 }));
          }
          const excluidos = [];
          for (const [i, codigo] of soloCamaras.entries()) {
            excluidos.push(await seed(tx, codigo, { activa: i !== 2, orden: i }));
          }
          const uid = randomUUID();
          excluidos.push(await tx.piscicultura.create({ data: {
            codigo: `AJENO_${uid}`, nombre: " SANtÁ  JUANA ", activa: true, orden: 0,
          } }), await tx.piscicultura.create({ data: {
            nombre: `Centro ajeno sin código ${uid}`, activa: false, orden: 0,
          } }));
          const reporte = await tx.reporteUnificado.create({ data: {
            fechaEmision: dia(), horaInicio: new Date("1970-01-01T07:30Z"), horaFin: new Date("1970-01-01T07:30Z"),
            responsables: [],
          } });
          const historicos = [];
          for (const [i, { id }] of excluidos.entries()) {
            const observacion = `Excluido ${i} ${uid}`;
            const det = await tx.reporteUnificadoPiscicultura.create({ data: {
              reporteId: reporte.id, pisciculturaId: id, novedades: observacion,
            } });
            const ev = await tx.eventoOperacional.create({ data: {
              pisciculturaId: id, inicio: new Date("2026-07-15T09:00Z"), fin: new Date("2026-07-15T09:15Z"),
              tipo: "Falla", observacion, reporteOrigenId: reporte.id,
            } });
            historicos.push({ det, ev });
          }
          const { pisciculturas } = await getReporteDiarioConsolidado(service, fecha);
          assert.deepEqual(pisciculturas.map(({ codigo }) => codigo), universo);
          assert.deepEqual(pisciculturas.map(({ pisciculturaId }) => pisciculturaId), permitidos.map(({ id }) => id));
          for (const { det, ev } of historicos) {
            assert.ok(pisciculturas.every((centro) => centro.id !== det.id && centro.eventos.every(({ id }) => id !== ev.id)));
            assert.deepEqual(await tx.reporteUnificadoPiscicultura.findUnique({ where: { id: det.id } }), det);
            assert.deepEqual(await tx.eventoOperacional.findUnique({ where: { id: ev.id } }), ev);
          }
        }));

      await t.test("fallback sin código: normaliza nombre, prioriza código exacto y no elige homónimos", () =>
        withRollback(db, async (tx) => {
          await assertFechasLibres(tx, fecha);
          const service = scopedDatabase(tx);
          const liquine = await seed(tx, "LIQUINE", { activa: true, orden: 5 });
          const variante = await tx.piscicultura.create({ data: { nombre: "  lÍ  QuiN\u0303E  ", orden: 0 } });
          const leer = async () => (await getReporteDiarioConsolidado(service, fecha)).pisciculturas;
          let filas = await leer();
          assert.ok(filas.some(({ pisciculturaId }) => pisciculturaId === liquine.id));
          assert.ok(filas.every(({ pisciculturaId }) => pisciculturaId !== variante.id));

          await tx.piscicultura.delete({ where: { id: variante.id } }); // Solo se elimina un fixture recién creado.
          const nombre = "  lÍ  QuiN\u0303E  ";
          await tx.piscicultura.update({ where: { id: liquine.id }, data: { codigo: null, nombre, activa: false } });
          const reporte = await tx.reporteUnificado.create({ data: {
            fechaEmision: dia(), horaInicio: new Date("1970-01-01T07:30Z"), horaFin: new Date("1970-01-01T07:30Z"),
            responsables: [],
          } });
          const detalle = await tx.reporteUnificadoPiscicultura.create({ data: {
            reporteId: reporte.id, pisciculturaId: liquine.id, novedades: "Respaldo histórico",
          } });
          filas = await leer();
          assert.deepEqual(filas.filter(({ pisciculturaId }) => pisciculturaId === liquine.id).map((centro) =>
            [centro.id, centro.codigo, centro.nombre, centro.activa, centro.novedades]),
          [[detalle.id, null, nombre, false, "Respaldo histórico"]]);

          const homonimo = await tx.piscicultura.create({ data: { nombre: " LIQUÍNE ", orden: 0 } });
          filas = await leer();
          assert.ok(filas.every(({ pisciculturaId }) => ![liquine.id, homonimo.id].includes(pisciculturaId)));

          await tx.piscicultura.update({ where: { id: liquine.id }, data: { codigo: "LIQUINE" } });
          filas = await leer();
          assert.ok(filas.some(({ id, codigo, activa }) => id === detalle.id && codigo === "LIQUINE" && !activa));
          assert.ok(filas.every(({ pisciculturaId }) => pisciculturaId !== homonimo.id));
        }));

      await t.test("alta implícita, revisión global, no-op, inactivos y auditorías funcionales", () =>
        withRollback(db, async (tx) => {
          await assertFechasLibres(tx, fecha);
          const service = scopedDatabase(tx);
          const sitio = await seed(tx, "SANTA_JUANA", { activa: true });
          const otro = await seed(tx, "RAHUE", { activa: true });
          const inactivo = await seed(tx, "TRAFUN", { activa: false });
          const legacyCounts = async () => [await tx.reporteDiario.count(), await tx.reporteDiarioPiscicultura.count()];
          const legacyBefore = await legacyCounts();
          falla(await detalle(service, randomUUID(), null, { cabana: null }), "NOT_FOUND", "pisciculturaId");
          falla(await detalle(service, inactivo.id, null, { cabana: null }), "INACTIVE_CENTER", "pisciculturaId");
          assert.equal(await cabeceraDb(tx), null);
          assert.deepEqual(await audits(tx), []);

          const alta = ok(await detalle(service, sitio.id, null, { cabana: " Turno inicial ", novedades: " \n " }));
          assert.equal(alta.changed, true);
          assert.match(alta.updatedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
          const row = await cabeceraDb(tx);
          assert.equal(row.updatedAt.toISOString(), alta.updatedAt);
          assert.deepEqual(row.responsables, []);
          const inicial = { id: alta.detalle.id, pisciculturaId: sitio.id, cabana: "Turno inicial", tarde: null, noche: null, novedades: null };
          assert.deepEqual(alta.detalle, inicial);
          const metaInicial = { fechaEmision: fecha, horaInicio: "07:30", horaFin: "07:30", responsables: [] };
          const detalleSnapshot = (saved) => ({ fechaEmision: fecha, reporteId: row.id, ...saved });
          const auditInicial = await audits(tx);
          assert.equal(auditInicial.length, 2);
          for (const [entidad, entidadId, despues] of [
            ["reporte_unificado", row.id, metaInicial],
            ["reporte_unificado_piscicultura", alta.detalle.id, detalleSnapshot(inicial)],
          ]) {
            const audit = auditInicial.find((item) => item.entidad === entidad);
            assert.deepEqual({ entidadId: audit.entidadId, accion: audit.accion, antes: audit.antes, despues: audit.despues },
              { entidadId, accion: "CREATE", antes: null, despues });
          }

          const responsables = ["Camilo Moraga", "", "Nicolás Carvajal Guzmán"];
          const cambio = ok(await cabecera(service, alta.updatedAt, { responsables, horaFin: "08:20" }));
          assert.equal(cambio.changed, true);
          assert.ok(cambio.updatedAt > alta.updatedAt);
          assert.deepEqual(cambio.cabecera.responsables, responsables);
          assert.equal(cambio.cabecera.ventana.periodoFin, "2026-07-15T12:20:00.000Z");

          const estable = await cabeceraDb(tx);
          const detallesEstables = await detallesDb(tx, row.id);
          falla(await detalle(service, otro.id, null, { tarde: "no crear" }), "CONFLICT", "expectedUpdatedAt");
          falla(await detalle(service, otro.id, alta.updatedAt, { tarde: "no crear" }), "CONFLICT", "expectedUpdatedAt");
          falla(await cabecera(service, alta.updatedAt, { responsables }), "CONFLICT", "expectedUpdatedAt");
          assert.equal(ok(await cabecera(service, cambio.updatedAt, { responsables })).changed, false);
          const noop = ok(await detalle(service, sitio.id, cambio.updatedAt, { cabana: " Turno inicial " }));
          assert.equal(noop.changed, false);
          assert.equal(noop.updatedAt, cambio.updatedAt);
          assert.deepEqual(await cabeceraDb(tx), estable);
          assert.deepEqual(await detallesDb(tx, row.id), detallesEstables);
          assert.equal((await audits(tx)).length, 3);

          await tx.piscicultura.update({ where: { id: sitio.id }, data: { activa: false } });
          const editado = ok(await detalle(service, sitio.id, cambio.updatedAt, { cabana: null, novedades: " - Nueva\n**nota** " }));
          assert.ok(editado.changed && editado.updatedAt > cambio.updatedAt);
          assert.deepEqual(editado.detalle, { ...inicial, cabana: null, novedades: "- Nueva\n**nota**" });
          falla(await cabecera(service, cambio.updatedAt, { horaFin: "08:00" }), "CONFLICT", "expectedUpdatedAt");
          const persisted = await getReporteDiarioConsolidado(service, fecha);
          const guardado = persisted.pisciculturas.find(({ pisciculturaId }) => pisciculturaId === sitio.id);
          assert.equal(guardado.id, editado.detalle.id);
          assert.equal(guardado.novedades, editado.detalle.novedades);
          assert.equal(guardado.cabana, null);
          assert.equal(persisted.cabecera.updatedAt, editado.updatedAt);

          const cambiosAuditados = (await audits(tx)).filter(({ accion }) => accion === "UPDATE");
          assert.equal(cambiosAuditados.length, 2, "El bump técnico por edición de detalle no audita la cabecera");
          const meta = cambiosAuditados.find(({ entidadId }) => entidadId === row.id);
          assert.deepEqual(meta.antes, metaInicial);
          assert.deepEqual(meta.despues, { ...metaInicial, horaFin: "08:20", responsables });
          const audit = cambiosAuditados.find(({ entidadId }) => entidadId === alta.detalle.id);
          assert.deepEqual(audit.antes, detalleSnapshot(inicial));
          assert.deepEqual(audit.despues, detalleSnapshot(editado.detalle));
          assert.equal((await audits(tx)).length, 4);
          assert.deepEqual(await legacyCounts(), legacyBefore, "El flujo no usa las tablas diarias históricas");
          assert.ok(service.isolations.slice(0, -1).every((level) => level === "ReadCommitted"));
        }));

      await t.test("fallo de auditoría revierte el alta implícita, detalle y primera auditoría en el savepoint", () =>
        withRollback(db, async (tx) => {
          await assertFechasLibres(tx, fecha);
          const sitio = await seed(tx, "PCC", { activa: true });
          const fallo = new Error("Fallo inyectado de auditoría de detalle");
          let observed;
          const service = scopedDatabase(tx, async (args) => {
            if (args.data.entidad === "reporte_unificado") return tx.auditoria.create(args);
            const row = await cabeceraDb(tx);
            observed = { row, detalles: row && await detallesDb(tx, row.id), audit: await audits(tx) };
            throw fallo;
          });
          const result = await detalle(service, sitio.id, null, { tarde: "No debe persistir" });
          falla(result, "UNAVAILABLE");
          assert.equal(service.rolledBack.length, 1);
          assert.equal(service.rolledBack[0], fallo, "El error debe salir del callback transaccional");
          assert.ok(observed?.row);
          assert.equal(observed.detalles.length, 1);
          assert.equal(observed.detalles[0].tarde, "No debe persistir");
          assert.deepEqual(observed.audit.map(({ entidadId, accion }) => [entidadId, accion]), [[observed.row.id, "CREATE"]]);
          assert.equal(await cabeceraDb(tx), null, "Debe revertirse antes del rollback de la prueba");
          assert.deepEqual(await detallesDb(tx, observed.row.id), []);
          assert.deepEqual(await audits(tx), []);
        }));

      await t.test("fallo de auditoría en edición revierte cambios y restaura la revisión global", () =>
        withRollback(db, async (tx) => {
          await assertFechasLibres(tx, fecha);
          const sitio = await seed(tx, "LIQUINE", { activa: true });
          const alta = ok(await detalle(scopedDatabase(tx), sitio.id, null, { tarde: "Original" }));
          const row = await cabeceraDb(tx);
          const originales = await detallesDb(tx, row.id);
          const auditOriginal = await audits(tx);
          let observed;
          const service = scopedDatabase(tx, async () => {
            observed = { row: await cabeceraDb(tx), detalles: await detallesDb(tx, row.id) };
            throw new Error("Fallo inyectado de auditoría en edición");
          });
          falla(await detalle(service, sitio.id, alta.updatedAt, { tarde: "Revertida" }), "UNAVAILABLE");
          assert.equal(observed?.detalles[0].tarde, "Revertida");
          assert.ok(observed.row.updatedAt > row.updatedAt);
          assert.deepEqual(await cabeceraDb(tx), row);
          assert.deepEqual(await detallesDb(tx, row.id), originales);
          assert.deepEqual(await audits(tx), auditOriginal);
        }));
    } catch (error) {
      originalError = error;
      throw error;
    } finally {
      try {
        const after = await snapshot(db);
        t.diagnostic(`Después: ${JSON.stringify(after)}`);
        assert.deepEqual(after, before, "No pueden quedar filas agregadas o eliminadas después de los rollbacks");
        assert.deepEqual(await centrosSeed(db), seedBefore, "El rollback también debe restaurar los atributos del seed");
      } catch (snapshotError) {
        if (originalError) throw new AggregateError([originalError, snapshotError], "Fallaron las pruebas y el snapshot final");
        throw snapshotError;
      }
    }
  } finally {
    await db.$disconnect();
  }
});
