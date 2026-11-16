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
// para la otra.
async function consumir(id, usuarioId, cambios) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.tokenCorreo.updateMany({ where: { id, usado_en: null }, data: { usado_en: new Date() } });
    if (count !== 1) return false;
    await tx.tokenCorreo.updateMany({ where: { usuario_id: usuarioId, usado_en: null }, data: { usado_en: new Date() } });
    await tx.usuario.update({ where: { id: usuarioId }, data: { ...cambios, actualizado_en: new Date() } });
    return true;
  });
}

module.exports = { creadosDesde, reemplazar, vigentePorHash, consumir };
