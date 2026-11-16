// Reglas de negocio de usuarios (mantenedor, solo Administrador).
// La clave ya no la escribe el administrador: la define cada persona con el
// enlace que le llega al correo (ver enlaces.service).
const roles = require('../models/rol.model');
const { normalizarRut } = require('./rut');

// Valida y normaliza los campos presentes en `data`. En creacion exige los obligatorios.
// `actual` es el usuario guardado (al editar). Devuelve { campos } o { error }.
// Un correo nuevo queda sin verificar (email_verificado_en = null) hasta que la
// persona use el enlace que se le envia a esa direccion.
async function validarUsuario(data, creando, actual = {}) {
  if (data.clave !== undefined && data.clave !== '') {
    return { error: 'La contraseña ya no se define aquí: la persona la crea con el enlace que le llega al correo.' };
  }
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
    // Correo nuevo: sin verificar y con las sesiones abiertas cerradas (si no, al
    // confirmar el correo volveria a servir el token que tenia antes del cambio).
    if (email !== actual.email) {
      campos.email_verificado_en = null;
      if (!creando) campos.sesiones_desde = new Date();
    }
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
  if (data.activo !== undefined) {
    campos.activo = Boolean(data.activo);
    // Al desactivar se cierran sus sesiones: si luego se reactiva, el token viejo no revive.
    if (!campos.activo) campos.sesiones_desde = new Date();
  }
  if (creando || data.rol !== undefined) {
    const rolId = await roles.idPorNombre(String(data.rol || ''));
    if (!rolId) return { error: 'El rol no existe.' };
    campos.rol_id = rolId;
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
