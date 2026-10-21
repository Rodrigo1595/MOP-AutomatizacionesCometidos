// Modelo de usuarios: todo el SQL de la tabla `usuarios` (con su rol).
// Sin borrado fisico: se desactivan, porque otras tablas los van a referenciar.
const pool = require('../db/pool');

const COLUMNAS_USUARIO = `u.id, u.rut, u.nombre, u.email, r.nombre AS rol, u.unidad, u.activo,
  coalesce(u.bloqueado_hasta > now(), false) AS bloqueado, u.ultimo_acceso, u.creado_en`;

async function contar() {
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM usuarios');
  return rows[0].n;
}

async function crearAdministrador(email, hash) {
  await pool.query(
    `INSERT INTO usuarios (rol_id, nombre, email, password_hash)
     SELECT id, 'Administrador', $1, $2 FROM roles WHERE nombre = 'Administrador'`,
    [email, hash]
  );
}

// Datos para el login (incluye el hash): solo lo usa el servicio de autenticacion.
async function paraLogin(email) {
  const { rows } = await pool.query(
    `SELECT u.id, u.nombre, u.email, u.password_hash, u.activo,
            u.bloqueado_hasta > now() AS bloqueado, r.nombre AS rol
     FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.email = $1`,
    [email]
  );
  return rows[0];
}

// Usuario activo de una sesion, con su rol actual.
async function activoPorId(id) {
  const { rows } = await pool.query(
    `SELECT u.id, u.email, r.nombre AS rol FROM usuarios u JOIN roles r ON r.id = u.rol_id
     WHERE u.id = $1 AND u.activo`,
    [id]
  );
  return rows[0] || null;
}

// Al llegar al maximo se bloquea la cuenta y el contador parte de cero.
async function registrarFallo(id, maxFallos, bloqueo) {
  await pool.query(
    `UPDATE usuarios SET
       bloqueado_hasta   = CASE WHEN intentos_fallidos + 1 >= $2 THEN now() + $3::interval ELSE bloqueado_hasta END,
       intentos_fallidos = CASE WHEN intentos_fallidos + 1 >= $2 THEN 0 ELSE intentos_fallidos + 1 END
     WHERE id = $1`,
    [id, maxFallos, bloqueo]
  );
}

async function registrarAcceso(id) {
  await pool.query(
    'UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_acceso = now() WHERE id = $1',
    [id]
  );
}

async function obtener(id) {
  const { rows } = await pool.query(
    `SELECT ${COLUMNAS_USUARIO} FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.id = $1`, [id]
  );
  return rows[0];
}

async function listar() {
  const { rows } = await pool.query(
    `SELECT ${COLUMNAS_USUARIO} FROM usuarios u JOIN roles r ON r.id = u.rol_id ORDER BY u.nombre`
  );
  return rows;
}

// `campos` ya viene validado por el servicio (sus claves son columnas conocidas).
async function crear(campos) {
  const cols = Object.keys(campos);
  const { rows } = await pool.query(
    `INSERT INTO usuarios (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    Object.values(campos)
  );
  return rows[0].id;
}

async function actualizar(id, campos) {
  const cols = Object.keys(campos);
  await pool.query(
    `UPDATE usuarios SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, actualizado_en = now() WHERE id = $1`,
    [id, ...Object.values(campos)]
  );
}

module.exports = {
  contar, crearAdministrador, paraLogin, activoPorId, registrarFallo, registrarAcceso,
  obtener, listar, crear, actualizar,
};
