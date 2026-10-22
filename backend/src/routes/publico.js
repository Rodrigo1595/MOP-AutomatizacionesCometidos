// Puerto publico (3000, expuesto como api.<dominio> via Cloudflare Tunnel).
// Todo /api/* exige sesion salvo el login; el rol se exige por ruta.
const { ROLES_CARGA } = require('../config');
const { json, despachar } = require('../http/respuesta');
const { setCors } = require('../middleware/cors');
const { soloRoles } = require('../middleware/roles');
const auth = require('../services/auth.service');
const authCtrl = require('../controllers/auth.controller');
const chatCtrl = require('../controllers/chat.controller');
const cometidosCtrl = require('../controllers/cometidos.controller');
const ejecucionesCtrl = require('../controllers/ejecuciones.controller');
const kpisCtrl = require('../controllers/kpis.controller');
const usuariosCtrl = require('../controllers/usuarios.controller');

const SIN_ROL_CARGA = 'Tu rol no permite subir cometidos.';
const SIN_ROL_ADMIN = 'Solo un administrador puede gestionar usuarios.';
const soloCarga = (h) => soloRoles(ROLES_CARGA, SIN_ROL_CARGA, h);
const soloAdmin = (h) => soloRoles(['Administrador'], SIN_ROL_ADMIN, h);

// Rutas que no requieren sesion.
const RUTAS_ABIERTAS = [
  { ruta: /^\/health$/, handler: (req, res) => json(res, 200, { status: 'ok' }) },
  { metodo: 'POST', ruta: /^\/api\/login$/, handler: authCtrl.login },
];

// Rutas con sesion (ctx.sesion = { id, email, rol }).
const RUTAS_CON_SESION = [
  { metodo: 'POST', ruta: /^\/api\/chat$/, handler: chatCtrl.proxyChat },
  { metodo: 'POST', ruta: /^\/api\/subir-cometidos$/, handler: soloCarga(cometidosCtrl.subir) },
  { metodo: 'POST', ruta: /^\/api\/cometidos\/validar$/, handler: soloCarga(cometidosCtrl.validar) },
  { metodo: 'GET', ruta: /^\/api\/kpis$/, handler: kpisCtrl.obtener },
  { metodo: 'GET', ruta: /^\/api\/ejecuciones\/(\d+)$/, handler: ejecucionesCtrl.obtener },
  { metodo: 'GET', ruta: /^\/api\/roles$/, handler: soloAdmin(usuariosCtrl.listarRoles) },
  { metodo: 'GET', ruta: /^\/api\/usuarios$/, handler: soloAdmin(usuariosCtrl.listar) },
  { metodo: 'POST', ruta: /^\/api\/usuarios$/, handler: soloAdmin(usuariosCtrl.crear) },
  { metodo: 'PUT', ruta: /^\/api\/usuarios\/(\d+)$/, handler: soloAdmin(usuariosCtrl.actualizar) },
  // Cualquier otro metodo sobre usuarios/roles: 403 si no es admin, 405 si lo es.
  { ruta: /^\/api\/(usuarios(\/\d+)?|roles)$/, handler: soloAdmin(metodoNoPermitido) },
];

function metodoNoPermitido(req, res) {
  req.resume();
  json(res, 405, { error: 'Método no permitido.' });
}

// Antes respondia 200 "Backend MOP Cometidos" a cualquier ruta: un escaner veia
// existir todo (p. ej. /.well-known/security.txt). Mismo criterio que interno.js.
function noEncontrado(req, res) {
  req.resume();
  json(res, 404, { error: 'Ruta no encontrada.' });
}

async function manejar(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  const url = new URL(req.url, 'http://localhost');
  try {
    if (await despachar(RUTAS_ABIERTAS, req, res, { url })) return;

    const sesion = url.pathname.startsWith('/api/') ? await auth.sesionDeRequest(req) : null;
    if (url.pathname.startsWith('/api/') && !sesion) {
      req.resume();
      return json(res, 401, { error: 'Sesión inválida o expirada. Vuelve a iniciar sesión.' });
    }
    if (await despachar(RUTAS_CON_SESION, req, res, { url, sesion })) return;
    noEncontrado(req, res);
  } catch (err) {
    console.error(`Error en ${req.method} ${url.pathname}:`, err);
    if (!res.headersSent) json(res, 500, { error: 'Error interno del servidor.' });
  }
}

module.exports = { manejar };
