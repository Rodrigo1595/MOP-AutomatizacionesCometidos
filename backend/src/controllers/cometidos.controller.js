// Carga de cometidos (plantilla oficial) y estado de un cometido para el chatbot.
const { MAX_CARGA_BYTES, ROLES_BUSQUEDA } = require('../config');
const { json, leerJson } = require('../http/respuesta');
const { validarCarga } = require('../services/validar-cometidos');
const { despachar } = require('../services/cola.service');
const { estadoParaChatbot, deRut, recientes } = require('../services/cometidos.service');

const MAX_DIAS_BUSQUEDA = 30;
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
// Valida y deja la carga en la cola con sus cometidos; si no hay otra en curso sale
// de inmediato hacia n8n (services/cola.service.js). Responde 202 con
// estado 'en_proceso' o 'en_cola' (+ posicion).
async function subir(req, res, { url, sesion, ambiente }) {
  const data = await leerCarga(req, res);
  if (!data) return;
  const r = validarCarga(data);
  if (!r.ok) return json(res, 400, { error: 'El archivo tiene errores.', errores: r.errores, advertencias: r.advertencias });

  const nombre = (url.searchParams.get('nombre') || 'archivo.xlsx').normalize('NFKC')
    .replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 200);
  let creada;
  try {
    creada = await ejecuciones.encolar(nombre, { usuarioId: sesion.id, filas: r.filas, ambiente });
  } catch (err) {
    console.error('No se pudo crear la ejecucion:', err.message);
    return json(res, 503, { error: 'Base de datos no disponible.' });
  }
  if (creada.llena) {
    return json(res, 409, { error: `La cola está llena (${ejecuciones.MAX_EN_COLA} cargas esperando). Intenta cuando avance.` });
  }

  const ejecucionId = creada.id;
  await despachar().catch((err) => console.error(`Cola de cargas: ${err.message}`));
  const ej = await ejecuciones.obtener(ejecucionId);
  if (ej && ej.estado === 'error') {
    return json(res, 502, { error: 'No se pudo iniciar la automatización en n8n.', ejecucionId });
  }
  const estado = ej ? ej.estado : 'en_cola';
  json(res, 202, {
    ejecucionId, estado, posicion: estado === 'en_cola' ? await ejecuciones.posicion(ejecucionId) : 0,
    filas: r.filas.length, advertencias: r.advertencias, ambiente,
  });
}

// GET /api/cometidos/:id (puerto interno, lo usa el chatbot).
async function estado(req, res, { params }) {
  const c = await estadoParaChatbot(decodeURIComponent(params[0]));
  if (!c) return json(res, 404, { error: 'Cometido no encontrado' });
  json(res, 200, c);
}

// GET /api/mis-cometidos: los del RUT del usuario de la sesion. Cualquier rol.
// Trae los de produccion y los de QA (cada uno con su `ambiente`): son solo los
// de la propia persona, y Consulta no tiene el switch para ver los de QA.
async function mios(req, res, { sesion }) {
  if (!sesion.rut) return json(res, 200, { rut: null, cometidos: [] });
  const conDetalle = ROLES_BUSQUEDA.includes(sesion.rol);
  json(res, 200, { rut: sesion.rut, cometidos: await deRut(sesion.rut, { conDetalle, ambiente: null }) });
}

// GET /api/cometidos?rut= : los de cualquier RUT. GET /api/cometidos?dias=N : todos
// los de los ultimos N dias (1 a 30), sin RUT. Solo ROLES_BUSQUEDA (en la ruta).
async function buscar(req, res, { url, ambiente }) {
  if (url.searchParams.has('dias')) {
    const dias = Number(url.searchParams.get('dias'));
    if (!Number.isInteger(dias) || dias < 1 || dias > MAX_DIAS_BUSQUEDA) {
      return json(res, 400, { error: `Los días deben ser un número entre 1 y ${MAX_DIAS_BUSQUEDA}.` });
    }
    return json(res, 200, { rut: null, dias, cometidos: await recientes(dias, { ambiente }) });
  }
  const rut = normalizarRut(url.searchParams.get('rut') || '');
  if (!rut) return json(res, 400, { error: 'El RUT no es válido (revisa el dígito verificador).' });
  json(res, 200, { rut, cometidos: await deRut(rut, { conDetalle: true, ambiente }) });
}

module.exports = { validar, subir, estado, mios, buscar };
