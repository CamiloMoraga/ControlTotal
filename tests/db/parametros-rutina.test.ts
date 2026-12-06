import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { Prisma } from "../../src/generated/prisma/client";
import { queryEventos } from "../../src/lib/eventos/queries";
import { validateEventoFilters } from "../../src/lib/eventos/validation";
import { configuracionPredeterminada } from "../../src/lib/parametros-rutina/constants";
import {
  getFichaCrianzaSemanal, getJornadaParametros, type ParametrosDatabase,
} from "../../src/lib/parametros-rutina/queries";
import { validateJornadaMeta, validateMuestra } from "../../src/lib/parametros-rutina/validation";
import { saveMuestraParametros, upsertJornadaMetaAndConfig } from "../../src/lib/parametros-rutina/writes";
import { snapshot, testClient, withRollback } from "./helpers";

const day1 = "2099-09-07";
const day2 = "2099-09-08";
const day3 = "2099-09-09";
const date = (value: string) => new Date(`${value}T00:00:00.000Z`);
const measurement = (codigo: string, valor: unknown, punto = "GENERAL") => ({ codigo, punto, valor });

// Los servicios no reciben el cliente principal. Cada llamada mantiene
// semántica de rollback en un savepoint; withRollback nunca confirma la tx externa.
function serviceDatabase(tx: Prisma.TransactionClient, scoped = tx): ParametrosDatabase {
  const transact = async <T>(run: (client: Prisma.TransactionClient) => Promise<T>) => {
    await tx.$executeRaw`SAVEPOINT rutina_service`;
    try {
      return await run(scoped);
    } catch (error) {
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT rutina_service`;
      throw error;
    } finally {
      await tx.$executeRaw`RELEASE SAVEPOINT rutina_service`;
    }
  };
  return { $transaction: transact as ParametrosDatabase["$transaction"] };
}

function success<T extends { ok: boolean }>(result: T) {
  assert.equal(result.ok, true, JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
}

function failure(result: { ok: boolean; code?: string; field?: string }, code: string, field?: string) {
  assert.equal(result.ok, false);
  assert.equal(result.code, code);
  if (field) assert.equal(result.field, field);
}

function avg<T extends { codigo: string }>(
  rows: readonly { sistema: string; parametros: readonly T[] }[], sistema: string, codigo: string,
) {
  const value = rows.find((row) => row.sistema === sistema)?.parametros.find((row) => row.codigo === codigo);
  assert.ok(value, `${sistema}/${codigo}`);
  return value;
}

const meta = (db: ParametrosDatabase, fecha: string, expectedUpdatedAt: string | null, payload = {}) =>
  upsertJornadaMetaAndConfig(db, success(validateJornadaMeta({ ...payload, fecha, expectedUpdatedAt })).data);

const save = (
  db: ParametrosDatabase, fecha: string, expectedUpdatedAt: string | null, sistema: string, hora: string,
  mediciones: ReturnType<typeof measurement>[] = [], flujoAbierto?: boolean | null, configuracion?: unknown,
) => saveMuestraParametros(db, success(validateMuestra({
  fecha, expectedUpdatedAt, sistema, hora, mediciones, flujoAbierto, configuracion,
})).data);

test("Rutina Santa Juana en PostgreSQL: servicios inyectados, rollback y 20 tablas intactas", async (t) => {
  const db = testClient();
  // Node aísla este archivo: una advertencia de Eventos no consume la deprecación de Rutina.
  const pgWarnings: string[] = [];
  const onWarning = (warning: Error) => {
    if (warning.name === "DeprecationWarning" &&
        warning.message.startsWith("Calling client.query() when the client is already executing a query")) {
      pgWarnings.push(warning.message);
    }
  };
  process.on("warning", onWarning);
  try {
    const before = await snapshot(db);
    assert.equal(Object.keys(before).length, 20);
    t.diagnostic(`Rutina antes: ${JSON.stringify(before)}`);
    try {
      await t.test("fallback, herencia por fecha y snapshots congelados al crear por muestra/cabecera", () =>
        withRollback(db, async (tx) => {
          const service = serviceDatabase(tx);
          const { id } = await tx.piscicultura.findUniqueOrThrow({ where: { codigo: "SANTA_JUANA" } });
          await tx.piscicultura.update({ where: { id }, data: { activa: true } });
          const earliest = "0001-01-01";
          assert.equal(await tx.jornadaParametros.count({
            where: { pisciculturaId: id, fecha: { in: [earliest, day1, day2, day3].map(date) } },
          }), 0, "Los días de prueba no pueden pisar jornadas preexistentes");

          const empty = success(await getJornadaParametros(service, earliest)).data;
          const defaults = configuracionPredeterminada();
          assert.deepEqual(empty.origenConfiguracion, { tipo: "default", fecha: null });
          assert.deepEqual(empty.configuracion, defaults);
          assert.equal(empty.updatedAt, null);
          assert.deepEqual(empty.muestras, []);
          const fallbackCreated = success(await save(service, earliest, null, "HATCHERY", "00:00"));
          assert.deepEqual(fallbackCreated.dia.origenConfiguracion, { tipo: "jornada", fecha: earliest });
          assert.deepEqual(fallbackCreated.dia.configuracion, defaults);
          assert.equal(fallbackCreated.changed, true);
          assert.deepEqual(fallbackCreated.dia.muestras, []);

          const configA = { ...defaults, fryEstanques: { ...defaults.fryEstanques, F5: "Estanque norte" },
            ongrowingEstanques: ["35", "49"] };
          const configB = { ...defaults, fryEstanques: { ...defaults.fryEstanques, F4: "Estanque sur" }, smolt2Estanques: ["20"] };
          const first = success(await meta(service, day1, null, { configuracion: configA, responsable: " Primer día " }));
          assert.equal(first.dia.responsable, "Primer día");
          const inherited = success(await getJornadaParametros(service, day2)).data;
          assert.deepEqual(inherited.origenConfiguracion, { tipo: "heredada", fecha: day1 });
          assert.deepEqual(inherited.configuracion, configA);
          const second = success(await save(service, day2, null, "FRY", "00:00"));
          assert.deepEqual(second.dia.origenConfiguracion, { tipo: "jornada", fecha: day2 });
          assert.deepEqual(second.dia.configuracion, configA);
          const edited = success(await meta(service, day1, first.updatedAt, { configuracion: configB }));
          assert.deepEqual(edited.dia.configuracion, configB);
          assert.equal(edited.dia.responsable, "Primer día");
          const third = success(await meta(service, day3, null));
          assert.deepEqual(third.dia.origenConfiguracion, { tipo: "jornada", fecha: day3 });
          assert.deepEqual(third.dia.configuracion, configA);
          for (const [fecha, expected] of [[earliest, defaults], [day1, configB], [day2, configA], [day3, configA]] as const) {
            const row = await tx.jornadaParametros.findUniqueOrThrow({ where: { pisciculturaId_fecha: { pisciculturaId: id, fecha: date(fecha) } } });
            assert.deepEqual(row.configuracion, expected);
            const reread = success(await getJornadaParametros(service, fecha)).data;
            assert.deepEqual(reread.configuracion, expected);
            assert.deepEqual(reread.origenConfiguracion, { tipo: "jornada", fecha });
          }
        }));

      await t.test("configuración explícita al crear por muestra; cabecera exclusiva y legado sin materialización implícita", () =>
        withRollback(db, async (tx) => {
          const service = serviceDatabase(tx);
          const { id } = await tx.piscicultura.update({ where: { codigo: "SANTA_JUANA" }, data: { activa: true } });
          await tx.parametro.update({ where: { codigo: "O2" }, data: { activo: true } });
          const day4 = "2099-09-10";
          assert.equal(await tx.jornadaParametros.count({
            where: { pisciculturaId: id, fecha: { in: [day1, day2, day3, day4].map(date) } },
          }), 0, "No editar una jornada preexistente");
          const where = (fecha: string) => ({ pisciculturaId_fecha: { pisciculturaId: id, fecha: date(fecha) } });
          const stored = (fecha: string) => tx.jornadaParametros.findUniqueOrThrow({ where: where(fecha) });
          const read = async (fecha: string) => success(await getJornadaParametros(service, fecha)).data;
          const defaults = configuracionPredeterminada();
          const expected = { ...defaults, fryEstanques: { ...defaults.fryEstanques, F5: "Estanque 5" }, smolt1Estanques: ["1", "8"] };
          const explicit = { ...expected, frySensores: [" F5 ", "f4", "f3", "f2", "f1"],
            fryEstanques: { ...expected.fryEstanques, F5: " Estanque 5 " }, smolt1Estanques: ["08", "01"] };
          const first = success(await save(service, day1, null, "FRY", "00:00", [measurement("O2", "8", "F5")], undefined, explicit));
          assert.deepEqual(first.dia.origenConfiguracion, { tipo: "jornada", fecha: day1 });
          assert.deepEqual(first.dia.configuracion, expected);
          assert.equal(first.dia.responsable, null);
          assert.equal(avg(first.dia.promedios, "FRY", "O2").valor, 8);
          assert.deepEqual((await stored(day1)).configuracion, expected);
          for (const configuracion of [defaults, expected]) {
            failure(await save(service, day1, first.updatedAt, "FRY", "00:00",
              [measurement("O2", "17", "F5")], undefined, configuracion), "INVALID_INPUT", "configuracion");
            assert.deepEqual(await read(day1), first.dia);
          }

          const legacy = await tx.jornadaParametros.create({ data: {
            pisciculturaId: id, fecha: date(day2), configuracion: Prisma.DbNull, responsable: "Operador original",
          } });
          const inherited = await read(day2);
          assert.deepEqual(inherited.origenConfiguracion, { tipo: "heredada", fecha: day1 });
          assert.deepEqual(inherited.configuracion, expected);
          const noop = success(await meta(service, day2, legacy.updatedAt.toISOString()));
          assert.equal(noop.changed, false);
          assert.equal(noop.updatedAt, legacy.updatedAt.toISOString());
          assert.equal(noop.dia.responsable, "Operador original");

          let updated = success(await meta(service, day2, noop.updatedAt, { responsable: " Operadora 2 " }));
          assert.equal(updated.dia.responsable, "Operadora 2");
          assert.equal((await stored(day2)).configuracion, null);
          updated = success(await save(service, day2, updated.updatedAt, "FRY", "04:00", [measurement("O2", "10", "F5")]));
          assert.equal(avg(updated.dia.promedios, "FRY", "O2").valor, 10);
          assert.deepEqual(updated.dia.origenConfiguracion, { tipo: "heredada", fecha: day1 });
          assert.equal((await stored(day2)).configuracion, null);
          for (const responsable of [null, " \t "]) {
            updated = success(await meta(service, day2, updated.updatedAt, { responsable }));
            assert.equal(updated.changed, true);
            assert.equal((await stored(day2)).responsable, null);
            assert.equal((await stored(day2)).configuracion, null);
            updated = success(await meta(service, day2, updated.updatedAt, { responsable: "Operadora 2" }));
          }

          const assertDefault = async (fecha: string) => {
            const row = await read(fecha);
            assert.deepEqual(row.origenConfiguracion, { tipo: "default", fecha: null });
            assert.deepEqual(row.configuracion, defaults);
          };
          await assertDefault(day3); // Última jornada nula: no saltar a day1.
          const malformed = { frySensores: ["F8"] };
          await tx.jornadaParametros.create({ data: { pisciculturaId: id, fecha: date(day3), configuracion: malformed } });
          await assertDefault(day3); // Snapshot propio inválido.
          await assertDefault(day4); // Última anterior inválida: no saltar a day1.

          const previaRevision = updated.updatedAt;
          updated = success(await meta(service, day2, updated.updatedAt, { configuracion: expected }));
          assert.equal(updated.changed, true, "El snapshot explícito se materializa aunque coincida con el heredado");
          assert.ok(updated.updatedAt > previaRevision);
          assert.equal(updated.dia.responsable, "Operadora 2");
          assert.deepEqual(updated.dia.origenConfiguracion, { tipo: "jornada", fecha: day2 });
          assert.deepEqual((await stored(day2)).configuracion, expected);
          const again = success(await meta(service, day2, updated.updatedAt, { configuracion: explicit }));
          assert.equal(again.changed, false);
          assert.equal(again.updatedAt, updated.updatedAt);
          const recovered = await read(day3);
          assert.deepEqual(recovered.origenConfiguracion, { tipo: "heredada", fecha: day2 });
          assert.deepEqual(recovered.configuracion, expected);
          assert.deepEqual((await stored(day3)).configuracion, malformed);
          await assertDefault(day4);
        }));

      await t.test("4.4.1 sin etiquetas: origen propio e heredado, materialización explícita y puntos fuera de catálogo conservados", () =>
        withRollback(db, async (tx) => {
          const service = serviceDatabase(tx);
          const { id } = await tx.piscicultura.update({ where: { codigo: "SANTA_JUANA" }, data: { activa: true } });
          const o2 = await tx.parametro.update({ where: { codigo: "O2" }, data: { activo: true } });
          const where = (fecha: string) => ({ pisciculturaId_fecha: { pisciculturaId: id, fecha: date(fecha) } });
          const read = async (fecha: string) => success(await getJornadaParametros(service, fecha)).data;
          assert.equal(await tx.jornadaParametros.count({
            where: { pisciculturaId: id, fecha: { in: [day1, day2, day3].map(date) } },
          }), 0, "No editar jornadas preexistentes");
          const legacy = { frySensores: ["F9"], ongrowingEstanques: ["01", "049", "35"],
            smolt1Estanques: ["1", "8", "9"], smolt2Estanques: ["1", "9", "20"] };
          const effective = { ...configuracionPredeterminada(), ongrowingEstanques: ["35", "49"],
            smolt1Estanques: ["1", "8"], smolt2Estanques: ["9", "20"] };
          const jornada = await tx.jornadaParametros.create({
            data: { pisciculturaId: id, fecha: date(day1), configuracion: legacy },
          });
          const puntos = [
            ["FRY", "F9", "F1"], ["ONGROWING", "ESTANQUE_1", "ESTANQUE_35"],
          ] as const;
          const historicas = [];
          for (const [sistema, punto] of puntos) {
            const muestra = await tx.muestraParametro.create({ data: {
              jornadaId: jornada.id, sistema, hora: new Date("1970-01-01T00:00:00.000Z"),
            } });
            historicas.push(await tx.medicionParametro.create({
              data: { muestraId: muestra.id, parametroId: o2.id, punto, valor: "8" },
            }));
          }
          const propia = await read(day1);
          assert.deepEqual(propia.origenConfiguracion, { tipo: "jornada", fecha: day1 });
          assert.deepEqual(propia.configuracion, effective);
          const heredada = await read(day2);
          assert.deepEqual(heredada.origenConfiguracion, { tipo: "heredada", fecha: day1 });
          assert.deepEqual(heredada.configuracion, effective);
          const congelada = success(await save(service, day2, null, "FRY", "00:00"));
          assert.deepEqual(congelada.dia.origenConfiguracion, { tipo: "jornada", fecha: day2 });
          assert.deepEqual((await tx.jornadaParametros.findUniqueOrThrow({ where: where(day2) })).configuracion, effective);

          let actual = success(await meta(service, day1, propia.updatedAt, { responsable: "Operadora legado" }));
          for (const [sistema, historico, activo] of puntos) {
            actual = success(await save(service, day1, actual.updatedAt, sistema, "00:00", [measurement("O2", "0", activo)]));
            assert.equal(avg(actual.dia.promedios, sistema, "O2").valor, 4, `${sistema}: 8 retirado y 0 activo`);
            const misma = success(await save(service, day1, actual.updatedAt, sistema, "00:00", [measurement("O2", "8,0000", historico)]));
            assert.equal(misma.changed, false);
            assert.equal(misma.updatedAt, actual.updatedAt);
            failure(await save(service, day1, actual.updatedAt, sistema, "00:00", [measurement("O2", "9", historico)]),
              "INVALID_INPUT", "mediciones");
          }
          assert.deepEqual((await tx.jornadaParametros.findUniqueOrThrow({ where: where(day1) })).configuracion, legacy);
          const materializada = success(await meta(service, day1, actual.updatedAt, { configuracion: effective }));
          assert.equal(materializada.changed, true);
          assert.ok(materializada.updatedAt > actual.updatedAt);
          assert.deepEqual(materializada.dia.muestras, actual.dia.muestras);
          assert.deepEqual((await tx.jornadaParametros.findUniqueOrThrow({ where: where(day1) })).configuracion, effective);
          const repetida = success(await meta(service, day1, materializada.updatedAt, { configuracion: effective }));
          assert.equal(repetida.changed, false);
          assert.equal(repetida.updatedAt, materializada.updatedAt);
          const semana = success(await getFichaCrianzaSemanal(service, day1)).data;
          await tx.parametro.update({ where: { id: o2.id }, data: { activo: false } });
          actual = repetida;
          for (const [indice, [sistema, historico]] of puntos.entries()) {
            const fila = historicas[indice];
            assert.deepEqual(await tx.medicionParametro.findUnique({ where: { id: fila.id } }), fila);
            assert.equal(avg(semana.sistemas, sistema, "O2").dias.find((d) => d.fecha === day1)?.valor, 4);
            actual = success(await save(service, day1, actual.updatedAt, sistema, "00:00", [measurement("O2", " \t ", historico)]));
            assert.equal(avg(actual.dia.promedios, sistema, "O2").valor, 0);
            assert.equal(await tx.medicionParametro.findUnique({ where: { id: fila.id } }), null);
          }
          assert.deepEqual((await read(day2)).configuracion, effective);
        }));

      await t.test("cinco sistemas DATE/TIME, correcciones, derivación dinámica, inactivos y Eventos independientes", () =>
        withRollback(db, async (tx) => {
          await tx.$executeRaw`SET LOCAL TIME ZONE 'America/Santiago'`;
          const service = serviceDatabase(tx);
          const { id } = await tx.piscicultura.findUniqueOrThrow({ where: { codigo: "SANTA_JUANA" } });
          await tx.piscicultura.update({ where: { id }, data: { activa: true } });
          const catalog = await tx.parametro.findMany({ where: { codigo: { in: ["TEMP", "O2", "PH", "SALINIDAD"] } } });
          assert.equal(catalog.length, 4, "Se requieren los cuatro códigos de rutina en la semilla local");
          await tx.parametro.updateMany({ where: { id: { in: catalog.filter((p) => !p.activo).map((p) => p.id) } }, data: { activo: true } });
          const temp = catalog.find(({ codigo }) => codigo === "TEMP");
          assert.ok(temp);
          const auditBefore = await tx.auditoria.count();
          const fecha = "2099-09-13";
          const where = { pisciculturaId_fecha: { pisciculturaId: id, fecha: date(fecha) } };
          assert.equal(await tx.jornadaParametros.findUnique({ where }), null, "No editar una jornada preexistente");
          const initialDay = success(await getJornadaParametros(service, fecha)).data;
          const initialWeek = success(await getFichaCrianzaSemanal(service, fecha)).data;

          const inicio = new Date(`${fecha}T04:00:00.000Z`);
          const fin = new Date(`${fecha}T05:00:00.000Z`);
          const event = await tx.eventoOperacional.create({ data: {
            pisciculturaId: id, parametroId: temp.id, inicio, fin, tipo: "Incidencia", valor: "999",
            observacion: "DB_TEST_RUTINA_INDEPENDENCIA",
          } });
          assert.deepEqual(success(await getJornadaParametros(service, fecha)).data, initialDay);
          assert.deepEqual(success(await getFichaCrianzaSemanal(service, fecha)).data, initialWeek);
          const filters = validateEventoFilters({
            pisciculturaId: id, desde: inicio.toISOString(), hasta: fin.toISOString(), pageSize: "100",
          }).data;
          assert.ok(filters);
          const initialEvents = await queryEventos(tx, filters);
          assert.ok(initialEvents.rows.some((row) => row.id === event.id));

          const configuracion = { ...configuracionPredeterminada(), ongrowingEstanques: ["35", "49"],
            smolt1Estanques: ["1"], smolt2Estanques: ["9"] };
          let current = success(await meta(service, fecha, null, { configuracion }));
          const stale = current.updatedAt;
          const rows = [
            ["HATCHERY", "20:00", [measurement("TEMP", "0"), measurement("O2", "6.1234")]],
            ["FRY", "00:00", [measurement("TEMP", "10,25"), measurement("SALINIDAD", "0"), measurement("O2", "18", "F1"), measurement("O2", "8", "F2")]],
            ["ONGROWING", "00:00", [measurement("TEMP", "30"), measurement("PH", "8"), measurement("SALINIDAD", "1"),
              measurement("O2", "7", "ESTANQUE_35"), measurement("O2", "19", "ESTANQUE_49")]],
            ["SMOLT_1", "04:00", [measurement("O2", "9", "ESTANQUE_1")]],
            ["SMOLT_2", "16:00", [measurement("O2", "10", "ESTANQUE_9")]],
          ] as const;
          for (const [sistema, hora, measurements] of rows) {
            const previous = current.updatedAt;
            current = success(await save(service, fecha, previous, sistema, hora, [...measurements], false));
            assert.equal(current.changed, true);
            assert.ok(Date.parse(current.updatedAt) > Date.parse(previous), "Un cambio hijo avanza la revisión padre");
          }
          const persisted = await tx.jornadaParametros.findUniqueOrThrow({ where });
          assert.equal(persisted.updatedAt.toISOString(), current.updatedAt);
          const civil = await tx.$queryRaw<{ fecha: string; hora: string; sistema: string; flujo: boolean | null }[]>`
            SELECT j.fecha::text AS fecha, m.hora::text AS hora, m.sistema::text AS sistema, m.flujo_abierto AS flujo
            FROM jornada_parametros j JOIN muestra_parametro m ON j.id = m.jornada_id
            WHERE j.id = ${persisted.id}::uuid ORDER BY m.sistema`;
          assert.deepEqual(civil, rows.map(([sistema, hora]) => ({ fecha, hora: `${hora}:00`, sistema, flujo: null })));
          assert.equal(persisted.fecha.toISOString(), `${fecha}T00:00:00.000Z`);
          assert.deepEqual(current.dia.muestras.map(({ sistema, hora }) => [sistema, hora]), rows.map(([sistema, hora]) => [sistema, hora]));
          assert.equal(avg(current.dia.promedios, "HATCHERY", "TEMP").valor, 0);
          assert.equal(avg(current.dia.promedios, "HATCHERY", "O2").valor, 6.1234);

          const prior = current;
          failure(await save(service, fecha, stale, "FRY", "00:00", [measurement("TEMP", "31")]), "CONFLICT", "expectedUpdatedAt");
          failure(await meta(service, fecha, stale, { responsable: "Obsoleta" }), "CONFLICT", "expectedUpdatedAt");
          assert.deepEqual(success(await getJornadaParametros(service, fecha)).data, prior.dia);
          const noop = success(await save(service, fecha, current.updatedAt, "FRY", "00:00", [measurement("TEMP", "10.2500")]));
          assert.equal(noop.changed, false);
          assert.equal(noop.updatedAt, current.updatedAt);

          current = success(await meta(service, fecha, current.updatedAt, {
            configuracion: { ...configuracion, ongrowingEstanques: ["35"] },
          }));
          assert.equal(avg(current.dia.promedios, "ONGROWING", "O2").valor, 13, "El estanque 49 retirado sigue aportando");
          failure(await save(service, fecha, current.updatedAt, "ONGROWING", "00:00", [measurement("O2", "12", "ESTANQUE_49")]),
            "INVALID_INPUT", "mediciones");
          current = success(await save(service, fecha, current.updatedAt, "ONGROWING", "00:00", [measurement("O2", "", "ESTANQUE_49")]));
          assert.equal(avg(current.dia.promedios, "ONGROWING", "O2").valor, 7);

          const smolt = await tx.muestraParametro.findFirstOrThrow({ where: { jornadaId: persisted.id, sistema: "SMOLT_1" } });
          const o2 = catalog.find((p) => p.codigo === "O2");
          assert.ok(o2);
          const incompatible = await tx.medicionParametro.create({ data: {
            muestraId: smolt.id, parametroId: o2.id, punto: "F2", valor: "99",
          } });
          await tx.medicionParametro.create({ data: {
            muestraId: smolt.id, parametroId: o2.id, punto: "ESTANQUE_999999", valor: "7",
          } });
          const readSmolt = async (expected: number) => {
            const day = success(await getJornadaParametros(service, fecha)).data;
            assert.deepEqual(day.muestras.find((m) => m.sistema === "SMOLT_1")?.mediciones.map((m) => m.punto),
              ["ESTANQUE_1", "ESTANQUE_999999"]);
            const ficha = success(await getFichaCrianzaSemanal(service, fecha)).data;
            const smoltDay = avg(ficha.sistemas, "SMOLT_1", "O2").dias.find((d) => d.fecha === fecha);
            assert.equal(avg(day.promedios, "SMOLT_1", "O2").valor, expected);
            assert.equal(smoltDay?.valor, expected);
            assert.equal(smoltDay?.horas.find((row) => row.hora === "04:00")?.lecturas, 2);
          };
          await readSmolt(8);
          current = success(await save(service, fecha, current.updatedAt, "SMOLT_1", "04:00", [measurement("O2", "11", "ESTANQUE_1")]));
          await readSmolt(9);
          assert.deepEqual(await tx.medicionParametro.findUniqueOrThrow({ where: { id: incompatible.id } }), incompatible);

          current = success(await save(service, fecha, current.updatedAt, "SMOLT_2", "16:00", [measurement("O2", " \t ", "ESTANQUE_9")]));
          assert.equal(await tx.muestraParametro.count({ where: { jornadaId: persisted.id, sistema: "SMOLT_2" } }), 0);
          assert.equal(await tx.jornadaParametros.count({ where: { id: persisted.id } }), 1);
          const ongWhere = { muestra: { jornadaId: persisted.id, sistema: "ONGROWING" as const } };
          assert.equal(await tx.medicionParametro.count({ where: ongWhere }), 4);
          // Una lectura manual se elimina aun si su catálogo ya está inactivo.
          await tx.parametro.update({ where: { codigo: "PH" }, data: { activo: false } });
          current = success(await save(service, fecha, current.updatedAt, "ONGROWING", "00:00", [], true));
          const remaining = await tx.medicionParametro.findMany({ where: ongWhere, include: { parametro: true } });
          assert.deepEqual(remaining.map(({ parametro, valor }) => [parametro.codigo, valor.toString()]), [["O2", "7"]]);
          failure(await save(service, fecha, current.updatedAt, "ONGROWING", "00:00", [measurement("TEMP", "88")]), "INVALID_INPUT", "mediciones");
          assert.equal(avg(current.dia.promedios, "ONGROWING", "TEMP").valor, 10.25);
          assert.equal(avg(current.dia.promedios, "ONGROWING", "PH").valor, null);
          assert.equal(avg(current.dia.promedios, "ONGROWING", "SALINIDAD").valor, 0);
          const fichaAntes = success(await getFichaCrianzaSemanal(service, fecha)).data;
          const previousTemp = avg(fichaAntes.sistemas, "ONGROWING", "TEMP");
          assert.equal(previousTemp.dias.find((d) => d.fecha === fecha)?.valor, 10.25);
          current = success(await save(service, fecha, current.updatedAt, "FRY", "00:00", [measurement("TEMP", "14.5")]));
          const daily = success(await getJornadaParametros(service, fecha)).data;
          const weekly = success(await getFichaCrianzaSemanal(service, fecha)).data;
          assert.equal(avg(daily.promedios, "ONGROWING", "TEMP").horas[0].valor, 14.5);
          const rowAfter = avg(weekly.sistemas, "ONGROWING", "TEMP");
          assert.equal(rowAfter.dias.find((d) => d.fecha === fecha)?.valor, 14.5);
          assert.ok(previousTemp.valor !== null && rowAfter.valor !== null);
          const expectedWeekly = previousTemp.valor + (14.5 - 10.25) / rowAfter.cobertura.presentes;
          assert.ok(Math.abs(rowAfter.valor - expectedWeekly) <= Number.EPSILON * 2 * Math.max(1, Math.abs(expectedWeekly)));
          assert.equal(avg(daily.promedios, "ONGROWING", "O2").valor, 7);
          assert.equal(avg(weekly.sistemas, "ONGROWING", "O2").dias.find((d) => d.fecha === fecha)?.valor, 7);
          assert.equal(await tx.medicionParametro.count({ where: ongWhere }), 1, "La derivación no copia filas");

          await tx.parametro.update({ where: { id: temp.id }, data: { activo: false } });
          failure(await save(service, fecha, current.updatedAt, "FRY", "00:00", [measurement("TEMP", "17")]), "INVALID_REFERENCE", "mediciones");
          failure(await save(service, fecha, current.updatedAt, "FRY", "04:00", [measurement("TEMP", "17")]), "INVALID_REFERENCE", "mediciones");
          const inactive = success(await getJornadaParametros(service, fecha)).data;
          assert.equal(inactive.catalogo.find((p) => p.codigo === "TEMP")?.activo, false);
          assert.equal(avg(inactive.promedios, "ONGROWING", "TEMP").valor, 14.5);
          assert.equal(inactive.updatedAt, current.updatedAt);
          current = success(await save(service, fecha, current.updatedAt, "FRY", "00:00", [measurement("TEMP", null)]));
          assert.equal(avg(current.dia.promedios, "ONGROWING", "TEMP").valor, null);
          assert.equal(await tx.medicionParametro.count({
            where: { parametroId: temp.id, muestra: { jornadaId: persisted.id, sistema: "FRY" } },
          }), 0);

          await tx.piscicultura.update({ where: { id }, data: { activa: false } });
          failure(await meta(service, fecha, current.updatedAt, { responsable: "No se guarda" }), "INACTIVE_CENTER");
          failure(await save(service, fecha, current.updatedAt, "ONGROWING", "00:00", [], false), "INACTIVE_CENTER");
          const historical = success(await getJornadaParametros(service, fecha)).data;
          assert.equal(historical.centro.activa, false);
          assert.equal(historical.updatedAt, current.updatedAt);
          assert.deepEqual(historical.muestras, current.dia.muestras);
          const inactiveWeek = success(await getFichaCrianzaSemanal(service, fecha)).data;
          assert.equal(inactiveWeek.centro.activa, false);
          assert.equal(avg(inactiveWeek.sistemas, "ONGROWING", "O2").dias.find((d) => d.fecha === fecha)?.valor, 7);
          assert.deepEqual(await queryEventos(tx, filters), initialEvents);
          assert.deepEqual(await tx.eventoOperacional.findUnique({ where: { id: event.id } }), event);
          assert.equal(await tx.auditoria.count(), auditBefore, "La rutina no genera filas de auditoría");
        }));

      await t.test("Ficha 4.4.3: semana de cambio de año con cabecera, cero y flujo sin mediciones", () =>
        withRollback(db, async (tx) => {
          const service = serviceDatabase(tx);
          const centro = await tx.piscicultura.findUniqueOrThrow({ where: { codigo: "SANTA_JUANA" } });
          const temp = await tx.parametro.findUniqueOrThrow({ where: { codigo: "TEMP" } });
          const fechas = ["2099-12-28", "2099-12-29", "2099-12-30", "2099-12-31", "2100-01-01", "2100-01-02", "2100-01-03"];
          assert.equal(await tx.jornadaParametros.count({
            where: { pisciculturaId: centro.id, fecha: { in: fechas.map(date) } },
          }), 0, "La semana de prueba no puede pisar jornadas preexistentes");
          const jornada = (fecha: string, responsable: string) => tx.jornadaParametros.create({
            data: { pisciculturaId: centro.id, fecha: date(fecha), responsable },
          });
          await jornada("2099-12-29", "Solo cabecera QA");
          const ultimo = await jornada("2099-12-31", "Turno QA");
          await tx.muestraParametro.create({ data: {
            jornadaId: ultimo.id, sistema: "ONGROWING", hora: new Date("1970-01-01T20:00:00Z"), flujoAbierto: true,
          } });
          const primero = await jornada("2100-01-01", "Turno siguiente QA");
          await tx.muestraParametro.create({ data: {
            jornadaId: primero.id, sistema: "HATCHERY", hora: new Date("1970-01-01T00:00:00Z"),
            mediciones: { create: [{ parametroId: temp.id, punto: "GENERAL", valor: new Prisma.Decimal(0) }] },
          } });

          const ficha = success(await getFichaCrianzaSemanal(service, "2099-12-31")).data;
          assert.deepEqual(ficha.fechas, fechas);
          assert.deepEqual([ficha.lunes, ficha.domingo, ficha.anterior, ficha.siguiente],
            ["2099-12-28", "2100-01-03", "2099-12-21", "2100-01-04"]);
          const [ausente, cabecera, , flujo, lectura] = ficha.dias;
          assert.deepEqual([ausente.tieneJornada, ausente.tieneRegistro, ausente.responsable], [false, false, null]);
          assert.deepEqual([cabecera.tieneJornada, cabecera.tieneRegistro, cabecera.responsable], [true, false, "Solo cabecera QA"]);
          assert.deepEqual([flujo.tieneRegistro, flujo.responsable, flujo.horasFlujoAbierto], [true, "Turno QA", ["20:00"]]);
          assert.deepEqual([lectura.tieneRegistro, lectura.responsable], [true, "Turno siguiente QA"]);
          const filas = ficha.sistemas.map((sistema) => sistema.parametros.map(({ codigo }) => codigo));
          assert.deepEqual(filas, [
            ["TEMP", "PH", "O2"], ...Array.from({ length: 4 }, () => ["TEMP", "PH", "SALINIDAD", "O2"]),
          ]);
          const temperatura = avg(ficha.sistemas, "HATCHERY", "TEMP");
          assert.deepEqual([temperatura.formato, temperatura.cobertura.presentes], ["0.0", 1]);
          assert.equal(temperatura.dias[3].formato, null);
          assert.equal(temperatura.dias[4].horas[0].formato, "0.0");
          const derivada = avg(ficha.sistemas, "ONGROWING", "TEMP").dias[3].horas[5];
          assert.deepEqual([derivada.origen, derivada.formato, derivada.lecturas], ["FRY", null, 0]);
        }));

      await t.test("colisión de creación: error UNIQUE real inyectado tras lectura de ausencia", () =>
        withRollback(db, async (tx) => {
          const fecha = "2099-10-01";
          const centro = await tx.piscicultura.update({ where: { codigo: "SANTA_JUANA" }, data: { activa: true } });
          const where = { pisciculturaId_fecha: { pisciculturaId: centro.id, fecha: date(fecha) } };
          assert.equal(await tx.jornadaParametros.findUnique({ where }), null);
          let injected = 0;
          // Una escritura competidora comprometida no puede usar la tx con rollback.
          // Insertar la misma clave justo antes del INSERT produce un P2002 real sin confirmar nada.
          const scoped = {
            $queryRaw: tx.$queryRaw.bind(tx),
            jornadaParametros: {
              findFirst: tx.jornadaParametros.findFirst.bind(tx.jornadaParametros),
              create: async (args: Prisma.JornadaParametrosCreateArgs) => {
                await tx.jornadaParametros.create({ data: { ...args.data, responsable: "Ganadora simulada" } });
                injected++;
                return tx.jornadaParametros.create(args);
              },
            },
          // Superficie intencionalmente mínima para interceptar el INSERT fallido.
          } as unknown as Prisma.TransactionClient;
          const conflict = await meta(serviceDatabase(tx, scoped), fecha, null, { responsable: "Perdedora" });
          failure(conflict, "CONFLICT", "expectedUpdatedAt");
          assert.equal(injected, 1);
          assert.equal(await tx.jornadaParametros.findUnique({ where }), null);
        }));
    } finally {
      const after = await snapshot(db);
      t.diagnostic(`Rutina después: ${JSON.stringify(after)}`);
      assert.deepEqual(after, before, "El rollback debe preservar los 20 conteos");
    }
  } finally {
    try {
      await db.$disconnect();
    } finally {
      await setImmediate();
      process.off("warning", onWarning);
    }
  }
  await t.test("lecturas de Rutina y del listado de Eventos sin deprecación pg por consultas solapadas", () => {
    assert.deepEqual(pgWarnings, []);
  });
});
