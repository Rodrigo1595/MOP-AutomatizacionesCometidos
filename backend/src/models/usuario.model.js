// Modelo de usuarios: todo el acceso a la tabla `usuarios` (con su rol y su persona).
// Sin borrado fisico: se desactivan, porque otras tablas los van a referenciar.
// El RUT y el nombre viven en `persona`; la API los sigue entregando en el usuario.
const prisma = require('../db/prisma');

const CON_RELACIONES = { rol: true, persona: true };
// El superusuario que se crea desde el .env no tiene persona (ni RUT ni nombre).
const NOMBRE_SUPERUSUARIO = 'Administrador';

const rutDe = (u) => (u.persona ? u.persona.rut : null);
// Una persona creada por una carga puede no tener nombre aun (lo entrega RRHH): se muestra su RUT.
const nombreDe = (u) => (u.persona ? u.persona.nombre || u.persona.rut : NOMBRE_SUPERUSUARIO);

// Forma publica de un usuario (sin el hash), en el orden que entrega la API.
function publico(u) {
  return {
    id: u.id, rut: rutDe(u), nombre: nombreDe(u), email: u.email, rol: u.rol.nombre, unidad: u.unidad,
    activo: u.activo, bloqueado: estaBloqueado(u), verificado: u.email_verificado_en !== null, mfa: u.totp_activo_desde !== null,
    ultimo_acceso: u.ultimo_acceso, creado_en: u.creado_en,
  };
}

const estaBloqueado = (u) => u.bloqueado_hasta !== null && u.bloqueado_hasta > new Date();

async function contar() {
  return prisma.usuario.count();
}

async function crearAdministrador(email, hash) {
  await prisma.usuario.create({
    // Superusuario del .env (sin persona): su correo se da por verificado.
    data: { email, password_hash: hash, email_verificado_en: new Date(), rol: { connect: { nombre: 'Administrador' } } },
  });
}

// Datos para el login (incluye el hash): solo lo usa el servicio de autenticacion.
async function paraLogin(email) {
  const u = await prisma.usuario.findUnique({ where: { email }, include: CON_RELACIONES });
  if (!u) return undefined;
  return {
    id: u.id, nombre: nombreDe(u), email: u.email, password_hash: u.password_hash, activo: u.activo,
    bloqueado: estaBloqueado(u), verificado: u.email_verificado_en !== null, rol: u.rol.nombre,
    mfa_activo: u.totp_activo_desde !== null,
  };
}

// Usuario activo y con el correo verificado de una sesion, con su rol actual y su
// RUT (para "Mis cometidos").
async function activoPorId(id) {
  const u = await prisma.usuario.findFirst({
    where: { id, activo: true, email_verificado_en: { not: null } }, include: CON_RELACIONES,
  });
  return u ? { id: u.id, email: u.email, rol: u.rol.nombre, rut: rutDe(u), sesiones_desde: u.sesiones_desde } : null;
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

// Lo que necesita enlaces.service para elegir y enviar el enlace (sin el hash).
// `donde` = { id } (mantenedor) o { email } (recuperar contraseña).
async function paraEnlace(donde) {
  const where = typeof donde === 'object' ? donde : { id: donde };
  const u = await prisma.usuario.findUnique({ where, include: { persona: true } });
  if (!u) return undefined;
  return {
    id: u.id, nombre: nombreDe(u), email: u.email, activo: u.activo,
    tiene_clave: u.password_hash !== null, verificado: u.email_verificado_en !== null,
  };
}

async function obtener(id) {
  const u = await prisma.usuario.findUnique({ where: { id }, include: CON_RELACIONES });
  return u ? publico(u) : undefined;
}

async function listar() {
  const lista = await prisma.usuario.findMany({ include: CON_RELACIONES });
  return lista.map(publico).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

// La persona con ese RUT (la crea si no existe), con el nombre del mantenedor.
// Si ya era funcionario, RRHH vuelve a poner su nombre oficial en el proximo cometido.
async function personaConNombre(tx, rut, nombre) {
  const p = await tx.persona.upsert({
    where: { rut },
    create: { rut, nombre },
    update: { nombre, actualizado_en: new Date() },
    select: { id: true },
  });
  return p.id;
}

// `campos` ya viene validado por el servicio: `rut` y `nombre` van a `persona`
// y el resto son columnas de `usuarios`.
async function crear({ rut, nombre, ...campos }) {
  return prisma.$transaction(async (tx) => {
    const persona_id = await personaConNombre(tx, rut, nombre);
    const u = await tx.usuario.create({ data: { ...campos, persona_id }, select: { id: true } });
    return u.id;
  });
}

// Con un RUT distinto, el usuario pasa a la persona de ese RUT. Solo con nombre,
// se renombra su persona (el servicio exige RUT si el usuario no tiene persona).
async function actualizar(id, { rut, nombre, ...campos }) {
  await prisma.$transaction(async (tx) => {
    if (rut !== undefined || nombre !== undefined) {
      const actual = await tx.usuario.findUnique({ where: { id }, include: { persona: true } });
      if (rut !== undefined && rut !== rutDe(actual)) {
        // Si la persona de ese RUT ya existe, conserva su nombre (con sus cometidos):
        // solo se renombra si el admin cambio el nombre. El mantenedor siempre manda
        // `nombre` (el actual del usuario), asi que "venir en el body" no basta: sin
        // esto, corregir el RUT de A al de B renombraba a B como A en todo su historial.
        const nombreCambiado = nombre !== undefined && nombre !== nombreDe(actual) ? nombre : undefined;
        const persona = await tx.persona.upsert({
          where: { rut },
          create: { rut, nombre: nombre ?? nombreDe(actual) },
          update: nombreCambiado !== undefined ? { nombre: nombreCambiado, actualizado_en: new Date() } : {},
          select: { id: true },
        });
        campos.persona_id = persona.id;
        // Persona creada por una carga y aun sin nombre de RRHH: toma el del usuario.
        if (nombre !== undefined) {
          await tx.persona.updateMany({ where: { id: persona.id, nombre: null }, data: { nombre, actualizado_en: new Date() } });
        }
      } else if (nombre !== undefined) {
        await tx.persona.update({ where: { id: actual.persona_id }, data: { nombre, actualizado_en: new Date() } });
      }
    }
    await tx.usuario.update({ where: { id }, data: { ...campos, actualizado_en: new Date() } });
  });
}

// Nombre y RUT de un usuario leido con su persona (para el correo y la politica
// de claves de enlaces.service).
const identidad = (u) => ({ nombre: nombreDe(u), rut: rutDe(u) });

module.exports = {
  identidad,
  contar, crearAdministrador, paraLogin, activoPorId, registrarFallo, registrarAcceso,
  paraEnlace, obtener, listar, crear, actualizar,
};
