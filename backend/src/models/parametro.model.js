// Modelo del maestro de parametros: arbol de grupos y valores (padre_id NULL = raiz).
const prisma = require('../db/prisma');

const SELECT = {
  id: true, padre_id: true, nombre: true, valor: true, clave: true, actualizado_en: true,
  editor: { select: { email: true } },
  _count: { select: { hijos: true } },
};

const aJson = ({ editor, _count, actualizado_en, ...p }) => ({
  ...p,
  hijos: _count.hijos,
  actualizado_en: actualizado_en.toISOString(),
  actualizado_por: editor ? editor.email : null,
});

async function obtener(id) {
  const p = await prisma.parametro.findUnique({ where: { id }, select: SELECT });
  return p ? aJson(p) : undefined;
}

// Parametros de un nivel (padreId null = raiz), por nombre.
async function deNivel(padreId) {
  const filas = await prisma.parametro.findMany({ where: { padre_id: padreId }, select: SELECT, orderBy: { nombre: 'asc' } });
  return filas.map(aJson);
}

// Camino desde la raiz hasta `id` (incluido): [{ id, nombre }, ...]. `max` corta
// por si la BD tuviera un ciclo (la API no permite mover niveles, asi que no deberia).
async function ruta(id, max = 50) {
  const camino = [];
  let actual = id;
  while (actual != null && camino.length < max) {
    const p = await prisma.parametro.findUnique({ where: { id: actual }, select: { id: true, nombre: true, padre_id: true } });
    if (!p) break;
    camino.unshift({ id: p.id, nombre: p.nombre });
    actual = p.padre_id;
  }
  return camino;
}

// Hermano con el mismo nombre (sin distinguir mayusculas), salvo `excluirId`.
async function hermanoConNombre(padreId, nombre, excluirId = null) {
  return prisma.parametro.findFirst({
    where: {
      padre_id: padreId,
      nombre: { equals: nombre, mode: 'insensitive' },
      ...(excluirId ? { id: { not: excluirId } } : {}),
    },
    select: { id: true },
  });
}

async function crear({ padre_id, nombre, valor }, usuarioId) {
  const { id } = await prisma.parametro.create({
    data: { padre_id, nombre, valor, actualizado_por: usuarioId },
    select: { id: true },
  });
  return obtener(id);
}

async function actualizar(id, campos, usuarioId) {
  await prisma.parametro.update({
    where: { id },
    data: { ...campos, actualizado_en: new Date(), actualizado_por: usuarioId },
  });
  return obtener(id);
}

async function eliminar(id) {
  await prisma.parametro.delete({ where: { id } });
}

// Valor de un parametro del sistema (por su `clave`), o null.
async function valorPorClave(clave) {
  const p = await prisma.parametro.findUnique({ where: { clave }, select: { valor: true } });
  return p ? p.valor : null;
}

module.exports = { obtener, deNivel, ruta, hermanoConNombre, crear, actualizar, eliminar, valorPorClave };
