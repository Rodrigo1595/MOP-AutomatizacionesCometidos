// Ejecuciones de la automatizacion: consulta y cola (frontend) y resultado (n8n).
const { json, leerJson } = require('../http/respuesta');
const ejecuciones = require('../models/ejecucion.model');
const cometidos = require('../models/cometido.model');
const { procesarResultado } = require('../services/ejecuciones.service');
const { despachar } = require('../services/cola.service');
const { CARGA_COLGADA } = require('../config');

// GET /api/ejecuciones/:id -- estado, lugar en la cola y filas procesadas.
async function obtener(req, res, { params }) {
  const id = Number(params[0]);
  const ej = await ejecuciones.obtener(id);
  if (!ej) return json(res, 404, { error: 'Ejecución no encontrada' });
  const { carga, ...resto } = ej; // las filas en espera no se devuelven
  json(res, 200, {
    ...resto,
    posicion: ej.estado === 'en_cola' ? await ejecuciones.posicion(id) : 0,
    filas: await cometidos.deEjecucion(id),
  });
}

// GET /api/cola -- { activas, recientes } para la pagina de subida.
// La cola es una sola (un navegador para los dos ambientes): las cargas del otro
// ambiente aparecen, sin archivo ni quien la subio, porque igual van antes.
async function cola(req, res, { sesion, ambiente }) {
  const { activas, recientes } = await ejecuciones.cola(CARGA_COLGADA, ambiente);
  let lugar = 0;
  const item = (e) => {
    const propia = e.ambiente === ambiente;
    return {
      id: propia ? e.id : null,
      estado: e.estado,
      posicion: e.estado === 'en_cola' ? ++lugar : 0,
      otroAmbiente: !propia,
      archivo: propia ? e.archivo : null,
      filas: e.total_filas,
      subidaPor: propia && e.usuario ? e.usuario.email : null,
      creada: e.creada,
      iniciada: e.iniciada,
      terminada: e.terminada,
      error: propia ? e.error : null,
      puedeQuitar: propia && e.estado === 'en_cola' && (e.usuario_id === sesion.id || sesion.rol === 'Administrador'),
    };
  };
  json(res, 200, { ambiente, activas: activas.map(item), recientes: recientes.map(item) });
}

// DELETE /api/ejecuciones/:id -- quita de la cola una carga que aun no empezo.
async function cancelar(req, res, { params, sesion }) {
  req.resume();
  const r = await ejecuciones.cancelar(Number(params[0]), sesion);
  if (r === 'no_existe') return json(res, 404, { error: 'Ejecución no encontrada' });
  if (r === 'prohibido') return json(res, 403, { error: 'Solo quien subió la carga o un administrador puede quitarla.' });
  if (r === 'ya_empezo') return json(res, 409, { error: 'La carga ya empezó o terminó: no se puede quitar de la cola.' });
  json(res, 200, { ok: true });
}

// POST /internal/ejecuciones/:id/resultado  (solo red interna, puerto 3002)
// Cuerpo: { ok, duracionMs, error?, resultado: <stdout JSON de cometido-completo.js> }
// Al guardar, sale la siguiente carga de la cola.
async function guardarResultado(req, res, { params }) {
  const resultado = procesarResultado(await leerJson(req));
  const existe = await ejecuciones.guardarResultado(Number(params[0]), resultado);
  if (!existe) return json(res, 404, { error: 'Ejecución no encontrada' });
  json(res, 200, { ok: true, filas: resultado.filas.length });
  despachar().catch((err) => console.error(`Cola de cargas: ${err.message}`));
}

module.exports = { obtener, cola, cancelar, guardarResultado };
