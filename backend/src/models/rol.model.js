// Modelo de roles.
const pool = require('../db/pool');

async function listar() {
  const { rows } = await pool.query('SELECT id, nombre, descripcion FROM roles ORDER BY id');
  return rows;
}

async function idPorNombre(nombre) {
  const { rows } = await pool.query('SELECT id FROM roles WHERE nombre = $1', [nombre]);
  return rows[0] ? rows[0].id : null;
}

module.exports = { listar, idPorNombre };
