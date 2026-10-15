// Autenticacion minima (EP-04 acotado): login contra usuarios definidos en
// la variable de entorno AUTH_USERS y token JWT HS256 firmado con JWT_SECRET.
// Solo usa `crypto` de Node (sin bcrypt nativo ni librerias JWT).
//
// Es un puente hasta que EP-04 tenga usuarios en BD / IdP: el contrato hacia
// el frontend (POST /api/login -> { token }, header `Authorization: Bearer`)
// puede mantenerse al cambiar lo de adentro.
//
// Formato de AUTH_USERS: "usuario:salt:hash,usuario2:salt:hash" (hex, scrypt).
// Generar cada entrada con: node scripts/hash-password.js <usuario> (pide la clave)
const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

const TOKEN_TTL_S = 8 * 60 * 60; // una jornada laboral
const KEY_LEN = 64;
const MAX_FALLOS = 10;
const VENTANA_FALLOS_MS = 15 * 60 * 1000;

const SECRET = process.env.JWT_SECRET || '';
const USUARIOS = parsearUsuarios(process.env.AUTH_USERS || '');

// Hash de relleno: se compara contra el aunque el usuario no exista, para que
// el tiempo de respuesta no revele que usuarios son validos.
const HASH_RELLENO = { salt: crypto.randomBytes(16), hash: crypto.randomBytes(KEY_LEN) };

function parsearUsuarios(valor) {
  const usuarios = new Map();
  for (const entrada of valor.split(',').map((e) => e.trim()).filter(Boolean)) {
    const [usuario, salt, hash] = entrada.split(':');
    if (!usuario || !/^[0-9a-f]{32}$/i.test(salt || '') || !/^[0-9a-f]{128}$/i.test(hash || '')) {
      console.error(`AUTH_USERS: entrada invalida para "${usuario || '?'}", se ignora.`);
      continue;
    }
    usuarios.set(usuario.toLowerCase(), { salt: Buffer.from(salt, 'hex'), hash: Buffer.from(hash, 'hex') });
  }
  return usuarios;
}

async function hashClave(clave, salt = crypto.randomBytes(16)) {
  return { salt, hash: await scrypt(clave, salt, KEY_LEN) };
}

// Sin secreto fuerte o sin usuarios, el login queda cerrado (nunca abierto).
function configurado() {
  return SECRET.length >= 32 && USUARIOS.size > 0;
}

function estadoConfiguracion() {
  if (SECRET.length < 32) return 'JWT_SECRET ausente o con menos de 32 caracteres';
  if (USUARIOS.size === 0) return 'AUTH_USERS sin usuarios validos';
  return `${USUARIOS.size} usuario(s) configurado(s)`;
}

// --- JWT HS256 -------------------------------------------------------------

function firmar(datos) {
  return crypto.createHmac('sha256', SECRET).update(datos).digest('base64url');
}

function emitirToken(usuario) {
  const ahora = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: usuario, iat: ahora, exp: ahora + TOKEN_TTL_S })).toString('base64url');
  return { token: `${header}.${payload}.${firmar(`${header}.${payload}`)}`, expira: (ahora + TOKEN_TTL_S) * 1000 };
}

function verificarToken(token) {
  if (!configurado() || typeof token !== 'string') return null;
  const partes = token.split('.');
  if (partes.length !== 3) return null;
  const [header, payload, firma] = partes;

  const esperada = Buffer.from(firmar(`${header}.${payload}`));
  const recibida = Buffer.from(firma);
  if (recibida.length !== esperada.length || !crypto.timingSafeEqual(recibida, esperada)) return null;

  try {
    if (JSON.parse(Buffer.from(header, 'base64url')).alg !== 'HS256') return null;
    const datos = JSON.parse(Buffer.from(payload, 'base64url'));
    if (!datos.sub || !datos.exp || datos.exp * 1000 <= Date.now()) return null;
    if (!USUARIOS.has(datos.sub)) return null; // usuario sacado de AUTH_USERS
    return datos;
  } catch {
    return null;
  }
}

function sesionDeRequest(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  return m ? verificarToken(m[1]) : null;
}

// --- Limite de intentos fallidos por IP ------------------------------------

const fallos = new Map(); // ip -> { n, desde }

function ipDe(req) {
  // El backend solo escucha en 127.0.0.1 y le llega trafico via Cloudflare Tunnel.
  return req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'desconocida';
}

function bloqueada(ip) {
  const f = fallos.get(ip);
  if (!f) return false;
  if (Date.now() - f.desde > VENTANA_FALLOS_MS) { fallos.delete(ip); return false; }
  return f.n >= MAX_FALLOS;
}

function registrarFallo(ip) {
  if (fallos.size > 10000) fallos.clear(); // tope de memoria ante muchas IPs
  const f = fallos.get(ip);
  if (!f || Date.now() - f.desde > VENTANA_FALLOS_MS) fallos.set(ip, { n: 1, desde: Date.now() });
  else f.n++;
}

// Devuelve { status, body } listo para responder.
async function iniciarSesion(req, usuario, clave) {
  if (!configurado()) return { status: 503, body: { error: 'El inicio de sesión no está configurado en el servidor.' } };

  const ip = ipDe(req);
  if (bloqueada(ip)) return { status: 429, body: { error: 'Demasiados intentos fallidos. Espera 15 minutos e intenta de nuevo.' } };

  const nombre = String(usuario || '').trim().toLowerCase();
  const registro = USUARIOS.get(nombre) || HASH_RELLENO;
  const { hash } = await hashClave(String(clave || ''), registro.salt);
  const ok = USUARIOS.has(nombre) && crypto.timingSafeEqual(hash, registro.hash);

  if (!ok) {
    registrarFallo(ip);
    console.warn(`Login fallido para "${nombre.slice(0, 60)}" desde ${ip}`);
    return { status: 401, body: { error: 'Usuario o contraseña incorrectos.' } };
  }
  fallos.delete(ip);
  return { status: 200, body: { usuario: nombre, ...emitirToken(nombre) } };
}

module.exports = { configurado, estadoConfiguracion, hashClave, iniciarSesion, sesionDeRequest };
