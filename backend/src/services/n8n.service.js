// Envio de una carga validada al webhook de n8n, por la red interna (el
// navegador NO llama a n8n: n8n.<dominio> esta detras de un Managed Challenge).
const http = require('http');
const { N8N_WEBHOOK_URL, N8N_WEBHOOK_URL_QA } = require('../config');

// Workflow de cada ambiente: QA corre el mismo RPA contra legacy-mocks.
const webhookDe = (ambiente) => (ambiente === 'qa' ? N8N_WEBHOOK_URL_QA : N8N_WEBHOOK_URL);

// Resuelve si n8n acepto la carga (2xx). Si no, rechaza con un Error cuyo
// `message` se guarda en la ejecucion y `causa` es el error tecnico (para el log).
// `firmantes` = [{ responsable, rol }] del ambiente (services/firmantes.service.js);
// vacio = el script usa FIRMADOR_PERSONAS del .env de n8n.
function enviarCarga(ejecucionId, filas, ambiente = 'produccion', firmantes = []) {
  return new Promise((resolve, reject) => {
    const cuerpo = JSON.stringify({ ejecucion: ejecucionId, filas, ...(firmantes.length ? { firmantes } : {}) });
    const fallo = (mensaje, causa) => reject(Object.assign(new Error(mensaje), { causa }));
    const req = http.request(
      webhookDe(ambiente),
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(cuerpo) }, timeout: 15000 },
      (res) => {
        res.resume();
        if (res.statusCode >= 200 && res.statusCode < 300) resolve();
        else fallo(`n8n respondió ${res.statusCode} (¿workflow publicado y activo?)`);
      }
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (err) => fallo('No se pudo conectar con n8n.', err));
    req.end(cuerpo);
  });
}

module.exports = { enviarCarga, webhookDe };
