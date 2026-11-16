// Rutas del MFA (ver services/mfa.service.js):
//   publicas, con el desafio del login:  POST /api/mfa/verificar | enrolar | activar
//   con sesion ("Mi cuenta"):            GET /api/cuenta, POST /api/cuenta/mfa/enrolar | activar | codigos | desactivar
//   administrador:                       POST /api/usuarios/:id/restablecer-mfa
const mfa = require('../services/mfa.service');
const usuarios = require('../models/usuario.model');
const { json, leerJson } = require('../http/respuesta');

async function leer(req, res) {
  try { return await leerJson(req, 4096); } catch { json(res, 400, { error: 'Solicitud inválida.' }); return null; }
}

const responder = (res, { status, body }) => json(res, status, body);

async function verificar(req, res) {
  const d = await leer(req, res);
  if (d) responder(res, await mfa.verificar(req, d.desafio, d.codigo));
}

async function enrolar(req, res) {
  const d = await leer(req, res);
  if (d) responder(res, await mfa.enrolar(req, d.desafio));
}

async function activar(req, res) {
  const d = await leer(req, res);
  if (d) responder(res, await mfa.activar(req, d.desafio, d.codigo));
}

async function cuenta(req, res, { sesion }) {
  req.resume();
  responder(res, await mfa.estadoCuenta(sesion));
}

async function enrolarCuenta(req, res, { sesion }) {
  const d = await leer(req, res);
  if (d) responder(res, await mfa.enrolarCuenta(req, sesion, d.codigo));
}

async function activarCuenta(req, res, { sesion }) {
  const d = await leer(req, res);
  if (d) responder(res, await mfa.activarCuenta(req, sesion, d.codigo));
}

async function regenerarCodigos(req, res, { sesion }) {
  const d = await leer(req, res);
  if (d) responder(res, await mfa.regenerarCodigos(req, sesion, d.codigo));
}

async function desactivarCuenta(req, res, { sesion }) {
  const d = await leer(req, res);
  if (d) responder(res, await mfa.desactivarCuenta(req, sesion, d.codigo));
}

// POST /api/usuarios/:id/restablecer-mfa (solo Administrador). El propio MFA se
// cambia desde "Mi cuenta", no aqui (cerraria la sesion de quien lo pide).
async function restablecer(req, res, { sesion, params }) {
  req.resume();
  const id = Number(params[0]);
  if (id === sesion.id) return json(res, 400, { error: 'Para cambiar tu propio segundo factor usa "Mi cuenta".' });
  if (!(await usuarios.obtener(id))) return json(res, 404, { error: 'Usuario no encontrado.' });
  await mfa.restablecer(id);
  json(res, 200, await usuarios.obtener(id));
}

module.exports = {
  verificar, enrolar, activar, cuenta, enrolarCuenta, activarCuenta, regenerarCodigos, desactivarCuenta, restablecer,
};
