// Modelo de usuarios: todo el acceso a la tabla `usuarios` (con su rol).
// Sin borrado fisico: se desactivan, porque otras tablas los van a referenciar.
const prisma = require('../db/prisma');

// Forma publica de un usuario (sin el hash), en el orden que entrega la API.
function publico(u) {
  return {
    id: u.id, rut: u.rut, nombre: u.nombre, email: u.email, rol: u.rol.nombre, unidad: u.unidad,
    activo: u.activo, bloqueado: estaBloqueado(u), ultimo_acceso: u.ultimo_acceso, creado_en: u.creado_en,
  };
}

const estaBloqueado = (u) => u.bloqueado_hasta !== null && u.bloqueado_hasta > new Date();

async function contar() {
  return prisma.usuario.count();
}

async function crearAdministrador(email, hash) {
  await prisma.usuario.create({
    data: { nombre: 'Administrador', email, password_hash: hash, rol: { connect: { nombre: 'Administrador' } } },
  });
}

// Datos para el login (incluye el hash): solo lo usa el servicio de autenticacion.
async function paraLogin(email) {
  const u = await prisma.usuario.findUnique({ where: { email }, include: { rol: true } });
  if (!u) return undefined;
  return {
    id: u.id, nombre: u.nombre, email: u.email, password_hash: u.password_hash, activo: u.activo,
    bloqueado: estaBloqueado(u), rol: u.rol.nombre,
  };
}

// Usuario activo de una sesion, con su rol actual y su RUT (para "Mis cometidos").
async function activoPorId(id) {
  const u = await prisma.usuario.findFirst({ where: { id, activo: true }, include: { rol: true } });
  return u ? { id: u.id, email: u.email, rol: u.rol.nombre, rut: u.rut } : null;
}

// Al llegar al maximo se bloquea la cuenta y el contador parte de cero. Va en
// una sola sentencia SQL para que dos intentos simultaneos no se pisen el contador.
async function registrarFallo(id, maxFallos, bloqueo) {
  await prisma.$executeRaw`
    UPDATE usuarios SET
      bloqueado_hasta   = CASE WHEN intentos_fallidos + 1 >= ${maxFallos} THEN now() + ${bloqueo}::interval ELSE bloqueado_hasta END,
      intentos_fallidos = CASE WHEN intentos_fallidos + 1 >= ${maxFallos} THEN 0 ELSE intentos_fallidos + 1 END
    WHERE id = ${id}`;
}

async function registrarAcceso(id) {
  await prisma.usuario.update({
    where: { id },
    data: { intentos_fallidos: 0, bloqueado_hasta: null, ultimo_acceso: new Date() },
  });
}

async function obtener(id) {
  const u = await prisma.usuario.findUnique({ where: { id }, include: { rol: true } });
  return u ? publico(u) : undefined;
}

async function listar() {
  const lista = await prisma.usuario.findMany({ include: { rol: true }, orderBy: { nombre: 'asc' } });
  return lista.map(publico);
}

// `campos` ya viene validado por el servicio (sus claves son columnas conocidas).
async function crear(campos) {
  const u = await prisma.usuario.create({ data: campos, select: { id: true } });
  return u.id;
}

async function actualizar(id, campos) {
  await prisma.usuario.update({ where: { id }, data: { ...campos, actualizado_en: new Date() } });
}

module.exports = {
  contar, crearAdministrador, paraLogin, activoPorId, registrarFallo, registrarAcceso,
  obtener, listar, crear, actualizar,
};
