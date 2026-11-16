// Modelo del MFA: columnas totp_* de `usuarios` y tabla `codigos_recuperacion`.
// Los secretos llegan y salen cifrados: el modelo no conoce MFA_ENC_KEY.
const prisma = require('../db/prisma');

// Estado del MFA de un usuario (con lo necesario para validar la cuenta), o undefined.
async function estado(id) {
  const u = await prisma.usuario.findUnique({
    where: { id },
    include: { rol: true, persona: true, codigos_recuperacion: { where: { usado_en: null }, select: { id: true } } },
  });
  if (!u) return undefined;
  return {
    id: u.id, email: u.email, rol: u.rol.nombre, nombre: u.persona ? u.persona.nombre || u.persona.rut : 'Administrador',
    activo: u.activo, verificado: u.email_verificado_en !== null, sesiones_desde: u.sesiones_desde,
    bloqueado: u.bloqueado_hasta !== null && u.bloqueado_hasta > new Date(),
    secreto: u.totp_secreto, pendiente: u.totp_secreto_pendiente, activo_desde: u.totp_activo_desde,
    codigos_restantes: u.codigos_recuperacion.length,
  };
}

async function guardarPendiente(id, cifrado) {
  await prisma.usuario.update({ where: { id }, data: { totp_secreto_pendiente: cifrado } });
}

// Marca `paso` como usado si es posterior al ultimo aceptado. Una sola sentencia:
// dos requests con el mismo codigo a la vez no pasan las dos. Devuelve true si lo marco.
async function marcarPaso(id, paso) {
  const n = await prisma.$executeRaw`
    UPDATE usuarios SET totp_ultimo_paso = ${BigInt(paso)}
    WHERE id = ${id} AND (totp_ultimo_paso IS NULL OR totp_ultimo_paso < ${BigInt(paso)})`;
  return n === 1;
}

// Gasta un codigo de recuperacion sin usar. Devuelve true si existia.
async function usarCodigo(id, hash) {
  const { count } = await prisma.codigoRecuperacion.updateMany({
    where: { usuario_id: id, hash, usado_en: null }, data: { usado_en: new Date() },
  });
  return count === 1;
}

// Confirma el secreto pendiente: pasa a ser el activo, con codigos de recuperacion
// nuevos (los anteriores dejan de servir). `cerrarSesiones` es la fecha de corte de
// los tokens ya emitidos (Date) o false. Todo o nada.
async function activar(id, { secreto, paso, hashes, cerrarSesiones }) {
  await prisma.$transaction(async (tx) => {
    const actual = await tx.usuario.findUnique({ where: { id }, select: { totp_activo_desde: true } });
    await tx.usuario.update({
      where: { id },
      data: {
        totp_secreto: secreto, totp_secreto_pendiente: null, totp_ultimo_paso: BigInt(paso),
        totp_activo_desde: actual.totp_activo_desde || new Date(),
        ...(cerrarSesiones ? { sesiones_desde: cerrarSesiones } : {}),
        actualizado_en: new Date(),
      },
    });
    await tx.codigoRecuperacion.deleteMany({ where: { usuario_id: id } });
    await tx.codigoRecuperacion.createMany({ data: hashes.map((hash) => ({ usuario_id: id, hash })) });
  });
}

async function reemplazarCodigos(id, hashes) {
  await prisma.$transaction([
    prisma.codigoRecuperacion.deleteMany({ where: { usuario_id: id } }),
    prisma.codigoRecuperacion.createMany({ data: hashes.map((hash) => ({ usuario_id: id, hash })) }),
  ]);
}

// Sin MFA: borra secretos y codigos. `cerrarSesiones` para el restablecimiento por
// el administrador (la persona se vuelve a enrolar en su proximo login).
async function quitar(id, { cerrarSesiones }) {
  await prisma.$transaction([
    prisma.codigoRecuperacion.deleteMany({ where: { usuario_id: id } }),
    prisma.usuario.update({
      where: { id },
      data: {
        totp_secreto: null, totp_secreto_pendiente: null, totp_activo_desde: null, totp_ultimo_paso: null,
        ...(cerrarSesiones ? { sesiones_desde: new Date() } : {}),
        actualizado_en: new Date(),
      },
    }),
  ]);
}

module.exports = { estado, guardarPendiente, marcarPaso, usarCodigo, activar, reemplazarCodigos, quitar };
