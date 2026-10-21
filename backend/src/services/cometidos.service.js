// Estado de un cometido para el chatbot (contrato en docs/chatbot-api.md):
// primero desde la BD y, si no esta, desde el mock heredado de EP-08.
const cometidos = require('../models/cometido.model');

// Mock heredado de EP-08: sigue respondiendo estos 3 IDs si no estan en la BD.
const COMETIDOS_MOCK = {
  '123': { id: '123', estado: 'en_revision', fecha_actualizacion: '2026-10-01', solicitante: 'Juan Pérez' },
  '456': { id: '456', estado: 'aprobado', fecha_actualizacion: '2026-09-28', solicitante: 'María González' },
  '789': { id: '789', estado: 'rechazado', fecha_actualizacion: '2026-09-20', solicitante: 'Pedro Soto' },
};

// Devuelve { id, estado, fecha_actualizacion, solicitante } o null.
async function estadoParaChatbot(id) {
  try {
    const c = await cometidos.porNumero(id);
    if (c) {
      return {
        id: c.numero_cometido,
        estado: c.estado,
        fecha_actualizacion: c.fecha.toISOString().slice(0, 10),
        solicitante: c.solicitante,
      };
    }
  } catch (err) {
    console.error('Consulta de cometido fallo, uso el mock:', err.message);
  }
  return COMETIDOS_MOCK[id] || null;
}

module.exports = { estadoParaChatbot };
