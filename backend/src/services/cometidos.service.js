// Estado de un cometido para el chatbot (contrato en docs/chatbot-api.md),
// leido desde la BD. Si la consulta falla, el error sube y el router responde 500.
const cometidos = require('../models/cometido.model');

// Devuelve { id, estado, fecha_actualizacion, solicitante } o null.
async function estadoParaChatbot(id) {
  const c = await cometidos.porNumero(id);
  if (!c) return null;
  return {
    id: c.numero_cometido,
    estado: c.estado,
    fecha_actualizacion: c.fecha.toISOString().slice(0, 10),
    solicitante: c.solicitante,
  };
}

module.exports = { estadoParaChatbot };
