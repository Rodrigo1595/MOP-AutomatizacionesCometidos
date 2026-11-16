// Rutas publicas (sin sesion) de los enlaces enviados por correo:
//   POST /api/enlace/consultar {token}       -> { tipo, nombre, email }
//   POST /api/enlace/usar      {token, clave} -> { email }
// El token va en el body, nunca en la URL (no queda en logs de Cloudflare ni de nginx).
const enlaces = require('../services/enlaces.service');
const { json, leerJson } = require('../http/respuesta');

async function leer(req, res) {
  try { return await leerJson(req, 4096); } catch { json(res, 400, { error: 'Solicitud inválida.' }); return null; }
}

async function consultar(req, res) {
  const data = await leer(req, res);
  if (!data) return;
  const { status, body } = await enlaces.consultar(req, data.token);
  json(res, status, body);
}

async function usar(req, res) {
  const data = await leer(req, res);
  if (!data) return;
  const { status, body } = await enlaces.usar(req, data.token, data.clave);
  json(res, status, body);
}

module.exports = { consultar, usar };
