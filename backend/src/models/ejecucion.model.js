// Modelo de ejecuciones (cada carga enviada a la automatizacion).
const pool = require('../db/pool');
const cometido = require('./cometido.model');

// Crea la ejecucion solo si no hay otra en curso (de menos de `colgada`).
// Lock + chequeo en la misma transaccion: dos cargas simultaneas no pasan las dos.
// Devuelve { id } o { enCursoId }.
async function crearSiLibre(archivo, colgada) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(4201)');
    const enCurso = await client.query(
      `SELECT id FROM ejecuciones WHERE estado = 'en_proceso' AND creada > now() - $1::interval LIMIT 1`,
      [colgada]
    );
    if (enCurso.rows[0]) {
      await client.query('ROLLBACK');
      return { enCursoId: enCurso.rows[0].id };
    }
    const { rows } = await client.query('INSERT INTO ejecuciones (archivo) VALUES ($1) RETURNING id', [archivo]);
    await client.query('COMMIT');
    return { id: rows[0].id };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function marcarError(id, mensaje) {
  await pool.query("UPDATE ejecuciones SET estado = 'error', terminada = now(), error = $2 WHERE id = $1", [id, mensaje]);
}

async function obtener(id) {
  const { rows } = await pool.query('SELECT * FROM ejecuciones WHERE id = $1', [id]);
  return rows[0];
}

// Guarda el resultado del RPA en una transaccion: las filas en `cometidos` y el
// estado final de la ejecucion. Devuelve false si la ejecucion no existe.
async function guardarResultado(id, { filas, minPorFila, estado, duracionMs, error }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ej = await client.query('SELECT id FROM ejecuciones WHERE id = $1', [id]);
    if (!ej.rows[0]) { await client.query('ROLLBACK'); return false; }

    for (const f of filas) await cometido.insertarDeEjecucion(client, id, f, minPorFila);

    await client.query(
      'UPDATE ejecuciones SET estado = $2, terminada = now(), duracion_ms = $3, error = $4 WHERE id = $1',
      [id, estado, duracionMs, error]
    );
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { crearSiLibre, marcarError, obtener, guardarResultado };
