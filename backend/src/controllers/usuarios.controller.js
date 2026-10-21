// Mantenedor de usuarios y roles (solo Administrador; el rol se exige en las rutas).
const { json, leerJson } = require('../http/respuesta');
const usuarios = require('../models/usuario.model');
const roles = require('../models/rol.model');
const { validarUsuario, mensajeDuplicado } = require('../services/usuarios.service');

// 409 si el error es un correo/RUT duplicado; cualquier otro error sigue hacia el 500.
function responderDuplicado(res, err) {
  const mensaje = mensajeDuplicado(err);
  if (!mensaje) throw err;
  json(res, 409, { error: mensaje });
}

async function listar(req, res) {
  json(res, 200, await usuarios.listar());
}

async function listarRoles(req, res) {
  json(res, 200, await roles.listar());
}

async function crear(req, res) {
  let data;
  try { data = await leerJson(req, 16 * 1024); } catch { return json(res, 400, { error: 'Solicitud inválida.' }); }
  const { campos, error } = await validarUsuario(data, true);
  if (error) return json(res, 400, { error });
  try {
    const id = await usuarios.crear(campos);
    json(res, 201, await usuarios.obtener(id));
  } catch (err) {
    responderDuplicado(res, err);
  }
}

// PUT /api/usuarios/:id -- body parcial: { nombre, email, rut, rol, unidad, activo, clave, desbloquear }.
async function actualizar(req, res, { sesion, params }) {
  const id = Number(params[0]);
  let data;
  try { data = await leerJson(req, 16 * 1024); } catch { return json(res, 400, { error: 'Solicitud inválida.' }); }
  const actual = await usuarios.obtener(id);
  if (!actual) return json(res, 404, { error: 'Usuario no encontrado.' });

  // Evita que el administrador se deje a si mismo sin acceso.
  if (id === sesion.id && (data.activo === false || (data.rol !== undefined && data.rol !== 'Administrador'))) {
    return json(res, 400, { error: 'No puedes desactivarte ni quitarte el rol de Administrador.' });
  }

  const { campos, error } = await validarUsuario(data, false, actual);
  if (error) return json(res, 400, { error });
  if (data.desbloquear) { campos.intentos_fallidos = 0; campos.bloqueado_hasta = null; }
  if (Object.keys(campos).length === 0) return json(res, 400, { error: 'No hay cambios.' });
  try {
    await usuarios.actualizar(id, campos);
    json(res, 200, await usuarios.obtener(id));
  } catch (err) {
    responderDuplicado(res, err);
  }
}

module.exports = { listar, listarRoles, crear, actualizar };
