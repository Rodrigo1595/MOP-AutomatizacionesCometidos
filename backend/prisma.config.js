// Configuracion del CLI de Prisma (migraciones). La URL se arma con las mismas
// variables DB_* que usa el backend, asi no hay una DATABASE_URL aparte en el .env.
const { DB } = require('./src/config');

const usuario = encodeURIComponent(DB.user);
const clave = encodeURIComponent(DB.password || '');

module.exports = {
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: `postgresql://${usuario}:${clave}@${DB.host}:${DB.port}/${encodeURIComponent(DB.database)}`,
    // BD desechable que usan `migrate dev` y el chequeo de la CI para comparar migraciones y esquema.
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
};
