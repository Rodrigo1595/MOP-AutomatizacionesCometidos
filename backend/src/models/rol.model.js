// Modelo de roles.
const prisma = require('../db/prisma');

async function listar() {
  return prisma.rol.findMany({ select: { id: true, nombre: true, descripcion: true }, orderBy: { id: 'asc' } });
}

async function idPorNombre(nombre) {
  const rol = await prisma.rol.findUnique({ where: { nombre }, select: { id: true } });
  return rol ? rol.id : null;
}

module.exports = { listar, idPorNombre };
