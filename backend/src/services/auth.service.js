// Autenticacion (EP-04): usuarios y roles en PostgreSQL (tablas `usuarios` y
// `roles`, ver prisma/schema.prisma y models/usuario.model.js), claves con bcryptjs y token JWT HS256
// firmado con JWT_SECRET (JWT implementado con `crypto`, sin libreria).
//
// Contrato hacia el frontend: POST /api/login {usuario, clave} -> { token },
// donde `usuario` es el correo; luego header `Authorization: Bearer <token>`.
// Con MFA (services/mfa.service.js) el login responde { mfa, desafio }: un token
// de 5 min que solo sirve para /api/mfa/*, y la sesion se entrega tras el codigo.
//
// Primer administrador: si la tabla `usuarios` esta vacia al arrancar, se crea
// con ADMIN_EMAIL + ADMIN_PASSWORD_HASH (hash generado con
// node scripts/hash-password.js). Despues se administra desde /api/usuarios.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { normalizar } = require('./password-policy');
const mfaCripto = require('./mfa-cripto');
// Tokens JWT de sesion y desafios del MFA (sin bcrypt ni BD: se prueban sin dependencias).
const {
  configurado, emitirToken, verificarToken, emitirDesafio, verificarDesafio, emitidoAntesDe,
} = require('./tokens');
const usuarios = require('../models/usuario.model');
const { MFA_OBLIGATORIO } = require('../config');

const BCRYPT_COSTO = 10;
const MAX_FALLOS_IP = 10;
const VENTANA_FALLOS_MS = 15 * 60 * 1000;
const MAX_FALLOS_CUENTA = 3;
const BLOQUEO_CUENTA = '15 minutes';

const BCRYPT_RE = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

// Hash de relleno: se compara contra el aunque el correo no exista, para que
// el tiempo de respuesta no revele que usuarios son validos.
const HASH_RELLENO = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), BCRYPT_COSTO);

function hashClave(clave) {
  return bcrypt.hash(normalizar(clave), BCRYPT_COSTO);
}


function estadoConfiguracion() {
  if (!configurado()) return 'JWT_SECRET ausente o con menos de 32 caracteres';
  return 'usuarios en PostgreSQL';
}

// Se llama al arrancar, despues de crear el esquema.
async function crearAdminInicial() {
  if ((await usuarios.contar()) > 0) return;

  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const hash = process.env.ADMIN_PASSWORD_HASH || '';
  if (!email || !BCRYPT_RE.test(hash)) {
    console.error('Auth: no hay usuarios y faltan ADMIN_EMAIL / ADMIN_PASSWORD_HASH validos -> nadie puede iniciar sesion.');
    return;
  }
  await usuarios.crearAdministrador(email, hash);
  console.log(`Auth: administrador inicial creado (${email}).`);
}

// Devuelve { id, email, rol } o null. Consulta la BD en cada request: desactivar
// a un usuario, cambiarle el rol, el correo o la clave rige de inmediato, sin
// esperar que venza el token (ver `sesiones_desde`).
async function sesionDeRequest(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  const datos = m && verificarToken(m[1]);
  if (!datos) return null;
  const u = await usuarios.activoPorId(datos.sub);
  if (!u) return null;
  // Token emitido antes de un cambio de clave/correo, una desactivacion o un
  // restablecimiento del MFA: ya no sirve (mas vale pedir un login de nuevo que
  // dejar viva una sesion anterior al cambio).
  if (emitidoAntesDe(datos.iat, u.sesiones_desde)) return null;
  return { id: u.id, email: u.email, rol: u.rol, rut: u.rut };
}

function tieneRol(sesion, ...roles) {
  return Boolean(sesion) && roles.includes(sesion.rol);
}

// --- Limite de intentos fallidos por IP ------------------------------------
// Complementa el bloqueo por cuenta: frena tambien a quien prueba muchos
// correos distintos (que no existen en la BD).

const fallos = new Map(); // ip -> { n, desde }

function ipDe(req) {
  // El backend solo escucha en 127.0.0.1 y le llega trafico via Cloudflare Tunnel.
  return req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'desconocida';
}

function ipBloqueada(ip) {
  const f = fallos.get(ip);
  if (!f) return false;
  if (Date.now() - f.desde > VENTANA_FALLOS_MS) { fallos.delete(ip); return false; }
  return f.n >= MAX_FALLOS_IP;
}

function registrarFalloIp(ip) {
  if (fallos.size > 10000) fallos.clear(); // tope de memoria ante muchas IPs
  const f = fallos.get(ip);
  if (!f || Date.now() - f.desde > VENTANA_FALLOS_MS) fallos.set(ip, { n: 1, desde: Date.now() });
  else f.n++;
}

const RESPUESTA_BLOQUEO = { status: 429, body: { error: 'Demasiados intentos fallidos. Espera 15 minutos e intenta de nuevo.' } };
const RESPUESTA_INVALIDA = { status: 401, body: { error: 'Correo o contraseña incorrectos.' } };

// Devuelve { status, body } listo para responder.
async function iniciarSesion(req, usuario, clave) {
  if (!configurado()) return { status: 503, body: { error: 'El inicio de sesión no está configurado en el servidor.' } };

  const ip = ipDe(req);
  if (ipBloqueada(ip)) return RESPUESTA_BLOQUEO;

  const email = String(usuario || '').trim().toLowerCase().slice(0, 254);
  const u = await usuarios.paraLogin(email);
  if (u && u.bloqueado) return RESPUESTA_BLOQUEO;

  // Sin clave definida (invitacion pendiente) tambien se compara contra el relleno:
  // el tiempo de respuesta es el mismo y el resultado siempre es "incorrecto".
  const ok = await bcrypt.compare(normalizar(clave), (u && u.password_hash) || HASH_RELLENO);
  if (!u || !u.password_hash || !ok) {
    registrarFalloIp(ip);
    if (u) await usuarios.registrarFallo(u.id, MAX_FALLOS_CUENTA, BLOQUEO_CUENTA);
    console.warn(`Login fallido para "${email.slice(0, 60)}" desde ${ip}`);
    return RESPUESTA_INVALIDA;
  }
  // La clave es correcta: recien aqui se puede decir que la cuenta esta desactivada.
  if (!u.activo) return { status: 403, body: { error: 'Tu usuario está desactivado. Contacta a un administrador.' } };
  if (!u.verificado) {
    return { status: 403, body: { error: 'Tu correo no está verificado. Usa el enlace que te enviamos o pide uno nuevo al administrador.' } };
  }

  // MFA: obligatorio para todos (MFA_OBLIGATORIO) o porque la persona lo activo.
  // Falla cerrado si falta MFA_ENC_KEY. El contador de fallos NO se reinicia aqui:
  // si no, con la clave se podria reiniciar el bloqueo entre intentos de codigo.
  if (MFA_OBLIGATORIO || u.mfa_activo) {
    if (!mfaCripto.configurado()) return { status: 503, body: { error: 'El segundo factor (MFA) no está configurado en el servidor.' } };
    return { status: 200, body: { mfa: u.mfa_activo ? 'codigo' : 'enrolar', desafio: emitirDesafio(u) } };
  }
  return { status: 200, body: await sesionPara(req, u) };
}

// Cuerpo de una sesion nueva (login completo): limpia los fallos de la cuenta y de
// la IP. `u` = { id, email, nombre, rol }.
async function sesionPara(req, u) {
  fallos.delete(ipDe(req));
  await usuarios.registrarAcceso(u.id);
  return { usuario: u.email, nombre: u.nombre, rol: u.rol, ...emitirToken(u) };
}

// Codigo del MFA equivocado: cuenta para el bloqueo de la cuenta y de la IP, igual que una clave mala.
async function registrarFalloCodigo(req, usuarioId) {
  registrarFalloIp(ipDe(req));
  await usuarios.registrarFallo(usuarioId, MAX_FALLOS_CUENTA, BLOQUEO_CUENTA);
}

module.exports = {
  configurado, estadoConfiguracion, crearAdminInicial, hashClave, iniciarSesion, sesionDeRequest, tieneRol,
  // MFA (mfa.service): desafio entre la clave y el codigo, y la sesion final.
  verificarDesafio, emitidoAntesDe, sesionPara, registrarFalloCodigo,
  // Limite por IP, compartido con las rutas publicas de enlaces (enlaces.service).
  ipDe, ipBloqueada, registrarFalloIp, RESPUESTA_BLOQUEO,
};
