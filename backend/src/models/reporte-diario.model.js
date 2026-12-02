// Modelo de reportes_diarios: uno por dia de Chile y ambiente. Agrupa las operaciones del
// RPA de ese dia (log_operaciones.reporte_id). Queda PENDIENTE hasta el correo
// semanal (services/reporte-semanal.service.js), que marca los 7 dias de la
// semana ENVIADO o FALLIDO. abiertoDelDia/recalcular reciben la transaccion (`tx`).

const prisma = require('../db/prisma');

// "aaaa-mm-dd" -> Date para la columna DATE.
const aFecha = (dia) => new Date(`${dia}T00:00:00Z`);

// Id del reporte del dia, creandolo si no existe. Si ese reporte ya se envio, las
// operaciones nuevas no se le agregan (quedan con reporte_id NULL = no informadas).
async function abiertoDelDia(tx, dia, ambiente = 'produccion') {
  if (!dia) return null;
  const r = await tx.reporteDiario.upsert({
    where: { fecha_ambiente: { fecha: aFecha(dia), ambiente } },
    create: { fecha: aFecha(dia), ambiente, estado: 'PENDIENTE', total_exitosas: 0, total_errores: 0 },
    update: {},
    select: { id: true, estado: true },
  });
  return r.estado === 'PENDIENTE' ? r.id : null;
}

// Totales desde las operaciones enlazadas (no se suman a mano: no se desfasan).
async function recalcular(tx, id) {
  const exitosas = await tx.logOperacion.count({ where: { reporte_id: id, resultado: 'EXITOSO' } });
  const errores = await tx.logOperacion.count({ where: { reporte_id: id, resultado: 'ERROR' } });
  await tx.reporteDiario.update({ where: { id }, data: { total_exitosas: exitosas, total_errores: errores } });
}

// --- Envio semanal (fuera de una transaccion: usa el cliente directo) ----------

// Reportes de los dias [desde, hasta] ("aaaa-mm-dd", ambos incluidos) de un ambiente.
async function deSemana(desde, hasta, ambiente = 'produccion') {
  const filas = await prisma.reporteDiario.findMany({
    where: { fecha: { gte: aFecha(desde), lte: aFecha(hasta) }, ambiente },
    select: { id: true, fecha: true, estado: true, total_exitosas: true, total_errores: true },
    orderBy: { fecha: 'asc' },
  });
  return filas.map((r) => ({ ...r, fecha: r.fecha.toISOString().slice(0, 10) }));
}

// Marca el resultado del envio en esos reportes. data = { estado, enviado_en?, id_mensaje_proveedor?, error_envio? }
async function marcar(ids, data) {
  await prisma.reporteDiario.updateMany({ where: { id: { in: ids } }, data });
}

module.exports = { abiertoDelDia, recalcular, deSemana, marcar };
