// Modelo de ejecuciones (cada carga enviada a la automatizacion).
const prisma = require('../db/prisma');
const cometido = require('./cometido.model');
const reporteDiario = require('./reporte-diario.model');

// Una carga son hasta 200 filas, cada una con su persona: mas que los 5 s por
// defecto de una transaccion de Prisma.
const TRANSACCION_CARGA = { timeout: 30000 };

// Crea la ejecucion y sus cometidos (en_proceso) solo si no hay otra en curso
// (de menos de `colgada.base` + `colgada.porFila` por cada fila de esa carga).
// Lock + chequeo en la misma transaccion: dos cargas
// simultaneas no pasan las dos. Los cometidos quedan creados antes de avisar a
// n8n, asi el resultado siempre los encuentra. Devuelve { id } o { enCursoId }.
// La carga en curso se busca en los DOS ambientes: produccion y QA usan el mismo
// navegador (el Chromium del monitor), asi que tampoco pueden correr a la vez.
async function crearSiLibre(archivo, colgada, { usuarioId, filas, ambiente = 'produccion' }) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(4201)`;
    const [enCurso] = await tx.$queryRaw`
      SELECT id FROM ejecuciones WHERE estado = 'en_proceso'
        AND creada > now() - ${colgada.base}::interval - COALESCE(total_filas, 1) * ${colgada.porFila}::interval
      LIMIT 1`;
    if (enCurso) return { enCursoId: enCurso.id };
    const { id } = await tx.ejecucion.create({
      data: { archivo, usuario_id: usuarioId, total_filas: filas.length, ambiente },
      select: { id: true },
    });
    await cometido.crearDeCarga(tx, id, filas, ambiente);
    return { id };
  }, TRANSACCION_CARGA);
}

// La carga no llego a n8n: la ejecucion queda en error y sus cometidos en excepcion.
async function marcarError(id, mensaje) {
  await prisma.$transaction(async (tx) => {
    await tx.ejecucion.update({ where: { id }, data: { estado: 'error', terminada: new Date(), error: mensaje } });
    await cometido.excepcionEnCarga(tx, id, mensaje);
  }, TRANSACCION_CARGA);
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
// La duracion la mide el backend (de la subida de la carga a la llegada del
// resultado), no n8n: el `duracionMs` que mandaba el workflow llegaba en 0-2 ms
// (2026-11-18) y el dashboard mostraba "0.0 min". Cada cometido recibe la
// duracion dividida por los cometidos de la carga.
async function guardarResultado(id, { filas, estado, error, errorGeneral, fechaReporte }, ahora = new Date()) {
  return prisma.$transaction(async (tx) => {
    const ej = await tx.ejecucion.findUnique({ where: { id }, select: { id: true, creada: true, ambiente: true } });
    if (!ej) return false;

    const duracionMs = ej.creada ? Math.max(0, ahora.getTime() - ej.creada.getTime()) : null;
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

module.exports = { crearSiLibre, marcarError, obtener, guardarResultado };
