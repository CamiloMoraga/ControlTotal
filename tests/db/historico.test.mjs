import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { getHistorico } from "../../src/lib/historico/queries.ts";
import { snapshot, testClient, withRollback } from "./helpers.ts";

const dia = "2001-07-15";
const anterior = "2001-07-14";
const siguiente = "2001-07-16";
const date = (fecha) => new Date(`${fecha}T00:00:00.000Z`);
const inicio = new Date(`${dia}T04:00:00.000Z`);
const instante = (minutos) => new Date(inicio.getTime() + minutos * 60_000);
const ahora = instante(360);
const ids = (resultado) => resultado.items.map(({ id }) => id);
const centroDTO = ({ id, nombre, activa, orden }) => ({ id, nombre, activa, orden });

// Mantiene visibles los fixtures sin confirmar. Registra el aislamiento pedido,
// pero un savepoint no cambia el aislamiento externo ni prueba un snapshot concurrente.
function dbConFixtures(tx, aislamientos) {
  return {
    async $transaction(work, { isolationLevel }) {
      aislamientos.push(isolationLevel);
      await tx.$executeRaw`SAVEPOINT historico_service`;
      try {
        return await work(tx);
      } catch (error) {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT historico_service`;
        throw error;
      } finally {
        await tx.$executeRaw`RELEASE SAVEPOINT historico_service`;
      }
    },
  };
}

async function verificarEventos(tx, consultar, { activo, inactivo, marca }) {
  const catalogos = {};
  for (const [campo, modelo, flag, extra] of [
    ["categoria", "categoriaEvento", "activa"],
    ["condicion", "condicionEvento", "activa"],
    ["area", "areaOperacional", "activa"],
    ["motivo", "motivoEvento", "activo"],
    ["submotivo", "submotivoEvento", "activo", () => ({ motivoId: catalogos.motivo.id })],
    ["parametro", "parametro", "activo", () => ({ codigo: randomUUID(), unidad: "mg/L" })],
  ]) {
    const fila = await tx[modelo].create({ data: { nombre: `${marca} ${campo}`, [flag]: false, ...extra?.() } });
    catalogos[campo] = { id: fila.id, nombre: fila.nombre, [flag]: false };
    if (campo === "parametro") catalogos[campo].unidad = fila.unidad;
    if (campo === "submotivo") catalogos[campo].motivoId = fila.motivoId;
  }
  const crear = (centro, desde, hasta, extra = {}) => tx.eventoOperacional.create({
    data: {
      pisciculturaId: centro.id, inicio: instante(desde), fin: hasta === null ? null : instante(hasta),
      observacion: marca, ...extra,
    },
  });
  const refs = Object.fromEntries(Object.entries(catalogos).map(([campo, fila]) => [`${campo}Id`, fila.id]));
  const abierto = await crear(inactivo, -1, null, { ...refs, tipo: "Alarma", valor: "3.4", ocurrencias: 7 });
  const enInicio = await crear(activo, 0, 1, { tipo: "Falla" });
  const empateBajo = await crear(activo, 120, 121, { tipo: "Alarma" });
  const empateAlto = await crear(inactivo, 120, 122, { tipo: "Alarma" });
  const empateDesc = [empateBajo.id, empateAlto.id].sort().reverse();
  const cruzaFin = await crear(activo, 1439, 1441, { tipo: "Incidencia" });
  await crear(activo, -60, 0, { tipo: "Incidencia" });
  await crear(activo, 1440, null, { tipo: "Incidencia" });
  const inserciones = ["2", "10", `${marca} estanque A`, `${marca} estanque B`];
  await tx.eventoEstanque.createMany({ data: inserciones.map((estanque) => ({ eventoId: abierto.id, estanque })) });
  const q = marca;
  const todos = await consultar({ q, tipoCamara: "INTERMITENTE" });
  const orden = [cruzaFin.id, ...empateDesc, enInicio.id, abierto.id];
  assert.deepEqual(ids(todos), orden);
  assert.deepEqual(todos.paginacion, { page: 1, pageSize: 25, total: 5, totalPages: 1, truncated: false });
  assert.ok(!todos.pisciculturas.some(({ id }) => id === inactivo.id));
  const seleccion = await consultar({ q, pisciculturaId: inactivo.id, estado: "abierto", tipo: "ALARMA" });
  assert.deepEqual(ids(seleccion), [abierto.id]);
  assert.deepEqual(seleccion.pisciculturas.find(({ id }) => id === inactivo.id), centroDTO(inactivo));
  const [item] = seleccion.items;
  assert.deepEqual(item.piscicultura, centroDTO(inactivo));
  for (const [campo, esperado] of Object.entries(catalogos)) assert.deepEqual(item[campo], esperado, campo);
  assert.deepEqual(new Set(item.estanques), new Set(inserciones));
  assert.equal(item.estanques.length, inserciones.length);
  assert.equal(item.ocurrencias, 7);
  assert.equal(item.valor, "3.4");
  assert.equal(item.estado, "abierto");
  assert.equal(item.duracionMs, 361 * 60_000);
  const href = new URL(item.href, "http://localhost");
  assert.equal(href.pathname, "/eventos");
  assert.equal(href.hash, "#evento-detalle");
  assert.deepEqual(Object.fromEntries(href.searchParams), {
    vista: "tarjetas", pisciculturaId: inactivo.id, dia: anterior, detalle: abierto.id,
  });
  assert.deepEqual(ids(await consultar({ q, estado: "finalizado", tipo: "ALARMA" })), empateDesc);
  assert.deepEqual(ids(await consultar({ q, pisciculturaId: activo.id, tipo: "FALLA" })), [enInicio.id]);
  assert.deepEqual(ids(await consultar({ q, pisciculturaId: activo.id, estado: "abierto" })), []);
  const porEstanque = await consultar({ q: `${marca} estanque`, pageSize: "1" });
  assert.deepEqual(ids(porEstanque), [abierto.id]);
  assert.equal(porEstanque.paginacion.total, 1);
  for (const page of [1, 2, 3, 4]) {
    const resultado = await consultar({ q, page: String(page), pageSize: "2" });
    assert.deepEqual(ids(resultado), orden.slice((page - 1) * 2, page * 2));
    assert.deepEqual(resultado.paginacion, { page, pageSize: 2, total: 5, totalPages: 3, truncated: false });
  }
  assert.deepEqual(await tx.eventoOperacional.findUniqueOrThrow({ where: { id: abierto.id } }), abierto);
}

async function verificarCamaras(tx, consultar, { activo, inactivo, marca }) {
  const encendida = await tx.camara.create({
    data: { pisciculturaId: activo.id, nombre: `${marca} muelle` },
  });
  const retirada = await tx.camara.create({
    data: { pisciculturaId: inactivo.id, nombre: `${marca} entrada`, activa: false },
  });
  const crear = (camaraId, tipo, primero, ultimo, observacion) => tx.incidenciaCamara.create({
    data: { camaraId, tipo, inicio: instante(primero), fin: ultimo === null ? null : instante(ultimo), observacion },
  });
  const abierta = await crear(encendida.id, "FALLA", -1, null, "Sin señal");
  const cerrada = await crear(retirada.id, "INTERMITENTE", 0, 30, `${marca} observación`);
  await crear(retirada.id, "FALLA", -30, 0, `${marca} fuera`);
  await crear(encendida.id, "FALLA", 1440, 1441, `${marca} fuera`);
  const { items, paginacion } = await consultar({ q: marca, tipo: "ALARMA" });
  assert.equal(paginacion.total, 2);
  assert.deepEqual(items.map((fila) => [
    fila.id, fila.estado, fila.duracionMs, fila.camaraActiva, fila.pisciculturaActiva, fila.href,
  ]), [
    [cerrada.id, "finalizado", 30 * 60_000, false, false, "/camaras"],
    [abierta.id, "abierto", 361 * 60_000, true, true, `/camaras#centro-${activo.id}`],
  ]);
  assert.equal(items[0].camara.id, retirada.id);
  assert.equal(items[0].camara.nombre, retirada.nombre);
  assert.deepEqual(items[0].piscicultura, centroDTO(inactivo));
  assert.deepEqual(ids(await consultar({ q: `${marca} MUELLE`, estado: "abierto", tipoCamara: "FALLA" })), [abierta.id]);
  assert.deepEqual(ids(await consultar({
    q: `${marca} OBSERVACIÓN`, estado: "finalizado", tipoCamara: "INTERMITENTE", pisciculturaId: inactivo.id,
  })), [cerrada.id]);
  assert.deepEqual(ids(await consultar({ q: `${marca} observacion` })), []);
  assert.deepEqual(ids(await consultar({ q: marca, pisciculturaId: activo.id, tipoCamara: "INTERMITENTE" })), []);
  assert.deepEqual(await tx.incidenciaCamara.findUniqueOrThrow({ where: { id: cerrada.id } }), cerrada);
  // Dato histórico excepcional: desactivar desde el servicio normalmente cerraría la incidencia.
  const obsHistorica = `${marca} histórica aún abierta`;
  const historica = await crear(retirada.id, "FALLA", 100, null, obsHistorica);
  const resultado = await consultar({ q: obsHistorica, estado: "abierto" });
  assert.deepEqual(ids(resultado), [historica.id]);
  assert.equal(resultado.items[0].camaraActiva, false);
  assert.equal(resultado.items[0].href, "/camaras");
}

async function verificarBitacora(tx, consultar, { activo, inactivo, marca }) {
  const campos = { cabana: `${marca} cabaña`, tarde: `${marca} tarde`, noche: `${marca} noche`, contenido: `${marca} contenido` };
  const crear = (centro, fecha) => tx.bitacoraDiaria.create({
    data: { pisciculturaId: centro.id, fecha: date(fecha), ...campos },
  });
  await crear(activo, anterior);
  const registro = await crear(activo, dia);
  const ultimo = await crear(inactivo, siguiente);
  await crear(activo, "2001-07-17");
  for (const q of Object.values(campos)) {
    const { items, paginacion } = await consultar({ q, estado: "abierto", tipo: "FALLA", tipoCamara: "INTERMITENTE" });
    assert.equal(paginacion.total, 1);
    assert.deepEqual(items, [{
      id: registro.id, fecha: dia, pisciculturaId: activo.id, ...campos,
      piscicultura: centroDTO(activo), href: `/bitacora?fecha=${dia}`,
    }]);
  }
  assert.deepEqual(ids(await consultar({ q: marca, hasta: siguiente })), [ultimo.id, registro.id]);
  assert.deepEqual(ids(await consultar({ q: marca, hasta: siguiente, pisciculturaId: inactivo.id })), [ultimo.id]);
  assert.deepEqual(ids(await consultar({ q: marca, desde: "2001-07-18", hasta: "2001-07-18" })), []);
  assert.deepEqual(await tx.bitacoraDiaria.findUniqueOrThrow({ where: { id: registro.id } }), registro);
}

async function verificarReportes(tx, consultar, { activo, inactivo, marca }) {
  const fechas = [anterior, dia, siguiente, "2001-07-17", "2001-07-18"];
  assert.equal(await tx.reporteUnificado.count({ where: { fechaEmision: { in: fechas.map(date) } } }), 0,
    "Fechas QA ocupadas: no reemplazar ni tocar reportes preexistentes");
  const crear = (fecha, responsables = []) => tx.reporteUnificado.create({
    data: {
      fechaEmision: date(fecha), horaInicio: new Date("1970-01-01T07:30:00Z"),
      horaFin: new Date("1970-01-01T08:15:25Z"), responsables,
    },
  });
  const detalle = (reporte, centro, campos) => tx.reporteUnificadoPiscicultura.create({
    data: { reporteId: reporte.id, pisciculturaId: centro.id, ...campos },
  });
  const simbolos = ["%", "_", "\\"];
  const insignias = (donde, literales) => simbolos.map((simbolo, i) =>
    `${marca}-${donde}${i}a${literales ? simbolo : ["xyz", "X", ""][i]}b`);
  const textoLiteral = insignias("detalle", true);
  const responsablesLiteral = insignias("responsable", true);
  const nombreResponsable = `${marca} Responsable Álvarez`;
  const responsables = [responsablesLiteral[0], responsablesLiteral[1], `${responsablesLiteral[2]} ${nombreResponsable}`];
  const campos = {
    cabana: `${marca} Cabaña`,
    tarde: `${marca} Tarde`,
    noche: `${marca} Noche`,
    novedades: `${marca} Histórico ${textoLiteral.join(" ")}`,
  };
  const registro = await crear(dia, responsables);
  const dActivo = await detalle(registro, activo, campos);
  const otroTexto = `${marca} solo en otro centro`;
  const dInactivo = await detalle(registro, inactivo, { novedades: otroTexto });
  const distractor = await crear(siguiente, insignias("responsable", false));
  await detalle(distractor, activo, { novedades: insignias("detalle", false).join(" ") });
  const soloOtro = await crear("2001-07-17", [nombreResponsable]);
  await detalle(soloOtro, inactivo, { novedades: otroTexto });
  for (const fuera of [anterior, "2001-07-18"]) {
    await detalle(await crear(fuera, responsables), activo, campos);
  }
  const hasta = "2001-07-17";
  const todos = await consultar({ hasta, q: marca, estado: "abierto", tipo: "FALLA", tipoCamara: "FALLA" });
  assert.deepEqual(ids(todos), [soloOtro.id, distractor.id, registro.id]);
  assert.equal(todos.paginacion.total, 3);
  const item = todos.items[2];
  assert.deepEqual(item, {
    id: registro.id, fechaEmision: dia, horaInicio: "07:30", horaFin: "08:15:25", responsables,
    centros: [
      { ...centroDTO(inactivo), detalleId: dInactivo.id, cabana: null, tarde: null, noche: null, novedades: otroTexto },
      { ...centroDTO(activo), detalleId: dActivo.id, ...campos },
    ],
    href: `/reportes?fecha=${dia}`,
  });
  for (const q of [campos.cabana, campos.tarde, campos.noche, `${marca} HISTÓRICO`, ...textoLiteral, ...responsablesLiteral]) {
    assert.deepEqual(ids(await consultar({ hasta, q })), [registro.id], q);
  }
  const filtroActivo = { hasta, pisciculturaId: activo.id };
  assert.deepEqual(ids(await consultar({ ...filtroActivo, q: `${marca} histórico` })), [registro.id]);
  assert.deepEqual(ids(await consultar({ hasta, q: otroTexto })), [soloOtro.id, registro.id]);
  assert.deepEqual(ids(await consultar({ ...filtroActivo, q: otroTexto })), []);
  const porResponsable = `${marca} responsable álvarez`;
  assert.deepEqual(ids(await consultar({ hasta, q: porResponsable })), [soloOtro.id, registro.id]);
  const porResponsableYCentro = await consultar({ ...filtroActivo, q: porResponsable });
  assert.deepEqual(ids(porResponsableYCentro), [registro.id]);
  assert.deepEqual(porResponsableYCentro.items[0].centros, [{ ...centroDTO(activo), detalleId: dActivo.id, ...campos }]);
  assert.deepEqual(ids(await consultar({ ...filtroActivo, q: `${marca} responsable alvarez` })), []);
  assert.deepEqual(await tx.reporteUnificado.findUniqueOrThrow({ where: { id: registro.id } }), registro);
  assert.deepEqual(await tx.reporteUnificadoPiscicultura.findUniqueOrThrow({ where: { id: dInactivo.id } }), dInactivo);
}

test("Histórico: cuatro fuentes en PostgreSQL local, rollback y 20 tablas intactas", async (t) => {
  const db = testClient(); // Valida DATABASE_URL antes de crear el cliente o acceder a datos.
  const avisos = [];
  const listener = (warning) => {
    if (warning.name === "DeprecationWarning"
        && warning.message.startsWith("Calling client.query() when the client is already executing a query")) {
      avisos.push(warning.message);
    }
  };
  process.on("warning", listener);
  const errores = [];
  const aislamientos = [];
  let before;
  try {
    before = await snapshot(db);
    assert.equal(Object.keys(before).length, 20);
    assert.ok(Object.values(before).every(Number.isInteger));
    t.diagnostic(`Antes (20 tablas): ${JSON.stringify(before)}`);
    for (const [tab, verificar] of [
      ["eventos", verificarEventos], ["camaras", verificarCamaras],
      ["bitacora", verificarBitacora], ["reportes", verificarReportes],
    ]) {
      await t.test(tab, () => withRollback(db, async (tx) => {
        const marca = `QA ${tab} ${randomUUID()}`;
        const activo = await tx.piscicultura.create({ data: { nombre: `${marca} centro activo`, orden: 20 } });
        const inactivo = await tx.piscicultura.create({
          data: { nombre: `${marca} centro inactivo`, orden: 10, activa: false },
        });
        const scoped = dbConFixtures(tx, aislamientos);
        async function consultar(filtros) {
          const previas = aislamientos.length;
          const raw = { tab, periodo: "personalizado", desde: dia, hasta: dia, ...filtros };
          const result = await getHistorico(scoped, raw, ahora);
          assert.deepEqual(aislamientos.slice(previas), ["RepeatableRead"]);
          assert.equal(result.ok, true, JSON.stringify({ raw, result }));
          assert.equal(result.tab, tab);
          return result;
        }
        await verificar(tx, consultar, { activo, inactivo, marca });
      }));
    }
    t.diagnostic(`Solicitudes RepeatableRead: ${aislamientos.filter((x) => x === "RepeatableRead").length}`
      + `/${aislamientos.length}; savepoint, no prueba de snapshot concurrente`);
  } catch (error) {
    errores.push(error);
  } finally {
    try {
      if (before) {
        const after = await snapshot(db);
        t.diagnostic(`Después (20 tablas): ${JSON.stringify(after)}`);
        assert.equal(Object.keys(after).length, 20);
        assert.deepEqual(after, before, "Los 20 conteos deben quedar intactos");
      }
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
      t.diagnostic(`DeprecationWarning de pg por consultas solapadas: ${avisos.length}`);
      if (avisos.length) errores.push(new Error("No deben solaparse consultas en el cliente pg"));
    }
  }
  if (errores.length === 1) throw errores[0];
  if (errores.length) throw new AggregateError(errores, "Fallaron comprobaciones de Histórico");
});
