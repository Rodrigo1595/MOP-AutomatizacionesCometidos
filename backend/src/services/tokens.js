// Tokens firmados con JWT_SECRET (HS256, implementado con `crypto`, sin libreria):
//  - sesion: 8 h, `Authorization: Bearer` en todo /api/*.
//  - desafio del MFA: 5 min, solo para /api/mfa/* entre la clave y el codigo.
//  - permiso de recuperacion: 10 min, prueba que en la pagina del enlace de
//    "olvide mi contraseña" ya se paso el segundo factor (uso 'recuperacion').
// Sin bcrypt ni base de datos: este modulo se prueba sin dependencias (la CI corre
// `npm test` sin `npm install`).
const crypto = require('crypto');

const SECRET = process.env.JWT_SECRET || '';
const TOKEN_TTL_S = 8 * 60 * 60; // una jornada laboral
const DESAFIO_TTL_S = 5 * 60; // tiempo para escribir el codigo (o enrolarse) tras la clave

// Sin secreto fuerte el login queda cerrado (nunca abierto).
function configurado() {
  return SECRET.length >= 32;
}

// --- JWT HS256 -------------------------------------------------------------

function firmar(datos) {
  return crypto.createHmac('sha256', SECRET).update(datos).digest('base64url');
}

// El desafio del MFA se firma con una clave derivada distinta: aunque algun dia
// falle la revision de `uso`, un desafio nunca verifica como token de sesion.
const SECRET_DESAFIO = crypto.createHmac('sha256', SECRET).update('simple-cometidos:mfa-desafio').digest();
function firmarDesafio(datos) {
  return crypto.createHmac('sha256', SECRET_DESAFIO).update(datos).digest('base64url');
}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

// Token corto que solo autoriza un paso concreto (`uso`) de este usuario: los pasos
// del MFA en el login ('mfa') o definir la clave en la recuperacion ('recuperacion').
// `extra` va en el payload (p. ej. el enlace y el factor usado).
function emitirDesafio(usuario, { uso = 'mfa', ttl = DESAFIO_TTL_S, extra = {} } = {}) {
  const ahora = Math.floor(Date.now() / 1000);
  const header = b64({ alg: 'HS256', typ: 'JWT' });
  const payload = b64({ ...extra, sub: usuario.id, uso, iat: ahora, exp: ahora + ttl });
  return `${header}.${payload}.${firmarDesafio(`${header}.${payload}`)}`;
}

// Devuelve el payload ({ sub, iat, ... }) si es un desafio vigente de ese `uso`, o null.
function verificarDesafio(token, uso = 'mfa') {
  if (!configurado() || typeof token !== 'string' || token.length > 1000) return null;
  const [header, payload, firma, ...resto] = token.split('.');
  if (!header || !payload || !firma || resto.length) return null;
  const esperada = Buffer.from(firmarDesafio(`${header}.${payload}`));
  const recibida = Buffer.from(firma);
  if (recibida.length !== esperada.length || !crypto.timingSafeEqual(recibida, esperada)) return null;
  try {
    const datos = JSON.parse(Buffer.from(payload, 'base64url'));
    if (datos.uso !== uso || !Number.isInteger(datos.sub) || !Number.isInteger(datos.iat)) return null;
    if (!datos.exp || datos.exp * 1000 <= Date.now()) return null;
    return datos;
  } catch {
    return null;
  }
}

// Un token emitido antes de un cambio de clave/correo, desactivacion o
// restablecimiento del MFA ya no sirve. `iat` va en segundos: se rechaza tambien
// el mismo segundo del cambio.
const emitidoAntesDe = (iat, desde) => Boolean(desde) && !(Number.isInteger(iat) && iat > Math.floor(desde.getTime() / 1000));

function emitirToken(usuario) {
  const ahora = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    sub: usuario.id, email: usuario.email, rol: usuario.rol, iat: ahora, exp: ahora + TOKEN_TTL_S,
  })).toString('base64url');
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
    if (datos.uso !== undefined) return null; // un desafio del MFA no es una sesion
    if (!Number.isInteger(datos.sub) || !datos.exp || datos.exp * 1000 <= Date.now()) return null;
    return datos;
  } catch {
    return null;
  }
}

module.exports = { configurado, emitirToken, verificarToken, emitirDesafio, verificarDesafio, emitidoAntesDe };
