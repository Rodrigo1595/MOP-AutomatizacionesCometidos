// Pool unico de PostgreSQL (lo usan los modelos).
const { Pool } = require('pg');
const { DB } = require('../config');

const pool = new Pool(DB);
pool.on('error', (err) => console.error('Error en el pool de PostgreSQL:', err.message));

module.exports = pool;
