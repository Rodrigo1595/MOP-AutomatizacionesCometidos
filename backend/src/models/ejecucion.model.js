// Modelo de ejecuciones (cada carga enviada a la automatizacion).
const prisma = require('../db/prisma');
const cometido = require('./cometido.model');

// Crea la ejecucion solo si no hay otra en curso (de menos de `colgada`).
// Lock + chequeo en la misma transaccion: dos cargas simultaneas no pasan las dos.
// Devuelve { id } o { enCursoId }.
async function crearSiLibre(archivo, colgada) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(4201)`;
    const [enCurso] = await tx.$queryRaw`
      SELECT id FROM ejecuciones WHERE estado = 'en_proceso' AND creada > now() - ${colgada}::interval LIMIT 1`;
    if (enCurso) return { enCursoId: enCurso.id };
    const { id } = await tx.ejecucion.create({ data: { archivo }, select: { id: true } });
    return { id };
  });
}

async function marcarError(id, mensaje) {
  await prisma.ejecucion.update({ where: { id }, data: { estado: 'error', terminada: new Date(), error: mensaje } });
}

async function obtener(id) {
  return (await prisma.ejecucion.findUnique({ where: { id } })) || undefined;
}

// Guarda el resultado del RPA en una transaccion: las filas en `cometidos` y el
// estado final de la ejecucion. Devuelve false si la ejecucion no existe.
async function guardarResultado(id, { filas, minPorFila, estado, duracionMs, error }) {
  return prisma.$transaction(async (tx) => {
    const ej = await tx.ejecucion.findUnique({ where: { id }, select: { id: true } });
    if (!ej) return false;

    for (const f of filas) await cometido.insertarDeEjecucion(tx, id, f, minPorFila);

    await tx.ejecucion.update({
      where: { id },
      data: { estado, terminada: new Date(), duracion_ms: duracionMs, error },
    });
    return true;
  });
}

module.exports = { crearSiLibre, marcarError, obtener, guardarResultado };
