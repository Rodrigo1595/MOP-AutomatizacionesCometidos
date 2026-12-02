// Despachador de la cola de cargas (2026-12-02). Envia a n8n la carga mas antigua
// en_cola cuando no hay otra en curso (models/ejecucion.model.js tomarSiguiente).
// Se llama al subir una carga, cuando n8n informa un resultado y cada minuto (por
// si el backend se reinicio o una carga quedo colgada sin resultado).
const ejecuciones = require('../models/ejecucion.model');
const { enviarCarga } = require('./n8n.service');
const { firmantesDe } = require('./firmantes.service');
const { CARGA_COLGADA } = require('../config');

const CADA_MS = 60 * 1000;
let enMarcha = null;

// Despacha hasta que haya una en curso o la cola quede vacia. Si n8n no acepta una
// carga, esa queda en error y se sigue con la siguiente. Dos llamadas a la vez
// comparten la misma vuelta (y el lock de la BD evita dos en curso igual).
function despachar() {
  if (enMarcha) return enMarcha;
  enMarcha = (async () => {
    try {
      for (;;) {
        const sig = await ejecuciones.tomarSiguiente(CARGA_COLGADA);
        if (!sig) return;
        try {
          // Las personas del Firmador se leen al salir de la cola: valen las de ese momento.
          await enviarCarga(sig.id, sig.carga, sig.ambiente, await firmantesDe(sig.ambiente));
        } catch (err) {
          console.error(`Envio a n8n fallo (ejecucion ${sig.id}):`, err.causa ? err.causa.message : err.message);
          await ejecuciones.marcarError(sig.id, err.message).catch(() => {});
        }
      }
    } finally {
      enMarcha = null;
    }
  })();
  return enMarcha;
}

function iniciar() {
  const vuelta = () => despachar().catch((err) => console.error(`Cola de cargas: ${err.message}`));
  vuelta();
  setInterval(vuelta, CADA_MS);
}

module.exports = { despachar, iniciar };
