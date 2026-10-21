// Autenticacion (EP-04): usuarios y roles en PostgreSQL (tablas `usuarios` y
// `roles`, creadas en server.js), claves con bcryptjs y token JWT HS256
// firmado con JWT_SECRET (JWT implementado con `crypto`, sin libreria).
//
// Contrato hacia el frontend: POST /api/login {usuario, clave} -> { token },
// donde `usuario` es el correo; luego header `Authorization: Bearer <token>`.
//
// Primer administrador: si la tabla `usuarios` esta vacia al arrancar, se crea
// con ADMIN_EMAIL + ADMIN_PASSWORD_HASH (hash generado con
// node scripts/hash-password.js). Despues se administra desde /api/usuarios.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { normalizar } = require('./password-policy');

const TOKEN_TTL_S = 8 * 60 * 60; // una jornada laboral
const BCRYPT_COSTO = 10;
const MAX_FALLOS_IP = 10;
const VENTANA_FALLOS_MS = 15 * 60 * 1000;
const MAX_FALLOS_CUENTA = 3;
const BLOQUEO_CUENTA = '15 minutes';

const SECRET = process.env.JWT_SECRET || '';
const BCRYPT_RE = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

// Hash de relleno: se compara contra el aunque el correo no exista, para que
// el tiempo de respuesta no revele que usuarios son validos.
const HASH_RELLENO = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), BCRYPT_COSTO);

let pool = null;

function init(poolPg) {
  pool = poolPg;
}

function hashClave(clave) {
  return bcrypt.hash(normalizar(clave), BCRYPT_COSTO);
}

// Sin secreto fuerte el login queda cerrado (nunca abierto).
function configurado() {
  return SECRET.length >= 32 && pool !== null;
}

function estadoConfiguracion() {
  if (SECRET.length < 32) return 'JWT_SECRET ausente o con menos de 32 caracteres';
  return 'usuarios en PostgreSQL';
}

// Se llama al arrancar, despues de crear el esquema.
async function crearAdminInicial() {
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM usuarios');
  if (rows[0].n > 0) return;

  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const hash = process.env.ADMIN_PASSWORD_HASH || '';
  if (!email || !BCRYPT_RE.test(hash)) {
    console.error('Auth: no hay usuarios y faltan ADMIN_EMAIL / ADMIN_PASSWORD_HASH validos -> nadie puede iniciar sesion.');
    return;
  }
  await pool.query(
    `INSERT INTO usuarios (rol_id, nombre, email, password_hash)
     SELECT id, 'Administrador', $1, $2 FROM roles WHERE nombre = 'Administrador'`,
    [email, hash]
  );
  console.log(`Auth: administrador inicial creado (${email}).`);
}

// --- JWT HS256 -------------------------------------------------------------

function firmar(datos) {
  return crypto.createHmac('sha256', SECRET).update(datos).digest('base64url');
}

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
    if (!Number.isInteger(datos.sub) || !datos.exp || datos.exp * 1000 <= Date.now()) return null;
    return datos;
  } catch {
    return null;
  }
}

// Devuelve { id, email, rol } o null. Consulta la BD en cada request: desactivar
// a un usuario o cambiarle el rol rige de inmediato, sin esperar que venza el token.
async function sesionDeRequest(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  const datos = m && verificarToken(m[1]);
  if (!datos) return null;
  const { rows } = await pool.query(
    `SELECT u.id, u.email, r.nombre AS rol FROM usuarios u JOIN roles r ON r.id = u.rol_id
     WHERE u.id = $1 AND u.activo`,
    [datos.sub]
  );
  return rows[0] || null;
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

function bloqueada(ip) {
  const f = fallos.get(ip);
  if (!f) return false;
  if (Date.now() - f.desde > VENTANA_FALLOS_MS) { fallos.delete(ip); return false; }
  return f.n >= MAX_FALLOS_IP;
}

function registrarFallo(ip) {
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
  if (bloqueada(ip)) return RESPUESTA_BLOQUEO;

  const email = String(usuario || '').trim().toLowerCase().slice(0, 254);
  const { rows } = await pool.query(
    `SELECT u.id, u.nombre, u.email, u.password_hash, u.activo,
            u.bloqueado_hasta > now() AS bloqueado, r.nombre AS rol
     FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.email = $1`,
    [email]
  );
  const u = rows[0];
  if (u && u.bloqueado) return RESPUESTA_BLOQUEO;

  const ok = await bcrypt.compare(normalizar(clave), u ? u.password_hash : HASH_RELLENO);
  if (!u || !ok) {
    registrarFallo(ip);
    if (u) {
      // Al llegar al maximo se bloquea la cuenta y el contador parte de cero.
      await pool.query(
        `UPDATE usuarios SET
           bloqueado_hasta   = CASE WHEN intentos_fallidos + 1 >= $2 THEN now() + $3::interval ELSE bloqueado_hasta END,
           intentos_fallidos = CASE WHEN intentos_fallidos + 1 >= $2 THEN 0 ELSE intentos_fallidos + 1 END
         WHERE id = $1`,
        [u.id, MAX_FALLOS_CUENTA, BLOQUEO_CUENTA]
      );
    }
    console.warn(`Login fallido para "${email.slice(0, 60)}" desde ${ip}`);
    return RESPUESTA_INVALIDA;
  }
  // La clave es correcta: recien aqui se puede decir que la cuenta esta desactivada.
  if (!u.activo) return { status: 403, body: { error: 'Tu usuario está desactivado. Contacta a un administrador.' } };

  fallos.delete(ip);
  await pool.query(
    'UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_acceso = now() WHERE id = $1',
    [u.id]
  );
  return { status: 200, body: { usuario: u.email, nombre: u.nombre, rol: u.rol, ...emitirToken(u) } };
}

module.exports = {
  init, configurado, estadoConfiguracion, crearAdminInicial, hashClave, iniciarSesion, sesionDeRequest, tieneRol,
};
