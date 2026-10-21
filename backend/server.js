// Backend minimo del sistema de Cometidos (EP-04).
// Hace estas cosas, sin framework, y todo /api/* exige sesion (auth.js):
//   1. Valida la carga de cometidos (celdas de la plantilla .xlsx que el
//      navegador lee y manda como JSON, ver validar-cometidos.js) y la reenvia
//      ya limpia a n8n por la red interna (el navegador NO llama a n8n:
//      n8n.<dominio> esta detras de un Managed Challenge de Cloudflare).
//   2. Recibe de n8n (puerto interno 3002, NO publicado) el resultado de cada
//      ejecucion y lo guarda en PostgreSQL.
//   3. Entrega los cometidos para el dashboard de KPIs (GET /api/kpis).
//   4. Responde GET /api/cometidos/:id al chatbot por el puerto interno
//      (contrato en docs/chatbot-api.md), primero desde la BD y luego mock.
//   5. Administra usuarios y roles (/api/usuarios, /api/roles, solo Administrador).
const http = require('http');
const { Pool } = require('pg');
const auth = require('./auth');
const { validarClave } = require('./password-policy');
const { normalizarRut } = require('./rut');
const { validarCarga } = require('./validar-cometidos');

const PORT = process.env.PORT || 3000;
const INTERNAL_PORT = process.env.INTERNAL_PORT || 3002;
const CHATBOT_URL = process.env.CHATBOT_URL || 'http://chatbot:3001';
const N8N_WEBHOOK_URL = process.env.N8N_WEBHOOK_URL || 'http://vpn-connector:5678/webhook/subir-cometidos';
// La carga llega como JSON de celdas (200 filas x 14 columnas caben de sobra).
const MAX_CARGA_BYTES = 512 * 1024;
const ROLES_CARGA = ['Administrador', 'Analista RRHH'];
// El RPA usa un solo navegador: una carga a la vez. Pasado este tiempo sin que
// n8n informe el resultado, la ejecucion se da por colgada y no bloquea.
const CARGA_COLGADA = '20 minutes';

// El frontend (app.simple-cometidos-mop.cl) y el backend (api.) son
// subdominios distintos -> origenes distintos para CORS. Se permite la
// lista explicita, nunca '*', por ser un sistema de gobierno.
const ALLOWED_ORIGINS = [
  'https://app.simple-cometidos-mop.cl',
  'http://localhost:8080',
  'http://127.0.0.1:8080',
];

// Mock heredado de EP-08: sigue respondiendo estos 3 IDs si no estan en la BD.
const COMETIDOS_MOCK = {
  '123': { id: '123', estado: 'en_revision', fecha_actualizacion: '2026-10-01', solicitante: 'Juan Pérez' },
  '456': { id: '456', estado: 'aprobado', fecha_actualizacion: '2026-09-28', solicitante: 'María González' },
  '789': { id: '789', estado: 'rechazado', fecha_actualizacion: '2026-09-20', solicitante: 'Pedro Soto' },
};

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  // Si DB_NAME/DB_USER vienen vacios, el contenedor postgres usa sus defaults ('postgres').
  database: process.env.DB_NAME || 'postgres',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD,
  max: 5,
});
pool.on('error', (err) => console.error('Error en el pool de PostgreSQL:', err.message));
auth.init(pool);

// --- Base de datos -------------------------------------------------------

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS ejecuciones (
    id          SERIAL PRIMARY KEY,
    archivo     TEXT,
    estado      TEXT NOT NULL DEFAULT 'en_proceso',
    creada      TIMESTAMPTZ NOT NULL DEFAULT now(),
    terminada   TIMESTAMPTZ,
    duracion_ms INTEGER,
    error       TEXT
  );
  CREATE TABLE IF NOT EXISTS cometidos (
    id                SERIAL PRIMARY KEY,
    ejecucion_id      INTEGER REFERENCES ejecuciones(id) ON DELETE SET NULL,
    origen            TEXT NOT NULL,
    fecha             TIMESTAMPTZ NOT NULL,
    rut               TEXT,
    solicitante       TEXT,
    unidad            TEXT,
    numero_proceso    TEXT,
    numero_cometido   TEXT,
    numero_expediente TEXT,
    estado            TEXT NOT NULL,
    monto             INTEGER,
    min_rrhh          REAL,
    min_ssd           REAL,
    min_firma         REAL,
    min_total         REAL,
    excepcion         TEXT
  );
  CREATE INDEX IF NOT EXISTS cometidos_fecha_idx ON cometidos (fecha);
  CREATE INDEX IF NOT EXISTS cometidos_numero_idx ON cometidos (numero_cometido);

  CREATE TABLE IF NOT EXISTS roles (
    id          SERIAL PRIMARY KEY,
    nombre      VARCHAR(50) NOT NULL UNIQUE,
    descripcion TEXT
  );
  INSERT INTO roles (nombre, descripcion) VALUES
    ('Administrador', 'Acceso total, incluida la administración de usuarios'),
    ('Supervisor',    'Revisa cargas, excepciones y KPIs'),
    ('Analista RRHH', 'Sube archivos de cometidos y revisa su resultado'),
    ('Consulta',      'Solo lectura')
  ON CONFLICT (nombre) DO NOTHING;
  CREATE TABLE IF NOT EXISTS usuarios (
    id                SERIAL PRIMARY KEY,
    rol_id            INTEGER NOT NULL REFERENCES roles(id),
    rut               VARCHAR(12) UNIQUE,
    nombre            VARCHAR(150) NOT NULL,
    email             VARCHAR(254) NOT NULL UNIQUE CHECK (email = lower(email)),
    unidad            VARCHAR(100),
    password_hash     VARCHAR(100) NOT NULL,
    activo            BOOLEAN NOT NULL DEFAULT true,
    intentos_fallidos SMALLINT NOT NULL DEFAULT 0,
    bloqueado_hasta   TIMESTAMPTZ,
    ultimo_acceso     TIMESTAMPTZ,
    creado_en         TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`;

// RNG determinista (mulberry32): el historial de ejemplo es el mismo en cada
// base nueva, y asi la demo es reproducible.
function seededRandom(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TIPOS_EXCEPCION = [
  'Datos del funcionario no coinciden (RRHH)',
  'Centro de costo inválido (SSD)',
  'Monto excede tope de viático',
  'Error de firma digital (Firmador)',
  'Fechas de comisión inconsistentes',
];

// Historial de ejemplo para que el dashboard tenga contexto: las ejecuciones
// reales de n8n se suman a esto y se distinguen por la columna `origen`.
async function sembrarEjemplo() {
  const { rows } = await pool.query("SELECT count(*)::int AS n FROM cometidos WHERE origen = 'ejemplo'");
  if (rows[0].n > 0) return;

  const rnd = seededRandom(20261013);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const unidades = ['Vialidad', 'Obras Hidráulicas', 'Arquitectura', 'Gabinete Ministro', 'Aeropuertos', 'Finanzas'];
  const nombres = ['Juan Pérez', 'María González', 'Pedro Soto', 'Valentina Muñoz', 'Diego Contreras', 'Francisca Núñez', 'Camila Rojas', 'Andrés Vidal'];
  const now = Date.now();

  for (let i = 0; i < 320; i++) {
    // Mas actividad reciente: rnd^1.4 sesga hacia 0 dias de antiguedad.
    const dias = Math.floor(Math.pow(rnd(), 1.4) * 180);
    const r = rnd();
    let estado = 'firmado';
    if (dias < 4 && r < 0.6) estado = 'en_proceso';
    else if (r > 0.97) estado = 'rechazado';
    else if (r > 0.88) estado = 'excepcion';
    else if (r > 0.82) estado = 'en_revision';

    const rrhh = 2 + rnd() * 4, ssd = 3 + rnd() * 6, firma = 1 + rnd() * 3;
    await pool.query(
      `INSERT INTO cometidos (origen, fecha, solicitante, unidad, numero_cometido, estado, monto,
                              min_rrhh, min_ssd, min_firma, min_total, excepcion)
       VALUES ('ejemplo', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        new Date(now - dias * 86400000 - rnd() * 86400000),
        pick(nombres), pick(unidades), String(1000 + i), estado,
        Math.round(40 + rnd() * 460) * 1000,
        rrhh, ssd, firma, rrhh + ssd + firma,
        estado === 'excepcion' || estado === 'rechazado' ? pick(TIPOS_EXCEPCION) : null,
      ]
    );
  }
  console.log('BD: historial de ejemplo sembrado (320 cometidos).');
}

async function iniciarBd() {
  for (let intento = 1; ; intento++) {
    try {
      await pool.query(SCHEMA);
      await sembrarEjemplo();
      await auth.crearAdminInicial();
      console.log('BD lista.');
      return;
    } catch (err) {
      console.error(`BD no disponible (intento ${intento}): ${err.message}`);
      await new Promise((r) => setTimeout(r, Math.min(intento * 2000, 10000)));
    }
  }
}

// --- Utilidades HTTP -----------------------------------------------------

function setCors(req, res) {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function leerJson(req, limite = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > limite) { reject(new Error('Body demasiado grande')); req.destroy(); }
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch (err) { reject(err); }
    });
    req.on('error', reject);
  });
}

// --- Handlers ------------------------------------------------------------

async function login(req, res) {
  let data;
  try { data = await leerJson(req, 4096); } catch { return json(res, 400, { error: 'Solicitud inválida.' }); }
  const { status, body } = await auth.iniciarSesion(req, data.usuario, data.clave);
  json(res, status, body);
}

async function proxyChat(req, res) {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', async () => {
    try {
      const chatbotRes = await fetch(`${CHATBOT_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      res.writeHead(chatbotRes.status, { 'Content-Type': 'application/json' });
      res.end(await chatbotRes.text());
    } catch (err) {
      console.error('Error al reenviar a chatbot:', err);
      json(res, 502, { error: 'El asistente no está disponible, intenta de nuevo.' });
    }
  });
}

async function getCometido(res, id) {
  try {
    const { rows } = await pool.query(
      `SELECT numero_cometido, estado, fecha, solicitante FROM cometidos
       WHERE numero_cometido = $1 ORDER BY origen = 'n8n' DESC, fecha DESC LIMIT 1`,
      [id]
    );
    if (rows[0]) {
      const c = rows[0];
      return json(res, 200, {
        id: c.numero_cometido,
        estado: c.estado,
        fecha_actualizacion: c.fecha.toISOString().slice(0, 10),
        solicitante: c.solicitante,
      });
    }
  } catch (err) {
    console.error('Consulta de cometido fallo, uso el mock:', err.message);
  }
  const mock = COMETIDOS_MOCK[id];
  if (!mock) return json(res, 404, { error: 'Cometido no encontrado' });
  json(res, 200, mock);
}

async function getKpis(res, url) {
  const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 180, 1), 365);
  // Se entregan las filas del periodo (el frontend calcula los indicadores): son
  // pocas centenas y asi el calculo del dashboard queda en un solo lugar.
  const { rows } = await pool.query(
    `SELECT id, origen, fecha, solicitante, unidad, numero_cometido, estado, monto,
            min_rrhh, min_ssd, min_firma, min_total, excepcion
     FROM cometidos WHERE fecha >= now() - ($1 || ' days')::interval
     ORDER BY fecha DESC LIMIT 2000`,
    [String(days * 2)] // doble ventana: periodo actual + anterior (para las variaciones)
  );
  json(res, 200, {
    generado: new Date().toISOString(),
    reales: rows.filter((r) => r.origen === 'n8n').length,
    cometidos: rows,
  });
}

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
async function validarCometidos(req, res) {
  const data = await leerCarga(req, res);
  if (!data) return;
  const { ok, filas, errores, advertencias } = validarCarga(data);
  json(res, 200, { ok, filas: filas.length, errores, advertencias });
}

// POST /api/subir-cometidos?nombre=archivo.xlsx   Body: { encabezados, filas }
// Valida, crea la ejecucion y manda a n8n { ejecucion, filas } ya normalizado.
async function subirCometidos(req, res, url) {
  const data = await leerCarga(req, res);
  if (!data) return;
  const r = validarCarga(data);
  if (!r.ok) return json(res, 400, { error: 'El archivo tiene errores.', errores: r.errores, advertencias: r.advertencias });

  const nombre = (url.searchParams.get('nombre') || 'archivo.xlsx').normalize('NFKC')
    .replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 200);
  let ejecucionId;
  const client = await pool.connect();
  try {
    // Lock + chequeo en la misma transaccion: dos cargas simultaneas no pasan las dos.
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(4201)');
    const enCurso = await client.query(
      `SELECT id FROM ejecuciones WHERE estado = 'en_proceso' AND creada > now() - $1::interval LIMIT 1`,
      [CARGA_COLGADA]
    );
    if (enCurso.rows[0]) {
      await client.query('ROLLBACK');
      return json(res, 409, { error: 'Ya hay una automatización en curso. Espera a que termine.', ejecucionId: enCurso.rows[0].id });
    }
    const { rows } = await client.query('INSERT INTO ejecuciones (archivo) VALUES ($1) RETURNING id', [nombre]);
    await client.query('COMMIT');
    ejecucionId = rows[0].id;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('No se pudo crear la ejecucion:', err.message);
    return json(res, 503, { error: 'Base de datos no disponible.' });
  } finally {
    client.release();
  }

  const falla = async (mensaje, err) => {
    console.error(`Envio a n8n fallo (ejecucion ${ejecucionId}):`, err ? err.message : mensaje);
    await pool.query("UPDATE ejecuciones SET estado = 'error', terminada = now(), error = $2 WHERE id = $1", [ejecucionId, mensaje]).catch(() => {});
    if (!res.headersSent) json(res, 502, { error: 'No se pudo iniciar la automatización en n8n.', ejecucionId });
  };

  const cuerpo = JSON.stringify({ ejecucion: ejecucionId, filas: r.filas });
  const proxyReq = http.request(
    N8N_WEBHOOK_URL,
    { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(cuerpo) }, timeout: 15000 },
    (proxyRes) => {
      proxyRes.resume();
      if (proxyRes.statusCode >= 200 && proxyRes.statusCode < 300) {
        json(res, 202, { ejecucionId, estado: 'en_proceso', filas: r.filas.length, advertencias: r.advertencias });
      } else {
        falla(`n8n respondió ${proxyRes.statusCode} (¿workflow publicado y activo?)`);
      }
    }
  );
  proxyReq.on('timeout', () => proxyReq.destroy(new Error('timeout')));
  proxyReq.on('error', (err) => falla('No se pudo conectar con n8n.', err));
  proxyReq.end(cuerpo);
}

async function getEjecucion(res, id) {
  const ej = await pool.query('SELECT * FROM ejecuciones WHERE id = $1', [id]);
  if (!ej.rows[0]) return json(res, 404, { error: 'Ejecución no encontrada' });
  const filas = await pool.query(
    `SELECT rut, solicitante, numero_proceso, numero_cometido, numero_expediente, estado, excepcion
     FROM cometidos WHERE ejecucion_id = $1 ORDER BY id`,
    [id]
  );
  json(res, 200, { ...ej.rows[0], filas: filas.rows });
}

// POST /internal/ejecuciones/:id/resultado  (solo red interna, puerto 3002)
// Cuerpo: { ok, duracionMs, error?, resultado: <stdout JSON de cometido-completo.js> }
async function guardarResultado(req, res, id) {
  const data = await leerJson(req);
  const r = data.resultado || {};
  const filas = Array.isArray(r.filas) ? r.filas : r.modo === 'single' ? [r] : [];
  const duracionMs = Number(data.duracionMs) || null;
  const minPorFila = duracionMs && filas.length ? duracionMs / 60000 / filas.length : null;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ej = await client.query('SELECT id FROM ejecuciones WHERE id = $1', [id]);
    if (!ej.rows[0]) { await client.query('ROLLBACK'); return json(res, 404, { error: 'Ejecución no encontrada' }); }

    for (const f of filas) {
      await client.query(
        `INSERT INTO cometidos (ejecucion_id, origen, fecha, rut, solicitante, unidad, numero_proceso,
                                numero_cometido, numero_expediente, estado, min_total, excepcion)
         VALUES ($1, 'n8n', now(), $2, $3, 'Vialidad Valparaíso', $4, $5, $6, $7, $8, $9)`,
        [
          id, f.rut || null, f.nombre || null, f.numeroProceso || null, f.numeroCometido || null,
          f.numeroExpediente || null, f.ok ? 'en_firma' : 'excepcion', minPorFila,
          f.ok ? null : (f.error || 'Error no especificado').slice(0, 300),
        ]
      );
    }

    const exitoso = data.ok !== false && filas.length > 0 && filas.every((f) => f.ok);
    const errorGlobal = exitoso ? null : (data.error || r.error || (filas.find((f) => !f.ok) || {}).error || 'La automatización terminó con errores.');
    await client.query(
      'UPDATE ejecuciones SET estado = $2, terminada = now(), duracion_ms = $3, error = $4 WHERE id = $1',
      [id, exitoso ? 'terminada' : 'con_errores', duracionMs, errorGlobal && errorGlobal.slice(0, 500)]
    );
    await client.query('COMMIT');
    json(res, 200, { ok: true, filas: filas.length });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// --- Usuarios (solo Administrador) ---------------------------------------
// Sin borrado fisico: se desactivan, porque otras tablas los van a referenciar.

const COLUMNAS_USUARIO = `u.id, u.rut, u.nombre, u.email, r.nombre AS rol, u.unidad, u.activo,
  coalesce(u.bloqueado_hasta > now(), false) AS bloqueado, u.ultimo_acceso, u.creado_en`;

// Valida y normaliza los campos presentes en `data`. En creacion exige los obligatorios.
// `actual` es el usuario guardado (al editar), para validar la clave contra su
// nombre/correo/RUT aunque no vengan en el body. Devuelve { campos } o { error }.
async function validarUsuario(data, creando, actual = {}) {
  const campos = {};
  if (creando || data.nombre !== undefined) {
    const nombre = String(data.nombre || '').trim();
    if (!nombre || nombre.length > 150) return { error: 'El nombre es obligatorio (máximo 150 caracteres).' };
    campos.nombre = nombre;
  }
  if (creando || data.email !== undefined) {
    const email = String(data.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { error: 'El correo no tiene un formato válido.' };
    campos.email = email;
  }
  // Obligatorio al crear; al editar no se puede borrar (la columna admite NULL
  // solo por el administrador inicial, que se crea desde el .env sin RUT).
  if (creando || data.rut !== undefined) {
    if (data.rut === null || data.rut === undefined || String(data.rut).trim() === '') return { error: 'El RUT es obligatorio.' };
    if (!(campos.rut = normalizarRut(data.rut))) return { error: 'El RUT no es válido (revisa el dígito verificador).' };
  }
  if (data.unidad !== undefined) campos.unidad = String(data.unidad || '').trim().slice(0, 100) || null;
  if (data.activo !== undefined) campos.activo = Boolean(data.activo);
  if (creando || data.rol !== undefined) {
    const { rows } = await pool.query('SELECT id FROM roles WHERE nombre = $1', [String(data.rol || '')]);
    if (!rows[0]) return { error: 'El rol no existe.' };
    campos.rol_id = rows[0].id;
  }
  if (creando || (data.clave !== undefined && data.clave !== '')) {
    const clave = String(data.clave || '');
    const errorClave = validarClave(clave, {
      nombre: campos.nombre ?? actual.nombre, email: campos.email ?? actual.email, rut: campos.rut ?? actual.rut,
    });
    if (errorClave) return { error: errorClave };
    campos.password_hash = await auth.hashClave(clave);
  }
  return { campos };
}

function errorDuplicado(res, err) {
  if (err.code !== '23505') throw err;
  const campo = /rut/.test(err.constraint) ? 'RUT' : 'correo';
  json(res, 409, { error: `Ya existe un usuario con ese ${campo}.` });
}

async function obtenerUsuario(id) {
  const { rows } = await pool.query(
    `SELECT ${COLUMNAS_USUARIO} FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.id = $1`, [id]
  );
  return rows[0];
}

async function listarUsuarios(res) {
  const { rows } = await pool.query(
    `SELECT ${COLUMNAS_USUARIO} FROM usuarios u JOIN roles r ON r.id = u.rol_id ORDER BY u.nombre`
  );
  json(res, 200, rows);
}

async function listarRoles(res) {
  const { rows } = await pool.query('SELECT id, nombre, descripcion FROM roles ORDER BY id');
  json(res, 200, rows);
}

async function crearUsuario(req, res) {
  let data;
  try { data = await leerJson(req, 16 * 1024); } catch { return json(res, 400, { error: 'Solicitud inválida.' }); }
  const { campos, error } = await validarUsuario(data, true);
  if (error) return json(res, 400, { error });

  const cols = Object.keys(campos);
  try {
    const { rows } = await pool.query(
      `INSERT INTO usuarios (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      Object.values(campos)
    );
    json(res, 201, await obtenerUsuario(rows[0].id));
  } catch (err) {
    errorDuplicado(res, err);
  }
}

// Body parcial: { nombre, email, rut, rol, unidad, activo, clave, desbloquear }.
async function actualizarUsuario(req, res, sesion, id) {
  let data;
  try { data = await leerJson(req, 16 * 1024); } catch { return json(res, 400, { error: 'Solicitud inválida.' }); }
  const actual = await obtenerUsuario(id);
  if (!actual) return json(res, 404, { error: 'Usuario no encontrado.' });

  // Evita que el administrador se deje a si mismo sin acceso.
  if (id === sesion.id && (data.activo === false || (data.rol !== undefined && data.rol !== 'Administrador'))) {
    return json(res, 400, { error: 'No puedes desactivarte ni quitarte el rol de Administrador.' });
  }

  const { campos, error } = await validarUsuario(data, false, actual);
  if (error) return json(res, 400, { error });
  if (data.desbloquear) { campos.intentos_fallidos = 0; campos.bloqueado_hasta = null; }

  const cols = Object.keys(campos);
  if (cols.length === 0) return json(res, 400, { error: 'No hay cambios.' });
  try {
    await pool.query(
      `UPDATE usuarios SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, actualizado_en = now() WHERE id = $1`,
      [id, ...Object.values(campos)]
    );
    json(res, 200, await obtenerUsuario(id));
  } catch (err) {
    errorDuplicado(res, err);
  }
}

// --- Servidores ----------------------------------------------------------

const publico = http.createServer(async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/health') return json(res, 200, { status: 'ok' });
    if (url.pathname === '/api/login' && req.method === 'POST') return await login(req, res);

    const sesion = url.pathname.startsWith('/api/') ? await auth.sesionDeRequest(req) : null;
    if (url.pathname.startsWith('/api/') && !sesion) {
      req.resume();
      return json(res, 401, { error: 'Sesión inválida o expirada. Vuelve a iniciar sesión.' });
    }

    if (url.pathname === '/api/chat' && req.method === 'POST') return proxyChat(req, res);
    const esCarga = url.pathname === '/api/subir-cometidos' || url.pathname === '/api/cometidos/validar';
    if (esCarga && req.method === 'POST') {
      if (!auth.tieneRol(sesion, ...ROLES_CARGA)) {
        req.resume();
        return json(res, 403, { error: 'Tu rol no permite subir cometidos.' });
      }
      return url.pathname === '/api/subir-cometidos' ? await subirCometidos(req, res, url) : await validarCometidos(req, res);
    }
    if (url.pathname === '/api/kpis' && req.method === 'GET') return await getKpis(res, url);

    const ej = url.pathname.match(/^\/api\/ejecuciones\/(\d+)$/);
    if (ej && req.method === 'GET') return await getEjecucion(res, Number(ej[1]));

    const usr = url.pathname.match(/^\/api\/usuarios(?:\/(\d+))?$/);
    if (usr || url.pathname === '/api/roles') {
      if (!auth.tieneRol(sesion, 'Administrador')) {
        req.resume();
        return json(res, 403, { error: 'Solo un administrador puede gestionar usuarios.' });
      }
      if (url.pathname === '/api/roles' && req.method === 'GET') return await listarRoles(res);
      if (usr && !usr[1] && req.method === 'GET') return await listarUsuarios(res);
      if (usr && !usr[1] && req.method === 'POST') return await crearUsuario(req, res);
      if (usr && usr[1] && req.method === 'PUT') return await actualizarUsuario(req, res, sesion, Number(usr[1]));
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Backend MOP Cometidos');
  } catch (err) {
    console.error(`Error en ${req.method} ${url.pathname}:`, err);
    if (!res.headersSent) json(res, 500, { error: 'Error interno del servidor.' });
  }
});

// Puerto interno: lo usan n8n (resultado de ejecuciones) y el chatbot
// (estado de un cometido) por la red de Docker, sin token. No esta en `ports:` del
// compose, asi que no es alcanzable desde internet ni desde el Tunnel.
const interno = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const m = url.pathname.match(/^\/internal\/ejecuciones\/(\d+)\/resultado$/);
  const cometido = url.pathname.match(/^\/api\/cometidos\/([^/]+)$/);
  try {
    if (m && req.method === 'POST') return await guardarResultado(req, res, Number(m[1]));
    if (cometido && req.method === 'GET') return await getCometido(res, decodeURIComponent(cometido[1]));
    json(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error('Error en callback interno:', err);
    if (!res.headersSent) json(res, 500, { error: 'Error interno del servidor.' });
  }
});

publico.listen(PORT, () => console.log(`Backend escuchando en :${PORT} (interno :${INTERNAL_PORT})`));
interno.listen(INTERNAL_PORT);
console[auth.configurado() ? 'log' : 'error'](`Auth: ${auth.estadoConfiguracion()}${auth.configurado() ? '' : ' -> login deshabilitado'}`);
iniciarBd();
