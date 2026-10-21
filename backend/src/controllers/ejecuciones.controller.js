// Ejecuciones de la automatizacion: consulta (frontend) y resultado (n8n).
const { json, leerJson } = require('../http/respuesta');
const ejecuciones = require('../models/ejecucion.model');
const cometidos = require('../models/cometido.model');
const { procesarResultado } = require('../services/ejecuciones.service');

// GET /api/ejecuciones/:id -- estado y filas procesadas.
async function obtener(req, res, { params }) {
  const id = Number(params[0]);
  const ej = await ejecuciones.obtener(id);
  if (!ej) return json(res, 404, { error: 'Ejecución no encontrada' });
  json(res, 200, { ...ej, filas: await cometidos.deEjecucion(id) });
}

// POST /internal/ejecuciones/:id/resultado  (solo red interna, puerto 3002)
// Cuerpo: { ok, duracionMs, error?, resultado: <stdout JSON de cometido-completo.js> }
async function guardarResultado(req, res, { params }) {
  const resultado = procesarResultado(await leerJson(req));
  const existe = await ejecuciones.guardarResultado(Number(params[0]), resultado);
  if (!existe) return json(res, 404, { error: 'Ejecución no encontrada' });
  json(res, 200, { ok: true, filas: resultado.filas.length });
}

module.exports = { obtener, guardarResultado };
