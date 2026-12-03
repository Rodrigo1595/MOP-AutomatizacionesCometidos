// GET /api/reportes?periodo=diario|semanal -- totales por dia o semana.
// GET /api/reportes/:periodo/:aaaa-mm-dd    -- cometidos de ese periodo con su historial.
// POST /api/reportes/enviar                 -- correo del reporte ahora (ultimos 7 dias habiles).
const reportes = require('../services/reportes.service');
const reporteSemanal = require('../services/reporte-semanal.service');
const { json } = require('../http/respuesta');

const PERIODO_INVALIDO = 'Período inválido: usa diario o semanal.';

async function listar(req, res, { url, ambiente }) {
  const periodo = url.searchParams.get('periodo') || 'diario';
  if (!reportes.PERIODOS[periodo]) return json(res, 400, { error: PERIODO_INVALIDO });
  json(res, 200, await reportes.listar(periodo, new Date(), ambiente));
}

async function detalle(req, res, { params: [periodo, clave], ambiente }) {
  if (!reportes.PERIODOS[periodo]) return json(res, 400, { error: PERIODO_INVALIDO });
  if (!reportes.esDiaValido(clave)) return json(res, 400, { error: 'Fecha inválida: usa aaaa-mm-dd.' });
  json(res, 200, await reportes.detalle(periodo, clave, ambiente));
}

async function enviar(req, res, { sesion, ambiente }) {
  req.resume();
  const r = await reporteSemanal.enviarAhora(ambiente);
  if (r.estado === 'espera') return json(res, 429, { error: `Espera ${r.segundos} s antes de volver a enviar el reporte.` });
  if (r.estado === 'sin_destinatarios') {
    return json(res, 409, { error: 'No hay destinatarios: en Parámetros › Reporte semanal › Destinatarios agrega un subnivel por persona, con su correo como valor.' });
  }
  if (r.estado === 'fallido') {
    console.error(`Reporte manual (${ambiente}) por ${sesion.email}: falló el envío (${r.error}).`);
    return json(res, 502, { error: 'No se pudo enviar el correo. Inténtalo de nuevo en un minuto.' });
  }
  console.log(`Reporte manual (${ambiente}) ${r.desde} al ${r.hasta} enviado por ${sesion.email} a ${r.para} destinatario(s).`);
  json(res, 200, r);
}

module.exports = { listar, detalle, enviar };
