// Configuracion del backend: variables de entorno y constantes compartidas.
module.exports = {
  PORT: process.env.PORT || 3000,
  INTERNAL_PORT: process.env.INTERNAL_PORT || 3002,
  CHATBOT_URL: process.env.CHATBOT_URL || 'http://chatbot:3001',
  N8N_WEBHOOK_URL: process.env.N8N_WEBHOOK_URL || 'http://vpn-connector:5678/webhook/subir-cometidos',
  // Ambiente QA: mismo RPA contra los sistemas simulados (legacy-mocks).
  N8N_WEBHOOK_URL_QA: process.env.N8N_WEBHOOK_URL_QA || 'http://vpn-connector:5678/webhook/subir-cometidos-qa',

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

  // MFA TOTP para todos los roles. Por defecto obligatorio (falla seguro si falta la
  // variable); el override de desarrollo local lo deja en false (opcional por usuario).
  MFA_OBLIGATORIO: process.env.MFA_OBLIGATORIO !== 'false',

  // Base de los enlaces que van en los correos (invitacion, nueva clave).
  APP_URL: (process.env.APP_URL || 'https://app.simple-cometidos-mop.cl').replace(/\/+$/, ''),

  // Correos via la API HTTP de Resend. Sin CORREO_API_KEY (desarrollo local) el
  // correo se escribe en el log del backend en vez de enviarse.
  CORREO: {
    modo: process.env.CORREO_MODO || (process.env.CORREO_API_KEY ? 'api' : 'consola'),
    apiKey: process.env.CORREO_API_KEY || '',
    remitente: process.env.CORREO_REMITENTE || '',
  },
  // Un enlace sirve una sola vez y vence a las 48 h.
  ENLACE_VIGENCIA_HORAS: 48,
  // Tope de enlaces enviados por hora entre todos los administradores: frena la
  // creacion masiva de cuentas (p. ej. con una sesion de admin robada).
  MAX_ENLACES_POR_HORA: 20,
  // "Olvide mi contraseña": el enlace vence a los 30 min; tras 3 codigos de la app
  // equivocados solo acepta un codigo de recuperacion, y tras 6 fallos se anula.
  RECUPERACION: { vigenciaMin: 30, intentosTotp: 3, intentosMax: 6 },

  // La carga llega como JSON de celdas (200 filas x 14 columnas caben de sobra).
  MAX_CARGA_BYTES: 512 * 1024,
  ROLES_CARGA: ['Administrador', 'Analista RRHH'],
  // Ven datos de otras personas: buscar cometidos por cualquier RUT, KPIs con
  // nombres y montos, y el detalle de la excepcion. Consulta solo ve los suyos.
  ROLES_BUSQUEDA: ['Administrador', 'Supervisor', 'Analista RRHH'],
  // El RPA usa un solo navegador: una carga a la vez. Pasado este tiempo sin que
  // n8n informe el resultado, la ejecucion se da por colgada y no bloquea.
  // Crece con las filas: cada cometido real tarda ~6-7 min (2026-11-17), y con un
  // tope fijo de 20 min una carga de 10 filas dejaba subir otra a mitad de camino
  // (dos cargas peleando por el mismo navegador).
  CARGA_COLGADA: { base: '20 minutes', porFila: '10 minutes' },
};
