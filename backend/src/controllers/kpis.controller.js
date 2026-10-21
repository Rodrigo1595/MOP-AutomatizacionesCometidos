// GET /api/kpis?days= -- filas del periodo para el dashboard.
const cometidos = require('../models/cometido.model');
const { json } = require('../http/respuesta');

async function obtener(req, res, { url }) {
  const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 180, 1), 365);
  // Se entregan las filas del periodo (el frontend calcula los indicadores): son
  // pocas centenas y asi el calculo del dashboard queda en un solo lugar.
  // Doble ventana: periodo actual + anterior (para las variaciones).
  const rows = await cometidos.ultimosDias(days * 2);
  json(res, 200, {
    generado: new Date().toISOString(),
    reales: rows.filter((r) => r.origen === 'n8n').length,
    cometidos: rows,
  });
}

module.exports = { obtener };
