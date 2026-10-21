// Puerto interno (3002): lo usan n8n (resultado de ejecuciones) y el chatbot
// (estado de un cometido) por la red de Docker, sin token. No esta en `ports:` del
// compose, asi que no es alcanzable desde internet ni desde el Tunnel.
const { json, despachar } = require('../http/respuesta');
const cometidosCtrl = require('../controllers/cometidos.controller');
const ejecucionesCtrl = require('../controllers/ejecuciones.controller');

const RUTAS = [
  { metodo: 'POST', ruta: /^\/internal\/ejecuciones\/(\d+)\/resultado$/, handler: ejecucionesCtrl.guardarResultado },
  { metodo: 'GET', ruta: /^\/api\/cometidos\/([^/]+)$/, handler: cometidosCtrl.estado },
];

async function manejar(req, res) {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (await despachar(RUTAS, req, res, { url })) return;
    json(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error('Error en callback interno:', err);
    if (!res.headersSent) json(res, 500, { error: 'Error interno del servidor.' });
  }
}

module.exports = { manejar };
