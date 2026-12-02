// Backend del sistema de Cometidos (EP-04), sin framework. Este archivo solo
// arranca; el codigo esta en src/ (ver README.md, "Estructura"):
//   1. Valida la carga de cometidos (celdas de la plantilla .xlsx que el
//      navegador manda como JSON) y la reenvia ya limpia a n8n por la red interna.
//   2. Recibe de n8n (puerto interno 3002, NO publicado) el resultado de cada
//      ejecucion y lo guarda en PostgreSQL.
//   3. Entrega los cometidos para el dashboard de KPIs (GET /api/kpis).
//   4. Responde GET /api/cometidos/:id al chatbot por el puerto interno
//      (contrato en docs/chatbot-api.md), desde la BD.
//   5. Administra usuarios y roles (/api/usuarios, /api/roles, solo Administrador);
//      las cuentas se activan con un enlace enviado al correo (/api/enlace/*).
//   6. Reportes diarios/semanales (/api/reportes), maestro de parametros
//      (/api/parametros, solo Administrador) y el correo semanal del reporte.
const http = require('http');
const { PORT, INTERNAL_PORT } = require('./src/config');
const auth = require('./src/services/auth.service');
const correo = require('./src/services/correo.service');
const mfaCripto = require('./src/services/mfa-cripto');
const { MFA_OBLIGATORIO } = require('./src/config');
const { iniciarBd } = require('./src/db/iniciar');
const reporteSemanal = require('./src/services/reporte-semanal.service');
const colaCargas = require('./src/services/cola.service');
const publico = require('./src/routes/publico');
const interno = require('./src/routes/interno');

http.createServer(publico.manejar).listen(PORT, () => console.log(`Backend escuchando en :${PORT} (interno :${INTERNAL_PORT})`));
http.createServer(interno.manejar).listen(INTERNAL_PORT);
console[auth.configurado() ? 'log' : 'error'](`Auth: ${auth.estadoConfiguracion()}${auth.configurado() ? '' : ' -> login deshabilitado'}`);
console[correo.configurado() ? 'log' : 'error'](`Correo: ${correo.estadoConfiguracion()}`);
if (!mfaCripto.configurado()) {
  console[MFA_OBLIGATORIO ? 'error' : 'warn'](`MFA: falta MFA_ENC_KEY (64 caracteres hex)${MFA_OBLIGATORIO ? ' -> login deshabilitado (MFA obligatorio)' : ' -> nadie puede activar el MFA'}`);
} else {
  console.log(`MFA: ${MFA_OBLIGATORIO ? 'obligatorio para todos los roles' : 'opcional (cada persona lo activa en Mi cuenta)'}`);
}
// El correo semanal y la cola de cargas parten cuando la BD esta lista (migraciones aplicadas).
iniciarBd().then(() => { reporteSemanal.iniciar(); colaCargas.iniciar(); });
