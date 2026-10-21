// Prepara la BD al arrancar: migraciones (prisma migrate deploy), historial de
// ejemplo y administrador inicial. Reintenta hasta que PostgreSQL responda.
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { sembrarEjemplo } = require('./seed');
const auth = require('../services/auth.service');

const RAIZ = path.join(__dirname, '..', '..');
const CLI_PRISMA = require.resolve('prisma/build/index.js', { paths: [RAIZ] });
const MIGRACION_INICIAL = '0_init';

function prisma(...args) {
  return promisify(execFile)(process.execPath, [CLI_PRISMA, ...args], {
    cwd: RAIZ,
    env: { ...process.env, CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1' },
  });
}

// Aplica las migraciones pendientes de prisma/migrations (no hace nada si estan al dia).
async function migrar() {
  try {
    await prisma('migrate', 'deploy');
  } catch (err) {
    // P3005: la BD ya tiene tablas pero nunca paso por Prisma (produccion y los
    // volumenes creados antes de Prisma). 0_init es idempotente, asi que se
    // ejecuta (completa lo que falte), se marca como aplicada y se sigue.
    if (!/P3005/.test(`${err.stdout}${err.stderr}`)) throw err;
    await prisma('db', 'execute', '--file', `prisma/migrations/${MIGRACION_INICIAL}/migration.sql`);
    await prisma('migrate', 'resolve', '--applied', MIGRACION_INICIAL);
    console.log(`BD: base existente registrada en Prisma (${MIGRACION_INICIAL}).`);
    await prisma('migrate', 'deploy');
  }
}

async function iniciarBd() {
  for (let intento = 1; ; intento++) {
    try {
      await migrar();
      await sembrarEjemplo();
      await auth.crearAdminInicial();
      console.log('BD lista.');
      return;
    } catch (err) {
      const detalle = (err.stderr || err.stdout || err.message).trim().split('\n').pop();
      console.error(`BD no disponible (intento ${intento}): ${detalle}`);
      await new Promise((r) => setTimeout(r, Math.min(intento * 2000, 10000)));
    }
  }
}

module.exports = { iniciarBd };
