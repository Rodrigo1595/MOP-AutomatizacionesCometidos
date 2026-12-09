// Consultas de cometidos: el estado de uno para el chatbot (contrato en
// docs/chatbot-api.md) y los de una persona por RUT ("Mis cometidos").
// Si la BD falla, el error sube y el router responde 500.
const cometidos = require('../models/cometido.model');

// Devuelve { id, estado, fecha_actualizacion, solicitante } o null.
async function estadoParaChatbot(id) {
  const c = await cometidos.porNumero(id);
  if (!c) return null;
  return {
    id: c.numero_cometido_rrhh,
    estado: c.estado,
    fecha_actualizacion: c.actualizado_en.toISOString().slice(0, 10),
    solicitante: c.persona.nombre,
  };
}

// Cometidos de un RUT ya normalizado. `conDetalle` agrega el texto de la
// excepcion, que viene del RPA y puede traer detalles tecnicos: solo para los
// roles que gestionan la carga, no para Consulta. `ambiente`: el de la sesion, o
// null para los dos ("Mis cometidos", donde cada uno trae su `ambiente`).
async function deRut(rut, { conDetalle, ambiente = 'produccion' }) {
  return formatear(await cometidos.porRut(rut, ambiente), conDetalle, rut);
}

// Todos los cometidos de los ultimos `dias` (sin RUT), con el RUT de cada funcionario.
async function recientes(dias, { ambiente = 'produccion' } = {}) {
  return formatear(await cometidos.recientes(dias, ambiente), true);
}

function formatear(filas, conDetalle, rut) {
  return filas.map((c) => ({
    numero_cometido_rrhh: c.numero_cometido_rrhh,
    numero_expediente_firmador: c.numero_expediente_firmador,
    numero_proceso_ssd: c.numero_proceso_ssd,
    nombre: c.nombre,
    rut: c.rut || rut,
    estado: c.estado,
    creado_en: c.creado_en.toISOString(),
    monto_clp: c.monto_clp,
    ...(c.ambiente ? { ambiente: c.ambiente } : {}),
    ...(conDetalle ? { excepcion: c.excepcion } : {}),
  }));
}

module.exports = { estadoParaChatbot, deRut, recientes };
