// Modelo de ejecuciones (cada carga enviada a la automatizacion).
const prisma = require('../db/prisma');
const cometido = require('./cometido.model');
const reporteDiario = require('./reporte-diario.model');
const { diaChile } = require('../services/dia-chile');

// Una carga son hasta 200 filas, cada una con su persona: mas que los 5 s por
// defecto de una transaccion de Prisma.
const TRANSACCION_CARGA = { timeout: 30000 };

// Cola de cargas (2026-12-02). Una carga a la vez: produccion y QA usan el mismo
// navegador (el Chromium del monitor). Toda carga entra `en_cola` con sus filas en
// `carga`; services/cola.service.js toma la mas antigua cuando no hay otra en curso.
// El lock 4201 serializa encolar, tomar y cancelar.
const LOCK = 4201;
const MAX_EN_COLA = 10;

// Una ejecucion en_proceso cuenta como "en curso" mientras no pase de
// `colgada.base` + `colgada.porFila` por cada fila desde que empezo; despues se
// considera colgada (n8n nunca informo) y la cola sigue.
const enCursoSql = (colgada) => prisma.$queryRaw`
  SELECT id FROM ejecuciones WHERE estado = 'en_proceso'
    AND COALESCE(iniciada, creada) > now() - ${colgada.base}::interval - COALESCE(total_filas, 1) * ${colgada.porFila}::interval
  ORDER BY id`;

// Crea la ejecucion en_cola y sus cometidos (en_proceso). Los cometidos quedan
// creados antes de avisar a n8n, asi el resultado siempre los encuentra.
// Devuelve { id } o { llena: true } si ya hay MAX_EN_COLA esperando.
async function encolar(archivo, { usuarioId, filas, ambiente = 'produccion' }) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK})`;
    if ((await tx.ejecucion.count({ where: { estado: 'en_cola' } })) >= MAX_EN_COLA) return { llena: true };
    const { id } = await tx.ejecucion.create({
      data: { archivo, usuario_id: usuarioId, total_filas: filas.length, ambiente, estado: 'en_cola', carga: filas },
      select: { id: true },
    });
    await cometido.crearDeCarga(tx, id, filas);
    return { id };
  }, TRANSACCION_CARGA);
}

// Si no hay otra en curso, pasa la carga mas antigua de la cola a en_proceso y la
// devuelve ({ id, ambiente, carga }) para enviarla a n8n; si no, null.
async function tomarSiguiente(colgada) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK})`;
    const [enCurso] = await tx.$queryRaw`
      SELECT id FROM ejecuciones WHERE estado = 'en_proceso'
        AND COALESCE(iniciada, creada) > now() - ${colgada.base}::interval - COALESCE(total_filas, 1) * ${colgada.porFila}::interval
      LIMIT 1`;
    if (enCurso) return null;
    const sig = await tx.ejecucion.findFirst({
      where: { estado: 'en_cola' }, orderBy: { id: 'asc' }, select: { id: true, ambiente: true, carga: true },
    });
    if (!sig) return null;
    await tx.ejecucion.update({ where: { id: sig.id }, data: { estado: 'en_proceso', iniciada: new Date() } });
    // Las filas ya no hacen falta en la ejecucion (estan en sus cometidos y van a n8n).
    await tx.$executeRaw`UPDATE ejecuciones SET carga = NULL WHERE id = ${sig.id}`;
    return sig;
  });
}

// Quita de la cola una carga que aun no empezo: borra sus cometidos (nunca se
// procesaron) y la deja `cancelada`. Solo quien la subio o un Administrador.
// Devuelve 'ok' | 'no_existe' | 'ya_empezo' | 'prohibido'.
async function cancelar(id, sesion) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK})`;
    const ej = await tx.ejecucion.findUnique({ where: { id }, select: { estado: true, usuario_id: true } });
    if (!ej) return 'no_existe';
    if (ej.usuario_id !== sesion.id && sesion.rol !== 'Administrador') return 'prohibido';
    if (ej.estado !== 'en_cola') return 'ya_empezo';
    await tx.estadoProceso.deleteMany({ where: { cometido: { ejecucion_id: id } } });
    await tx.cometido.deleteMany({ where: { ejecucion_id: id } }); // cometido_dias: ON DELETE CASCADE
    await tx.ejecucion.update({ where: { id }, data: { estado: 'cancelada', terminada: new Date(), error: 'Quitada de la cola.' } });
    await tx.$executeRaw`UPDATE ejecuciones SET carga = NULL WHERE id = ${id}`;
    return 'ok';
  }, TRANSACCION_CARGA);
}

// La carga no llego a n8n: la ejecucion queda en error y sus cometidos en excepcion,
// cada uno con su operacion AUTOMATIZACION/ERROR en el reporte del dia de su ambiente.
async function marcarError(id, mensaje, ahora = new Date()) {
  await prisma.$transaction(async (tx) => {
    const ej = await tx.ejecucion.update({
      where: { id }, data: { estado: 'error', terminada: ahora, error: mensaje }, select: { ambiente: true },
    });
    const reporteId = await reporteDiario.abiertoDelDia(tx, diaChile(ahora), ej.ambiente);
    await cometido.excepcionEnCarga(tx, id, mensaje, reporteId);
    if (reporteId) await reporteDiario.recalcular(tx, reporteId);
  }, TRANSACCION_CARGA);
}

// Lugar en la cola (1 = la proxima en salir).
async function posicion(id) {
  return 1 + (await prisma.ejecucion.count({ where: { estado: 'en_cola', id: { lt: id } } }));
}

const SELECT_COLA = {
  id: true, archivo: true, estado: true, ambiente: true, total_filas: true, creada: true, iniciada: true,
  terminada: true, error: true, usuario_id: true, usuario: { select: { email: true } },
};

// Cola para la pagina de subida: { activas: [en curso + en cola, en orden], recientes }.
// `recientes` = las ultimas 5 terminadas del ambiente en 24 h (para ver el resultado
// de una carga si se salio de la pagina). Las colgadas no aparecen como en curso.
async function cola(colgada, ambiente = 'produccion') {
  const enCurso = (await enCursoSql(colgada)).map((e) => e.id);
  const activas = await prisma.ejecucion.findMany({
    where: { OR: [{ estado: 'en_cola' }, { id: { in: enCurso } }] }, orderBy: { id: 'asc' }, select: SELECT_COLA,
  });
  const recientes = await prisma.ejecucion.findMany({
    where: {
      ambiente, estado: { in: ['terminada', 'con_errores', 'error', 'cancelada'] },
      terminada: { gte: new Date(Date.now() - 24 * 3600 * 1000) },
    },
    orderBy: { terminada: 'desc' }, take: 5, select: SELECT_COLA,
  });
  // En curso primero; luego la cola por orden de llegada.
  activas.sort((a, b) => (a.estado === b.estado ? a.id - b.id : a.estado === 'en_proceso' ? -1 : 1));
  return { activas, recientes };
}

async function obtener(id) {
  return (await prisma.ejecucion.findUnique({ where: { id } })) || undefined;
}

// Guarda el resultado del RPA en una transaccion: completa los cometidos de la
// carga y el estado final de la ejecucion. Devuelve false si la ejecucion no existe.
// `estado` viene calculado con las filas que informo n8n; si alguna fila de la
// carga quedo sin resultado (o con el de otro RUT), la ejecucion pasa a con_errores.
// Las operaciones por sistema quedan en log_operaciones, enlazadas al reporte del
// dia (`fechaReporte`), cuyos totales se recalculan.
// La duracion la mide el backend (de la salida de la cola a la llegada del
// resultado), no n8n: el `duracionMs` que mandaba el workflow llegaba en 0-2 ms
// (2026-11-18) y el dashboard mostraba "0.0 min". Cada cometido recibe la
// duracion dividida por los cometidos de la carga.
async function guardarResultado(id, { filas, estado, error, errorGeneral, fechaReporte }, ahora = new Date()) {
  return prisma.$transaction(async (tx) => {
    const ej = await tx.ejecucion.findUnique({ where: { id }, select: { id: true, creada: true, iniciada: true, ambiente: true } });
    if (!ej) return false;

    // Desde que salio de la cola (la espera no es tiempo de la automatizacion).
    const inicio = ej.iniciada || ej.creada;
    const duracionMs = inicio ? Math.max(0, ahora.getTime() - inicio.getTime()) : null;
    const enLaCarga = await tx.cometido.count({ where: { ejecucion_id: id } });
    const minPorFila = duracionMs != null && enLaCarga ? duracionMs / 60000 / enLaCarga : null;

    // El reporte del dia es el del ambiente de la carga: QA no se mezcla con produccion.
    const reporteId = await reporteDiario.abiertoDelDia(tx, fechaReporte, ej.ambiente);
    const sinResultado = await cometido.aplicarResultado(tx, id, filas, minPorFila, errorGeneral, reporteId, ej.ambiente);
    if (reporteId) await reporteDiario.recalcular(tx, reporteId);
    if (sinResultado > 0 && estado === 'terminada') {
      estado = 'con_errores';
      error = `${sinResultado} fila(s) de la carga sin resultado de la automatización o con un RUT distinto.`;
    }

    await tx.ejecucion.update({
      where: { id },
      data: { estado, terminada: ahora, duracion_ms: duracionMs, error },
    });
    return true;
  }, TRANSACCION_CARGA);
}

module.exports = { encolar, tomarSiguiente, cancelar, cola, posicion, marcarError, obtener, guardarResultado, MAX_EN_COLA };
