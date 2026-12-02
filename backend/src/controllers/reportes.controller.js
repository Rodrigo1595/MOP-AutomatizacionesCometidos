// GET /api/reportes?periodo=diario|semanal -- totales por dia o semana.
// GET /api/reportes/:periodo/:aaaa-mm-dd    -- cometidos de ese periodo con su historial.
const reportes = require('../services/reportes.service');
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

module.exports = { listar, detalle };
