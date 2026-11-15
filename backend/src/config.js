// Configuracion del backend: variables de entorno y constantes compartidas.
module.exports = {
  PORT: process.env.PORT || 3000,
  INTERNAL_PORT: process.env.INTERNAL_PORT || 3002,
  CHATBOT_URL: process.env.CHATBOT_URL || 'http://chatbot:3001',
  N8N_WEBHOOK_URL: process.env.N8N_WEBHOOK_URL || 'http://vpn-connector:5678/webhook/subir-cometidos',

  DB: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    // Si DB_NAME/DB_USER vienen vacios, el contenedor postgres usa sus defaults ('postgres').
    database: process.env.DB_NAME || 'postgres',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD,
    max: 5,
  },

  // El frontend (app.simple-cometidos-mop.cl) y el backend (api.) son
  // subdominios distintos -> origenes distintos para CORS. Se permite la
  // lista explicita, nunca '*', por ser un sistema de gobierno.
  ALLOWED_ORIGINS: [
    'https://app.simple-cometidos-mop.cl',
    'http://localhost:8080',
    'http://127.0.0.1:8080',
  ],

  // La carga llega como JSON de celdas (200 filas x 14 columnas caben de sobra).
  MAX_CARGA_BYTES: 512 * 1024,
  ROLES_CARGA: ['Administrador', 'Analista RRHH'],
  // Ven datos de otras personas: buscar cometidos por cualquier RUT, KPIs con
  // nombres y montos, y el detalle de la excepcion. Consulta solo ve los suyos.
  ROLES_BUSQUEDA: ['Administrador', 'Supervisor', 'Analista RRHH'],
  // El RPA usa un solo navegador: una carga a la vez. Pasado este tiempo sin que
  // n8n informe el resultado, la ejecucion se da por colgada y no bloquea.
  CARGA_COLGADA: '20 minutes',
};
