// POST /api/login {usuario, clave} -> { usuario, nombre, rol, token, expira }
const auth = require('../services/auth.service');
const { json, leerJson } = require('../http/respuesta');

async function login(req, res) {
  let data;
  try { data = await leerJson(req, 4096); } catch { return json(res, 400, { error: 'Solicitud inválida.' }); }
  const { status, body } = await auth.iniciarSesion(req, data.usuario, data.clave);
  json(res, status, body);
}

module.exports = { login };
