// Modelo de cometidos (los de ejemplo y los que procesa la automatizacion).
const prisma = require('../db/prisma');

const PARA_CHATBOT = { numero_cometido: true, estado: true, fecha: true, solicitante: true };

// Ultimo registro con ese numero, priorizando los reales (origen 'n8n') sobre los de ejemplo.
async function porNumero(numero) {
  const masReciente = (where) => prisma.cometido.findFirst({ where, select: PARA_CHATBOT, orderBy: { fecha: 'desc' } });
  return (await masReciente({ numero_cometido: numero, origen: 'n8n' }))
    || (await masReciente({ numero_cometido: numero })) || undefined;
}

// Filas de los ultimos `dias` (hasta 2000), para el dashboard.
async function ultimosDias(dias) {
  return prisma.cometido.findMany({
    where: { fecha: { gte: new Date(Date.now() - dias * 86400000) } },
    select: {
      id: true, origen: true, fecha: true, solicitante: true, unidad: true, numero_cometido: true, estado: true,
      monto: true, min_rrhh: true, min_ssd: true, min_firma: true, min_total: true, excepcion: true,
    },
    orderBy: { fecha: 'desc' },
    take: 2000,
  });
}

async function deEjecucion(ejecucionId) {
  return prisma.cometido.findMany({
    where: { ejecucion_id: ejecucionId },
    select: {
      rut: true, solicitante: true, numero_proceso: true, numero_cometido: true, numero_expediente: true,
      estado: true, excepcion: true,
    },
    orderBy: { id: 'asc' },
  });
}

// Cometidos reales de una persona (RUT normalizado "12345678-K"), el mas nuevo
// primero. Los de ejemplo no tienen RUT, asi que solo salen los de la automatizacion.
async function porRut(rut) {
  return prisma.cometido.findMany({
    where: { rut, origen: 'n8n' },
    select: {
      numero_cometido: true, numero_expediente: true, numero_proceso: true, solicitante: true,
      estado: true, fecha: true, monto: true, excepcion: true,
    },
    orderBy: { fecha: 'desc' },
    take: 200,
  });
}

// El resultado viene del script del RPA: un valor no vacio se guarda como texto.
const texto = (v) => (v ? String(v) : null);

// Guarda una fila del resultado del RPA. Recibe el cliente de la transaccion (`tx`).
async function insertarDeEjecucion(tx, ejecucionId, f, minPorFila) {
  await tx.cometido.create({
    data: {
      ejecucion_id: ejecucionId, origen: 'n8n', fecha: new Date(), rut: texto(f.rut), solicitante: texto(f.nombre),
      unidad: 'Vialidad Valparaíso', numero_proceso: texto(f.numeroProceso), numero_cometido: texto(f.numeroCometido),
      numero_expediente: texto(f.numeroExpediente), estado: f.ok ? 'en_firma' : 'excepcion', min_total: minPorFila,
      excepcion: f.ok ? null : (f.error || 'Error no especificado').slice(0, 300),
    },
  });
}

module.exports = { porNumero, ultimosDias, deEjecucion, porRut, insertarDeEjecucion };
