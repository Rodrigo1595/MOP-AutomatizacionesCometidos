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

// Parametros de un nivel (padreId null = raiz), en el orden en que se crearon:
// el nombre se puede repetir entre hermanos (2026-12-02, p. ej. varios "Firmante")
// y el orden importa (el flujo de firmas se arma en ese orden).
async function deNivel(padreId) {
  const filas = await prisma.parametro.findMany({ where: { padre_id: padreId }, select: SELECT, orderBy: { id: 'asc' } });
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
// Subniveles (nombre y valor) del parametro con esa clave, en orden de creacion.
async function hijosConValor(clave) {
  const p = await prisma.parametro.findUnique({
    where: { clave },
    select: { hijos: { select: { nombre: true, valor: true }, orderBy: { id: 'asc' } } },
  });
  return p ? p.hijos : [];
}
async function valorPorClave(clave) {
  const p = await prisma.parametro.findUnique({ where: { clave }, select: { valor: true } });
  return p ? p.valor : null;
}

// Nombres de los hijos de un parametro del sistema (por su `clave`), en orden de creacion.
async function hijosDeClave(clave) {
  const p = await prisma.parametro.findUnique({
    where: { clave },
    select: { hijos: { select: { nombre: true }, orderBy: { id: 'asc' } } },
  });
  return p ? p.hijos.map((h) => h.nombre) : [];
}

module.exports = { obtener, deNivel, ruta, crear, hijosDeClave, hijosConValor, actualizar, eliminar, valorPorClave };
