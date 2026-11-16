// Reglas de negocio de usuarios (mantenedor, solo Administrador).
const roles = require('../models/rol.model');
const { validarClave } = require('./password-policy');
const { normalizarRut } = require('./rut');
const auth = require('./auth.service');

// Valida y normaliza los campos presentes en `data`. En creacion exige los obligatorios.
// `actual` es el usuario guardado (al editar), para validar la clave contra su
// nombre/correo/RUT aunque no vengan en el body. Devuelve { campos } o { error }.
async function validarUsuario(data, creando, actual = {}) {
  const campos = {};
  if (creando || data.nombre !== undefined) {
    const nombre = String(data.nombre || '').trim();
    if (!nombre || nombre.length > 150) return { error: 'El nombre es obligatorio (máximo 150 caracteres).' };
    campos.nombre = nombre;
  }
  if (creando || data.email !== undefined) {
    const email = String(data.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { error: 'El correo no tiene un formato válido.' };
    campos.email = email;
  }
  // Obligatorio al crear; al editar no se puede borrar (solo el superusuario del
  // .env no tiene RUT). RUT y nombre se guardan en `persona`.
  if (creando || data.rut !== undefined) {
    if (data.rut === null || data.rut === undefined || String(data.rut).trim() === '') return { error: 'El RUT es obligatorio.' };
    if (!(campos.rut = normalizarRut(data.rut))) return { error: 'El RUT no es válido (revisa el dígito verificador).' };
  }
  // El superusuario no tiene persona: para darle una hacen falta RUT y nombre juntos.
  if (!creando && !actual.rut && (campos.rut !== undefined) !== (campos.nombre !== undefined)) {
    return { error: 'Para registrar el RUT o el nombre de este usuario, indica ambos.' };
  }
  if (data.unidad !== undefined) campos.unidad = String(data.unidad || '').trim().slice(0, 100) || null;
  if (data.activo !== undefined) campos.activo = Boolean(data.activo);
  if (creando || data.rol !== undefined) {
    const rolId = await roles.idPorNombre(String(data.rol || ''));
    if (!rolId) return { error: 'El rol no existe.' };
    campos.rol_id = rolId;
  }
  if (creando || (data.clave !== undefined && data.clave !== '')) {
    const clave = String(data.clave || '');
    const errorClave = validarClave(clave, {
      nombre: campos.nombre ?? actual.nombre, email: campos.email ?? actual.email, rut: campos.rut ?? actual.rut,
    });
    if (errorClave) return { error: errorClave };
    campos.password_hash = await auth.hashClave(clave);
  }
  return { campos };
}

// Mensaje para una violacion de unicidad (Prisma P2002), o null si el error es otro.
// La restriccion violada es usuarios_persona_id_key (otro usuario con ese RUT) o usuarios_email_key.
function mensajeDuplicado(err) {
  if (err.code !== 'P2002') return null;
  const restriccion = err.meta?.driverAdapterError?.cause?.constraint?.index ?? String(err.meta?.target ?? '');
  return `Ya existe un usuario con ese ${/persona/.test(restriccion) ? 'RUT' : 'correo'}.`;
}

module.exports = { validarUsuario, mensajeDuplicado };
