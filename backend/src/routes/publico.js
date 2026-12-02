// Puerto publico (3000, expuesto como api.<dominio> via Cloudflare Tunnel).
// Todo /api/* exige sesion salvo el login, los pasos del MFA (con su desafio) y
// los enlaces enviados por correo; el rol se exige por ruta.
const { ROLES_CARGA, ROLES_BUSQUEDA } = require('../config');
const { json, despachar } = require('../http/respuesta');
const { setCors } = require('../middleware/cors');
const { soloRoles } = require('../middleware/roles');
const { ambienteDe } = require('../middleware/ambiente');
const auth = require('../services/auth.service');
const authCtrl = require('../controllers/auth.controller');
const chatCtrl = require('../controllers/chat.controller');
const cometidosCtrl = require('../controllers/cometidos.controller');
const enlacesCtrl = require('../controllers/enlaces.controller');
const ejecucionesCtrl = require('../controllers/ejecuciones.controller');
const kpisCtrl = require('../controllers/kpis.controller');
const reportesCtrl = require('../controllers/reportes.controller');
const mfaCtrl = require('../controllers/mfa.controller');
const usuariosCtrl = require('../controllers/usuarios.controller');
const parametrosCtrl = require('../controllers/parametros.controller');

const SIN_ROL_CARGA = 'Tu rol no permite subir cometidos.';
const SIN_ROL_ADMIN = 'Solo un administrador puede gestionar usuarios.';
const SIN_ROL_BUSQUEDA = 'Tu rol solo permite ver tus propios cometidos.';
const soloCarga = (h) => soloRoles(ROLES_CARGA, SIN_ROL_CARGA, h);
const soloAdmin = (h) => soloRoles(['Administrador'], SIN_ROL_ADMIN, h);
const soloBusqueda = (h) => soloRoles(ROLES_BUSQUEDA, SIN_ROL_BUSQUEDA, h);
const SIN_ROL_PARAMETROS = 'Solo un administrador puede gestionar los parámetros.';
const soloAdminParametros = (h) => soloRoles(['Administrador'], SIN_ROL_PARAMETROS, h);
const soloAdminReporte = (h) => soloRoles(['Administrador'], 'Solo un administrador puede enviar el reporte.', h);

// Rutas que no requieren sesion.
const RUTAS_ABIERTAS = [
  { ruta: /^\/health$/, handler: (req, res) => json(res, 200, { status: 'ok' }) },
  { metodo: 'POST', ruta: /^\/api\/login$/, handler: authCtrl.login },
  // El token del enlace hace de credencial (de un solo uso, limite por IP).
  { metodo: 'POST', ruta: /^\/api\/enlace\/consultar$/, handler: enlacesCtrl.consultar },
  { metodo: 'POST', ruta: /^\/api\/enlace\/verificar$/, handler: enlacesCtrl.verificar },
  { metodo: 'POST', ruta: /^\/api\/enlace\/usar$/, handler: enlacesCtrl.usar },
  // "¿Olvidaste tu contraseña?": responde igual exista o no el correo (limite por IP).
  { metodo: 'POST', ruta: /^\/api\/recuperar$/, handler: enlacesCtrl.recuperar },
  // Segundo paso del login: el desafio (token de 5 min, solo para esto) hace de credencial.
  { metodo: 'POST', ruta: /^\/api\/mfa\/verificar$/, handler: mfaCtrl.verificar },
  { metodo: 'POST', ruta: /^\/api\/mfa\/enrolar$/, handler: mfaCtrl.enrolar },
  { metodo: 'POST', ruta: /^\/api\/mfa\/activar$/, handler: mfaCtrl.activar },
];

// Rutas con sesion (ctx.sesion = { id, email, rol, rut }; ctx.ambiente = 'produccion'
// o 'qa', ver middleware/ambiente.js).
// KPIs y ejecuciones traen nombres, RUT y montos de otras personas: Consulta no
// los ve (solo /api/mis-cometidos).
const RUTAS_CON_SESION = [
  // El chatbot responde el estado de cualquier N° de cometido (con el nombre):
  // Consulta no lo usa, ya tiene "Mis cometidos".
  { metodo: 'POST', ruta: /^\/api\/chat$/, handler: soloBusqueda(chatCtrl.proxyChat) },
  { metodo: 'POST', ruta: /^\/api\/subir-cometidos$/, handler: soloCarga(cometidosCtrl.subir) },
  { metodo: 'POST', ruta: /^\/api\/cometidos\/validar$/, handler: soloCarga(cometidosCtrl.validar) },
  { metodo: 'GET', ruta: /^\/api\/mis-cometidos$/, handler: cometidosCtrl.mios },
  // "Mi cuenta": cualquier rol, sobre su propio usuario.
  { metodo: 'GET', ruta: /^\/api\/cuenta$/, handler: mfaCtrl.cuenta },
  { metodo: 'POST', ruta: /^\/api\/cuenta\/mfa\/enrolar$/, handler: mfaCtrl.enrolarCuenta },
  { metodo: 'POST', ruta: /^\/api\/cuenta\/mfa\/activar$/, handler: mfaCtrl.activarCuenta },
  { metodo: 'POST', ruta: /^\/api\/cuenta\/mfa\/codigos$/, handler: mfaCtrl.regenerarCodigos },
  { metodo: 'POST', ruta: /^\/api\/cuenta\/mfa\/desactivar$/, handler: mfaCtrl.desactivarCuenta },
  { metodo: 'GET', ruta: /^\/api\/cometidos$/, handler: soloBusqueda(cometidosCtrl.buscar) },
  { metodo: 'GET', ruta: /^\/api\/kpis$/, handler: soloBusqueda(kpisCtrl.obtener) },
  { metodo: 'GET', ruta: /^\/api\/reportes$/, handler: soloBusqueda(reportesCtrl.listar) },
  { metodo: 'GET', ruta: /^\/api\/reportes\/([a-z]+)\/([^/]+)$/, handler: soloBusqueda(reportesCtrl.detalle) },
  // Manda un correo a los destinatarios del reporte: solo Administrador.
  { metodo: 'POST', ruta: /^\/api\/reportes\/enviar$/, handler: soloAdminReporte(reportesCtrl.enviar) },
  { metodo: 'GET', ruta: /^\/api\/ejecuciones\/(\d+)$/, handler: soloCarga(ejecucionesCtrl.obtener) },
  // Cola de cargas (pagina de subida) y quitar una carga que aun no empieza.
  { metodo: 'GET', ruta: /^\/api\/cola$/, handler: soloCarga(ejecucionesCtrl.cola) },
  { metodo: 'DELETE', ruta: /^\/api\/ejecuciones\/(\d+)$/, handler: soloCarga(ejecucionesCtrl.cancelar) },
  { metodo: 'GET', ruta: /^\/api\/roles$/, handler: soloAdmin(usuariosCtrl.listarRoles) },
  { metodo: 'GET', ruta: /^\/api\/usuarios$/, handler: soloAdmin(usuariosCtrl.listar) },
  { metodo: 'POST', ruta: /^\/api\/usuarios$/, handler: soloAdmin(usuariosCtrl.crear) },
  { metodo: 'PUT', ruta: /^\/api\/usuarios\/(\d+)$/, handler: soloAdmin(usuariosCtrl.actualizar) },
  { metodo: 'POST', ruta: /^\/api\/usuarios\/(\d+)\/enlace$/, handler: soloAdmin(usuariosCtrl.enviarEnlace) },
  { metodo: 'POST', ruta: /^\/api\/usuarios\/(\d+)\/restablecer-mfa$/, handler: soloAdmin(mfaCtrl.restablecer) },
  // Cualquier otro metodo sobre usuarios/roles: 403 si no es admin, 405 si lo es.
  { ruta: /^\/api\/(usuarios(\/\d+(\/(enlace|restablecer-mfa))?)?|roles)$/, handler: soloAdmin(metodoNoPermitido) },
  { metodo: 'GET', ruta: /^\/api\/parametros$/, handler: soloAdminParametros(parametrosCtrl.listar) },
  { metodo: 'POST', ruta: /^\/api\/parametros$/, handler: soloAdminParametros(parametrosCtrl.crear) },
  { metodo: 'PUT', ruta: /^\/api\/parametros\/(\d+)$/, handler: soloAdminParametros(parametrosCtrl.actualizar) },
  { metodo: 'DELETE', ruta: /^\/api\/parametros\/(\d+)$/, handler: soloAdminParametros(parametrosCtrl.eliminar) },
  { ruta: /^\/api\/parametros(\/\d+)?$/, handler: soloAdminParametros(metodoNoPermitido) },
];

function metodoNoPermitido(req, res) {
  req.resume();
  json(res, 405, { error: 'Método no permitido.' });
}

// 404 explicito: con un 200 generico un escaner ve existir cualquier ruta
// (p. ej. /.well-known/security.txt). Mismo criterio que interno.js.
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
    if (await despachar(RUTAS_CON_SESION, req, res, { url, sesion, ambiente: ambienteDe(req, sesion) })) return;
    noEncontrado(req, res);
  } catch (err) {
    console.error(`Error en ${req.method} ${url.pathname}:`, err);
    if (!res.headersSent) json(res, 500, { error: 'Error interno del servidor.' });
  }
}

module.exports = { manejar };
