// Prepara la BD al arrancar: esquema, historial de ejemplo y administrador
// inicial. Reintenta hasta que PostgreSQL responda.
const pool = require('./pool');
const SCHEMA = require('./schema');
const { sembrarEjemplo } = require('./seed');
const auth = require('../services/auth.service');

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

module.exports = { iniciarBd };
