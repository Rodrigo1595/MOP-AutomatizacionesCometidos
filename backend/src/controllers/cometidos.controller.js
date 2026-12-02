// Carga de cometidos (plantilla oficial) y estado de un cometido para el chatbot.
const { MAX_CARGA_BYTES, CARGA_COLGADA, ROLES_BUSQUEDA } = require('../config');
const { json, leerJson } = require('../http/respuesta');
const { validarCarga } = require('../services/validar-cometidos');
const { enviarCarga } = require('../services/n8n.service');
const { firmantesDe } = require('../services/firmantes.service');
const { estadoParaChatbot, deRut } = require('../services/cometidos.service');
const { normalizarRut } = require('../services/rut');
const ejecuciones = require('../models/ejecucion.model');

// Lee el JSON de la carga. Solo JSON: el .xlsx nunca llega al servidor.
async function leerCarga(req, res) {
  if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] || '')) {
    req.resume();
    json(res, 415, { error: 'La carga se envía como JSON desde la página de subida.' });
    return null;
  }
  if (Number(req.headers['content-length'] || 0) > MAX_CARGA_BYTES) {
    req.resume();
    json(res, 413, { error: 'La carga es demasiado grande (máximo 200 filas).' });
    return null;
  }
  try {
    return await leerJson(req, MAX_CARGA_BYTES);
  } catch {
    json(res, 400, { error: 'Carga inválida o demasiado grande.' });
    return null;
  }
}

// POST /api/cometidos/validar -- misma validacion que la subida, sin efectos.
async function validar(req, res) {
  const data = await leerCarga(req, res);
  if (!data) return;
  const { ok, filas, errores, advertencias } = validarCarga(data);
  json(res, 200, { ok, filas: filas.length, errores, advertencias });
}

// POST /api/subir-cometidos?nombre=archivo.xlsx   Body: { encabezados, filas }
// Valida, crea la ejecucion con sus cometidos y manda a n8n { ejecucion, filas } ya normalizado.
async function subir(req, res, { url, sesion, ambiente }) {
  const data = await leerCarga(req, res);
  if (!data) return;
  const r = validarCarga(data);
  if (!r.ok) return json(res, 400, { error: 'El archivo tiene errores.', errores: r.errores, advertencias: r.advertencias });

  const nombre = (url.searchParams.get('nombre') || 'archivo.xlsx').normalize('NFKC')
    .replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 200);
  let creada;
  try {
    creada = await ejecuciones.crearSiLibre(nombre, CARGA_COLGADA, { usuarioId: sesion.id, filas: r.filas, ambiente });
  } catch (err) {
    console.error('No se pudo crear la ejecucion:', err.message);
    return json(res, 503, { error: 'Base de datos no disponible.' });
  }
  if (creada.enCursoId) {
    return json(res, 409, { error: 'Ya hay una automatización en curso. Espera a que termine.', ejecucionId: creada.enCursoId });
  }

  const ejecucionId = creada.id;
  try {
    await enviarCarga(ejecucionId, r.filas, ambiente, await firmantesDe(ambiente));
    json(res, 202, { ejecucionId, estado: 'en_proceso', filas: r.filas.length, advertencias: r.advertencias, ambiente });
  } catch (err) {
    console.error(`Envio a n8n fallo (ejecucion ${ejecucionId}):`, err.causa ? err.causa.message : err.message);
    await ejecuciones.marcarError(ejecucionId, err.message).catch(() => {});
    if (!res.headersSent) json(res, 502, { error: 'No se pudo iniciar la automatización en n8n.', ejecucionId });
  }
}

// GET /api/cometidos/:id (puerto interno, lo usa el chatbot).
async function estado(req, res, { params }) {
  const c = await estadoParaChatbot(decodeURIComponent(params[0]));
  if (!c) return json(res, 404, { error: 'Cometido no encontrado' });
  json(res, 200, c);
}

// GET /api/mis-cometidos: los del RUT del usuario de la sesion. Cualquier rol.
async function mios(req, res, { sesion, ambiente }) {
  if (!sesion.rut) return json(res, 200, { rut: null, cometidos: [] });
  const conDetalle = ROLES_BUSQUEDA.includes(sesion.rol);
  json(res, 200, { rut: sesion.rut, cometidos: await deRut(sesion.rut, { conDetalle, ambiente }) });
}

// GET /api/cometidos?rut= : los de cualquier RUT. Solo ROLES_BUSQUEDA (en la ruta).
async function buscar(req, res, { url, ambiente }) {
  const rut = normalizarRut(url.searchParams.get('rut') || '');
  if (!rut) return json(res, 400, { error: 'El RUT no es válido (revisa el dígito verificador).' });
  json(res, 200, { rut, cometidos: await deRut(rut, { conDetalle: true, ambiente }) });
}

module.exports = { validar, subir, estado, mios, buscar };
