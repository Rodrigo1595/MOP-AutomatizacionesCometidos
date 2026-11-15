// Consultas de cometidos: el estado de uno para el chatbot (contrato en
// docs/chatbot-api.md) y los de una persona por RUT ("Mis cometidos").
// Si la BD falla, el error sube y el router responde 500.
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

// Cometidos de un RUT ya normalizado. `conDetalle` agrega el texto de la
// excepcion, que viene del RPA y puede traer detalles tecnicos: solo para los
// roles que gestionan la carga, no para Consulta.
async function deRut(rut, { conDetalle }) {
  const filas = await cometidos.porRut(rut);
  return filas.map((c) => ({
    numero_cometido: c.numero_cometido,
    numero_expediente: c.numero_expediente,
    numero_proceso: c.numero_proceso,
    solicitante: c.solicitante,
    estado: c.estado,
    fecha: c.fecha.toISOString(),
    monto: c.monto,
    ...(conDetalle ? { excepcion: c.excepcion } : {}),
  }));
}

module.exports = { estadoParaChatbot, deRut };
