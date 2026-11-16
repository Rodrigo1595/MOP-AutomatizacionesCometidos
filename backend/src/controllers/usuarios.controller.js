// Mantenedor de usuarios y roles (solo Administrador; el rol se exige en las rutas).
// Crear un usuario (o cambiarle el correo) le envia un enlace al correo para
// definir su clave / confirmar el correo: el admin nunca conoce la clave.
const { json, leerJson } = require('../http/respuesta');
const usuarios = require('../models/usuario.model');
const roles = require('../models/rol.model');
const enlaces = require('../services/enlaces.service');
const { validarUsuario, mensajeDuplicado } = require('../services/usuarios.service');

// 409 si el error es un correo/RUT duplicado; cualquier otro error sigue hacia el 500.
function responderDuplicado(res, err) {
  const mensaje = mensajeDuplicado(err);
  if (!mensaje) throw err;
  json(res, 409, { error: mensaje });
}

// Envia el enlace y devuelve el usuario actualizado, con `aviso` si el correo no salio
// (la cuenta igual queda creada/guardada; se reintenta con "Enviar enlace").
async function conEnlace(id, sesion) {
  const r = await enlaces.enviarEnlace(await usuarios.paraEnlace(id), sesion.id);
  const usuario = await usuarios.obtener(id);
  return r.status === 200 ? usuario : { ...usuario, aviso: r.body.error };
}

async function listar(req, res) {
  json(res, 200, await usuarios.listar());
}

async function listarRoles(req, res) {
  json(res, 200, await roles.listar());
}

async function crear(req, res, { sesion }) {
  let data;
  try { data = await leerJson(req, 16 * 1024); } catch { return json(res, 400, { error: 'Solicitud inválida.' }); }
  const { campos, error } = await validarUsuario(data, true);
  if (error) return json(res, 400, { error });
  // Antes de crear: con el tope alcanzado no se crean cuentas que no podrian activarse.
  if (await enlaces.limiteAlcanzado()) {
    return json(res, 429, { error: 'Se alcanzó el máximo de correos por hora. Intenta más tarde.' });
  }
  let id;
  try {
    id = await usuarios.crear(campos);
  } catch (err) {
    return responderDuplicado(res, err);
  }
  json(res, 201, await conEnlace(id, sesion));
}

// PUT /api/usuarios/:id -- body parcial: { nombre, email, rut, rol, unidad, activo, desbloquear }.
async function actualizar(req, res, { sesion, params }) {
  const id = Number(params[0]);
  let data;
  try { data = await leerJson(req, 16 * 1024); } catch { return json(res, 400, { error: 'Solicitud inválida.' }); }
  const actual = await usuarios.obtener(id);
  if (!actual) return json(res, 404, { error: 'Usuario no encontrado.' });

  // Evita que el administrador se deje a si mismo sin acceso (un correo nuevo
  // queda sin verificar y cierra su sesion hasta confirmarlo).
  if (id === sesion.id && (data.activo === false || (data.rol !== undefined && data.rol !== 'Administrador'))) {
    return json(res, 400, { error: 'No puedes desactivarte ni quitarte el rol de Administrador.' });
  }
  if (id === sesion.id && data.email !== undefined && String(data.email).trim().toLowerCase() !== actual.email) {
    return json(res, 400, { error: 'No puedes cambiar tu propio correo: pídeselo a otro administrador.' });
  }

  const { campos, error } = await validarUsuario(data, false, actual);
  if (error) return json(res, 400, { error });
  if (data.desbloquear) { campos.intentos_fallidos = 0; campos.bloqueado_hasta = null; }
  if (Object.keys(campos).length === 0) return json(res, 400, { error: 'No hay cambios.' });
  try {
    await usuarios.actualizar(id, campos);
  } catch (err) {
    return responderDuplicado(res, err);
  }
  const cambioCorreo = campos.email !== undefined && campos.email !== actual.email;
  json(res, 200, cambioCorreo ? await conEnlace(id, sesion) : await usuarios.obtener(id));
}

// POST /api/usuarios/:id/enlace -- reenvia la invitacion, o un enlace para
// definir una clave nueva si la cuenta ya esta verificada.
async function enviarEnlace(req, res, { sesion, params }) {
  req.resume();
  const usuario = await usuarios.paraEnlace(Number(params[0]));
  if (!usuario) return json(res, 404, { error: 'Usuario no encontrado.' });
  const { status, body } = await enlaces.enviarEnlace(usuario, sesion.id);
  json(res, status, body);
}

module.exports = { listar, listarRoles, crear, actualizar, enviarEnlace };
