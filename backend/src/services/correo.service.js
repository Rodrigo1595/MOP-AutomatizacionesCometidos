// Envio de correos (EP-04): invitaciones y enlaces para definir la clave.
// Proveedor: Resend, por su API HTTP con fetch (sin dependencias ni SMTP: Oracle
// Cloud bloquea el puerto 25 de salida). En modo `consola` (desarrollo local) el
// correo se escribe en el log del backend y no sale a internet.
const { CORREO } = require('../config');

const API_RESEND = 'https://api.resend.com/emails';
const TIMEOUT_MS = 10000;

function configurado() {
  return CORREO.modo === 'consola' || (CORREO.modo === 'api' && Boolean(CORREO.apiKey && CORREO.remitente));
}

function estadoConfiguracion() {
  if (CORREO.modo === 'consola') return 'modo consola: los enlaces se escriben en el log (solo para desarrollo)';
  if (CORREO.modo !== 'api') return `CORREO_MODO desconocido ("${CORREO.modo}"): usa api o consola`;
  if (!CORREO.apiKey || !CORREO.remitente) return 'faltan CORREO_API_KEY / CORREO_REMITENTE';
  return `Resend, remitente ${CORREO.remitente}`;
}

// { para (un correo o una lista), asunto, texto, html } -> id del mensaje en Resend
// ('consola' en modo consola). Lanza un Error si no se pudo enviar.
async function enviar({ para, asunto, texto, html }) {
  const destinatarios = Array.isArray(para) ? para : [para];
  if (CORREO.modo === 'consola') {
    console.log(`[correo: modo consola, no se envia] Para: ${destinatarios.join(', ')} | Asunto: ${asunto}\n${texto}`);
    return 'consola';
  }
  if (!configurado()) throw new Error(`Correo no configurado: ${estadoConfiguracion()}`);

  const res = await fetch(API_RESEND, {
    method: 'POST',
    headers: { Authorization: `Bearer ${CORREO.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: CORREO.remitente, to: destinatarios, subject: asunto, text: texto, html }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    const detalle = (await res.text().catch(() => '')).slice(0, 300);
    throw new Error(`Resend respondio ${res.status}: ${detalle}`);
  }
  const data = await res.json().catch(() => ({}));
  return data.id ? String(data.id) : null;
}

module.exports = { configurado, estadoConfiguracion, enviar };
