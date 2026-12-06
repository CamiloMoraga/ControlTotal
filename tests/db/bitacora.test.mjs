import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { getBitacoraDia } from "../../src/lib/bitacora/queries.ts";
import { upsertBitacoraCentro } from "../../src/lib/bitacora/writes.ts";
import { expectConstraint, snapshot, testClient, withRollback } from "./helpers.ts";

const fecha = "2026-07-15";
const otraFecha = "2026-07-16";
const date = (dia = fecha) => new Date(`${dia}T00:00:00.000Z`);
const codigos = ["SANTA_JUANA", "RAHUE", "PCC"];
const actor = `bitacora-${randomUUID()}@example.test`;
const camposVacios = { cabana: null, tarde: null, noche: null, contenido: null };

const guardar = (db, { id }, expectedUpdatedAt, patch, dia = fecha) =>
  upsertBitacoraCentro(db, { pisciculturaId: id, fecha: dia, expectedUpdatedAt, patch }, actor);
const fila = (tx, { id }, dia = fecha) =>
  tx.bitacoraDiaria.findUnique({ where: { pisciculturaId_fecha: { pisciculturaId: id, fecha: date(dia) } } });
const auditorias = (tx) =>
  tx.auditoria.findMany({ where: { actorEmail: actor, modulo: "bitacora" }, orderBy: { id: "asc" } });
const centrosSeed = (db) => db.piscicultura.findMany({ where: { codigo: { in: codigos } }, orderBy: { codigo: "asc" } });
const centroVacio = ({ id, codigo, nombre, activa }) =>
  ({ pisciculturaId: id, codigo, nombre, activa, id: null, updatedAt: null, existeEnBd: false, ...camposVacios });

function ok(result) {
  assert.equal(result.ok, true, JSON.stringify(result));
  return result;
}

function falla(result, code, field) {
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(result.code, code);
  if (field) assert.equal(result.field, field);
}

async function assertFechasLibres(tx, ...dias) {
  assert.equal(await tx.bitacoraDiaria.count({ where: { fecha: { in: dias.map(date) } } }), 0,
    "La fecha de prueba ya contiene una bitácora; no se puede usar para fixtures");
}

async function prepararCentros(tx) {
  const centros = [];
  for (const [index, codigo] of codigos.entries()) {
    const original = await tx.piscicultura.findUniqueOrThrow({ where: { codigo } });
    const data = { activa: true, orden: index + 1 };
    centros.push(original.activa && original.orden === data.orden
      ? original : await tx.piscicultura.update({ where: { id: original.id }, data }));
  }
  return centros;
}

// El savepoint emula el límite de la transacción del servicio dentro del rollback externo.
// Se registra el aislamiento pedido; el wrapper no cambia el aislamiento real del tx externo.
function scopedDatabase(tx, auditFault) {
  return {
    isolations: [],
    rolledBack: [],
    async $transaction(work, { isolationLevel }) {
      this.isolations.push(isolationLevel);
      await tx.$executeRaw`SAVEPOINT bitacora_service`;
      try {
        return await work(auditFault ? {
          $queryRaw: tx.$queryRaw.bind(tx),
          bitacoraDiaria: tx.bitacoraDiaria,
          auditoria: { create: auditFault },
        } : tx);
      } catch (error) {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT bitacora_service`;
        this.rolledBack.push(error);
        throw error;
      } finally {
        await tx.$executeRaw`RELEASE SAVEPOINT bitacora_service`;
      }
    },
  };
}

function auditSnapshot(registro) {
  const { id, pisciculturaId, cabana, tarde, noche, contenido, updatedAt } = registro;
  return { id, pisciculturaId, fecha, cabana, tarde, noche, contenido, updatedAt };
}

function assertAudit(audit, accion, antes, despues) {
  const { actorEmail, modulo, entidad, entidadId } = audit;
  assert.deepEqual({ actorEmail, modulo, entidad, entidadId, accion: audit.accion, antes: audit.antes, despues: audit.despues },
    { actorEmail: actor, modulo: "bitacora", entidad: "bitacora_diaria", entidadId: despues.id, accion, antes, despues });
}

test("Bitácora en PostgreSQL local: rollback incondicional, 20 conteos y seed intactos", async (t) => {
  const db = testClient();
  try {
    const before = await snapshot(db);
    const seedBefore = await centrosSeed(db);
    assert.equal(Object.keys(before).length, 20);
    assert.ok(Object.values(before).every(Number.isInteger));
    assert.deepEqual(seedBefore.map(({ codigo }) => codigo), [...codigos].sort());
    t.diagnostic(`Antes (20 tablas): ${JSON.stringify(before)}`);

    const pgWarnings = [];
    const onWarning = (warning) => {
      if (warning.name === "DeprecationWarning" &&
          warning.message.startsWith("Calling client.query() when the client is already executing a query is deprecated")) {
        pgWarnings.push(warning.message);
      }
    };
    process.on("warning", onWarning);
    let originalError;
    try {
      await t.test("consulta vacía ordenada, histórico inactivo y alcance estricto", (st) =>
        withRollback(db, async (tx) => {
          await assertFechasLibres(tx, fecha, otraFecha);
          const [santa, rahue, pcc] = await prepararCentros(tx);
          const service = scopedDatabase(tx);
          st.mock.timers.enable({ apis: ["Date"], now: new Date("2026-07-15T13:00:00.000Z") });
          try {
            assert.deepEqual(await getBitacoraDia(service), {
              fecha, hoySantiago: fecha, esHoy: true, centros: [santa, rahue, pcc].map(centroVacio),
            });
            const historico = ok(await guardar(service, rahue, null, { tarde: "Turno histórico" }, otraFecha));
            for (const centro of [rahue, pcc]) {
              await tx.piscicultura.update({ where: { id: centro.id }, data: { activa: false } });
            }
            for (const codigo of [`BITACORA_${randomUUID()}`, null]) {
              const ajeno = await tx.piscicultura.create({ data: { codigo, nombre: `QA ${randomUUID()}`, orden: 0 } });
              await tx.bitacoraDiaria.create({
                data: { pisciculturaId: ajeno.id, fecha: date(otraFecha), contenido: "No debe mostrarse" },
              });
              falla(await guardar(service, ajeno, null, { contenido: "No debe guardarse" }), "FORBIDDEN_SCOPE", "pisciculturaId");
              assert.equal(await fila(tx, ajeno), null);
            }
            falla(await guardar(service, { id: randomUUID() }, null, { tarde: "No existe" }), "NOT_FOUND", "pisciculturaId");
            falla(await guardar(service, rahue, historico.updatedAt, { tarde: "No editar" }, otraFecha),
              "INACTIVE_CENTER", "pisciculturaId");
            falla(await guardar(service, pcc, null, { tarde: "No crear" }), "INACTIVE_CENTER", "pisciculturaId");
            assert.deepEqual(await getBitacoraDia(service, fecha), {
              fecha, hoySantiago: fecha, esHoy: true, centros: [centroVacio(santa)],
            });
            assert.deepEqual(await getBitacoraDia(service, otraFecha), {
              fecha: otraFecha, hoySantiago: fecha, esHoy: false,
              centros: [centroVacio(santa), { ...historico.registro, activa: false }],
            });
            assert.equal((await auditorias(tx)).length, 1);
            assert.deepEqual(service.isolations, [
              "RepeatableRead", "ReadCommitted", "ReadCommitted", "ReadCommitted",
              "ReadCommitted", "ReadCommitted", "ReadCommitted", "RepeatableRead", "RepeatableRead",
            ]);
          } finally {
            st.mock.timers.reset();
          }
        }));

      await t.test("alta vacía, CREATE/UPDATE, parche parcial, revisión, no-op y conflictos", () =>
        withRollback(db, async (tx) => {
          await assertFechasLibres(tx, fecha, otraFecha);
          const [santa] = await prepararCentros(tx);
          const service = scopedDatabase(tx);
          const vacio = ok(await guardar(service, santa, null, { cabana: null, tarde: " \r\n " }));
          assert.deepEqual(vacio, { ok: true, changed: false, updatedAt: null, registro: centroVacio(santa) });
          assert.equal(await fila(tx, santa), null);
          assert.deepEqual(await auditorias(tx), []);

          const creado = ok(await guardar(service, santa, null, {
            cabana: " Cabana ", tarde: "Primer turno", noche: "Noche", contenido: " A\r\nB ",
          }));
          const original = await fila(tx, santa);
          assert.equal(original.fecha.toISOString(), `${fecha}T00:00:00.000Z`);
          assert.deepEqual(creado, {
            ok: true, changed: true, updatedAt: original.updatedAt.toISOString(),
            registro: {
              ...centroVacio(santa), id: original.id, updatedAt: original.updatedAt.toISOString(), existeEnBd: true,
              cabana: "Cabana", tarde: "Primer turno", noche: "Noche", contenido: "A\nB",
            },
          });
          const [auditAlta] = await auditorias(tx);
          const snapAlta = auditSnapshot(creado.registro);
          assertAudit(auditAlta, "CREATE", null, snapAlta);
          const [sql] = await tx.$queryRaw`SELECT antes IS NULL AS "antesSqlNull" FROM auditoria WHERE id = ${auditAlta.id}::uuid`;
          assert.equal(sql.antesSqlNull, true, "CREATE debe guardar NULL SQL, no el literal JSON null");

          const cambio = ok(await guardar(service, santa, creado.updatedAt, {
            cabana: null, tarde: " \r\n ", contenido: " Nuevo\r\nTexto ",
          }));
          assert.equal(cambio.changed, true);
          assert.ok(Date.parse(cambio.updatedAt) - Date.parse(creado.updatedAt) >= 1);
          assert.deepEqual(cambio.registro, {
            ...creado.registro, cabana: null, tarde: null, contenido: "Nuevo\nTexto", updatedAt: cambio.updatedAt,
          });
          const leido = await getBitacoraDia(service, fecha);
          assert.deepEqual(leido.centros.find(({ codigo }) => codigo === santa.codigo), cambio.registro);
          const auditsBefore = await auditorias(tx);
          assert.equal(auditsBefore.length, 2);
          assertAudit(auditsBefore.find(({ accion }) => accion === "UPDATE"), "UPDATE", snapAlta, auditSnapshot(cambio.registro));

          const persisted = await fila(tx, santa);
          const versionFisica = () => tx.$queryRaw`SELECT ctid::text AS version FROM bitacora_diaria WHERE id = ${original.id}::uuid`;
          const versionBefore = await versionFisica();
          assert.deepEqual(ok(await guardar(service, santa, cambio.updatedAt, { contenido: " Nuevo\r\nTexto ", tarde: null })),
            { ...cambio, changed: false });
          for (const revision of [creado.updatedAt, null]) {
            falla(await guardar(service, santa, revision, { contenido: "Nuevo\nTexto" }), "CONFLICT", "expectedUpdatedAt");
          }
          falla(await guardar(service, santa, cambio.updatedAt, { contenido: "No crear" }, otraFecha),
            "CONFLICT", "expectedUpdatedAt");
          assert.equal(await fila(tx, santa, otraFecha), null);
          assert.deepEqual(await fila(tx, santa), persisted);
          assert.deepEqual(await versionFisica(), versionBefore, "El no-op y los conflictos no deben hacer UPDATE");
          assert.deepEqual(await auditorias(tx), auditsBefore);
        }));

      await t.test("UNIQUE por centro y DATE: PostgreSQL rechaza el duplicado y el savepoint recupera el tx", () =>
        withRollback(db, async (tx) => {
          await assertFechasLibres(tx, fecha, otraFecha);
          const [, rahue, pcc] = await prepararCentros(tx);
          const crear = (centro, dia) => tx.bitacoraDiaria.create({
            data: { pisciculturaId: centro.id, fecha: date(dia), contenido: "Fixture UNIQUE" },
          });
          const original = await crear(pcc, fecha);
          await expectConstraint(tx, () => crear(pcc, fecha), ["P2002", "23505"]);
          assert.deepEqual(await fila(tx, pcc), original);
          assert.ok(await crear(pcc, otraFecha));
          assert.ok(await crear(rahue, fecha));
          assert.equal(await tx.bitacoraDiaria.count({ where: { fecha: { in: [date(), date(otraFecha)] } } }), 3);
        }));

      for (const editar of [false, true]) {
        await t.test(`fallo de auditoría revierte ${editar ? "edición y revisión" : "alta"} antes del rollback externo`, () =>
          withRollback(db, async (tx) => {
            await assertFechasLibres(tx, fecha);
            const [, , centro] = await prepararCentros(tx);
            const revision = editar
              ? ok(await guardar(scopedDatabase(tx), centro, null, { tarde: "Original", noche: "Se conserva" })).updatedAt
              : null;
            const original = await fila(tx, centro);
            const auditsBefore = await auditorias(tx);
            assert.equal(auditsBefore.length, editar ? 1 : 0);
            const fallo = new Error("Fallo centinela de auditoría");
            const observed = [];
            const service = scopedDatabase(tx, async ({ data }) => {
              observed.push({ data, row: await fila(tx, centro) });
              // Sin fallo SQL: se puede observar la escritura antes del rollback al savepoint.
              throw fallo;
            });
            falla(await guardar(service, centro, revision, { tarde: "No debe persistir" }), "UNAVAILABLE");
            assert.equal(service.rolledBack.length, 1);
            assert.equal(service.rolledBack[0], fallo);
            assert.equal(observed.length, 1);
            const [{ data, row }] = observed;
            assert.equal(row.tarde, "No debe persistir");
            assert.equal(data.entidadId, row.id);
            assert.equal(data.accion, editar ? "UPDATE" : "CREATE");
            assert.equal(data.despues.updatedAt, row.updatedAt.toISOString());
            if (editar) {
              assert.equal(row.id, original.id);
              assert.ok(row.updatedAt > original.updatedAt);
              assert.equal(row.noche, "Se conserva");
            }
            assert.deepEqual(await fila(tx, centro), original);
            assert.deepEqual(await auditorias(tx), auditsBefore);
          }));
      }
    } catch (error) {
      originalError = error;
      throw error;
    } finally {
      const finalErrors = [];
      try {
        const after = await snapshot(db);
        t.diagnostic(`Después (20 tablas): ${JSON.stringify(after)}`);
        assert.deepEqual(after, before, "Los rollbacks deben conservar los 20 conteos");
        assert.deepEqual(await centrosSeed(db), seedBefore, "Los atributos del seed deben quedar intactos");
      } catch (error) {
        finalErrors.push(error);
      }
      try {
        await setImmediate();
        t.diagnostic(`DeprecationWarning de pg por consultas solapadas: ${pgWarnings.length}`);
        assert.deepEqual(pgWarnings, []);
      } catch (error) {
        finalErrors.push(error);
      } finally {
        process.off("warning", onWarning);
      }
      if (finalErrors.length) {
        if (originalError) finalErrors.unshift(originalError);
        throw new AggregateError(finalErrors, "Fallaron comprobaciones de cierre de la suite de Bitácora");
      }
    }
  } finally {
    await db.$disconnect();
  }
});
