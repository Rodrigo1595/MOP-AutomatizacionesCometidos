// Rutas publicas (sin sesion) de los enlaces enviados por correo:
//   POST /api/recuperar        {email}                 -> { ok }   (siempre igual, exista o no)
//   POST /api/enlace/consultar {token}                 -> { tipo, nombre, email, mfa?, solo_recuperacion? }
//   POST /api/enlace/verificar {token, codigo}         -> { permiso, factor }   (recuperacion con MFA)
//   POST /api/enlace/usar      {token, clave, permiso?} -> { email, configurar_mfa? }
// El token va en el body, nunca en la URL (no queda en logs de Cloudflare ni de nginx).
const enlaces = require('../services/enlaces.service');
const { json, leerJson } = require('../http/respuesta');

async function leer(req, res) {
  try { return await leerJson(req, 4096); } catch { json(res, 400, { error: 'Solicitud inválida.' }); return null; }
}

async function recuperar(req, res) {
  const data = await leer(req, res);
  if (!data) return;
  // El envio del correo sigue en segundo plano (`envio`): no se espera.
  const { status, body } = await enlaces.solicitarRecuperacion(req, data.email);
  json(res, status, body);
}

async function consultar(req, res) {
  const data = await leer(req, res);
  if (!data) return;
  const { status, body } = await enlaces.consultar(req, data.token);
  json(res, status, body);
}

async function verificar(req, res) {
  const data = await leer(req, res);
  if (!data) return;
  const { status, body } = await enlaces.verificarFactor(req, data.token, data.codigo);
  json(res, status, body);
}

async function usar(req, res) {
  const data = await leer(req, res);
  if (!data) return;
  const { status, body } = await enlaces.usar(req, data.token, data.clave, data.permiso);
  json(res, status, body);
}

module.exports = { recuperar, consultar, verificar, usar };
