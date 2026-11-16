// Modelo de los enlaces enviados por correo (tabla `tokens_correo`). Solo se
// guarda el SHA-256 del token; el token en claro va unicamente en el correo.
const prisma = require('../db/prisma');
const { identidad } = require('./usuario.model');

// Cuantos enlaces se crearon desde `desde` (para el tope por hora).
async function creadosDesde(desde) {
  return prisma.tokenCorreo.count({ where: { creado_en: { gte: desde } } });
}

// Crea un enlace nuevo y anula los que el usuario tenga sin usar: solo el
// ultimo enlace enviado sirve.
async function reemplazar({ usuario_id, tipo, hash, email, creado_por, expira_en }) {
  await prisma.$transaction([
    prisma.tokenCorreo.updateMany({ where: { usuario_id, usado_en: null }, data: { usado_en: new Date() } }),
    prisma.tokenCorreo.create({ data: { usuario_id, tipo, hash, email, creado_por, expira_en } }),
  ]);
}

// Enlace vigente (sin usar, sin vencer) con los datos de su usuario, o null.
// El nombre y el RUT del usuario vienen de su persona (ver usuario.model).
async function vigentePorHash(hash) {
  const t = await prisma.tokenCorreo.findFirst({
    where: { hash, usado_en: null, expira_en: { gt: new Date() } },
    include: { usuario: { include: { persona: true } } },
  });
  if (!t) return null;
  return { ...t, usuario: { ...t.usuario, ...identidad(t.usuario) } };
}

// Marca el enlace como usado y aplica `cambios` al usuario, todo o nada. Si dos
// requests usan el mismo enlace a la vez, solo una lo consigue: devuelve false
// para la otra. `quitarMfa`: ademas borra la app autenticadora y los codigos de
// recuperacion (la persona vuelve a configurarla en su proximo login).
async function consumir(id, usuarioId, cambios, { quitarMfa = false } = {}) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.tokenCorreo.updateMany({ where: { id, usado_en: null }, data: { usado_en: new Date() } });
    if (count !== 1) return false;
    await tx.tokenCorreo.updateMany({ where: { usuario_id: usuarioId, usado_en: null }, data: { usado_en: new Date() } });
    const sinMfa = quitarMfa
      ? { totp_secreto: null, totp_secreto_pendiente: null, totp_activo_desde: null, totp_ultimo_paso: null }
      : {};
    if (quitarMfa) await tx.codigoRecuperacion.deleteMany({ where: { usuario_id: usuarioId } });
    await tx.usuario.update({ where: { id: usuarioId }, data: { ...cambios, ...sinMfa, actualizado_en: new Date() } });
    return true;
  });
}

// Suma un codigo equivocado al enlace y devuelve el total (una sola sentencia:
// dos intentos simultaneos no se pisan el contador).
async function sumarIntento(id) {
  const t = await prisma.tokenCorreo.update({ where: { id }, data: { intentos: { increment: 1 } }, select: { intentos: true } });
  return t.intentos;
}

// Anula un enlace (demasiados codigos equivocados).
async function anular(id) {
  await prisma.tokenCorreo.updateMany({ where: { id, usado_en: null }, data: { usado_en: new Date() } });
}

module.exports = { creadosDesde, reemplazar, vigentePorHash, consumir, sumarIntento, anular };
