// Cliente unico de Prisma (lo usan los modelos). Usa el driver `pg` a traves del
// adaptador, con la misma configuracion de conexion que antes tenia el pool.
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { DB } = require('../config');

const adapter = new PrismaPg(DB, {
  onPoolError: (err) => console.error('Error en el pool de PostgreSQL:', err.message),
});

module.exports = new PrismaClient({ adapter });
