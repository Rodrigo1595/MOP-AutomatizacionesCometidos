// Maestro de parametros (solo Administrador; el rol se exige en las rutas).
// GET    /api/parametros?padre=<id>  -- un nivel: { nivel, ruta, parametros } (sin padre = raiz)
// POST   /api/parametros             -- { padre_id, nombre, valor }
// PUT    /api/parametros/:id         -- { nombre?, valor? }
// DELETE /api/parametros/:id         -- solo si no tiene subniveles ni `clave`
const { json, leerJson } = require('../http/respuesta');
const parametros = require('../models/parametro.model');
const { validar, idPadre, MAX_PROFUNDIDAD } = require('../services/parametros.service');

const DUPLICADO = 'Ya existe un parámetro con ese nombre en este nivel.';

async function leer(req, res) {
  try {
    return await leerJson(req, 16 * 1024);
  } catch {
    json(res, 400, { error: 'Solicitud inválida.' });
    return null;
  }
}

async function listar(req, res, { url }) {
  const padre = idPadre(url.searchParams.get('padre'));
  if (padre === undefined) return json(res, 400, { error: 'Nivel inválido.' });
  let nivel = null;
  if (padre !== null) {
    nivel = await parametros.obtener(padre);
    if (!nivel) return json(res, 404, { error: 'Ese nivel ya no existe.' });
  }
  json(res, 200, {
    nivel,
    ruta: padre === null ? [] : await parametros.ruta(padre),
    parametros: await parametros.deNivel(padre),
  });
}

async function crear(req, res, { sesion }) {
  const data = await leer(req, res);
  if (!data) return;
  const padre = idPadre(data.padre_id);
  if (padre === undefined) return json(res, 400, { error: 'Nivel inválido.' });
  if (padre !== null) {
    if (!(await parametros.obtener(padre))) return json(res, 404, { error: 'Ese nivel ya no existe.' });
    if ((await parametros.ruta(padre)).length >= MAX_PROFUNDIDAD) {
      return json(res, 400, { error: `Máximo ${MAX_PROFUNDIDAD} niveles.` });
    }
  }
  const { campos, error } = validar(data);
  if (error) return json(res, 400, { error });
  if (await parametros.hermanoConNombre(padre, campos.nombre)) return json(res, 409, { error: DUPLICADO });
  json(res, 201, await parametros.crear({ padre_id: padre, ...campos }, sesion.id));
}

async function actualizar(req, res, { sesion, params }) {
  const id = Number(params[0]);
  const data = await leer(req, res);
  if (!data) return;
  const actual = await parametros.obtener(id);
  if (!actual) return json(res, 404, { error: 'Parámetro no encontrado.' });
  const { campos, error } = validar(data, actual);
  if (error) return json(res, 400, { error });
  if (campos.nombre && (await parametros.hermanoConNombre(actual.padre_id, campos.nombre, id))) {
    return json(res, 409, { error: DUPLICADO });
  }
  json(res, 200, await parametros.actualizar(id, campos, sesion.id));
}

async function eliminar(req, res, { params }) {
  const id = Number(params[0]);
  const actual = await parametros.obtener(id);
  if (!actual) return json(res, 404, { error: 'Parámetro no encontrado.' });
  if (actual.clave) return json(res, 400, { error: 'Este parámetro lo usa el sistema: no se puede eliminar.' });
  if (actual.hijos > 0) {
    return json(res, 409, { error: `Tiene ${actual.hijos} subnivel(es): elimínalos primero.` });
  }
  try {
    await parametros.eliminar(id);
  } catch (err) {
    // Alguien le agrego un subnivel entre la revision y el borrado (FK RESTRICT).
    if (err && err.code === 'P2003') return json(res, 409, { error: 'Tiene subniveles: elimínalos primero.' });
    throw err;
  }
  json(res, 200, { ok: true });
}

module.exports = { listar, crear, actualizar, eliminar };
