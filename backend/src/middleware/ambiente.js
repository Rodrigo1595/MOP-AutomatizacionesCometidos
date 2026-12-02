// Ambiente de la request: 'produccion' (sistemas reales) o 'qa' (sistemas simulados).
// Solo un Administrador puede pedir QA, con el header `X-Ambiente: qa` que manda el
// switch del frontend para su sesion. Cualquier otro rol, o un valor distinto, es
// produccion: nadie cae en QA por accidente ni ve datos de prueba sin pedirlos.
const AMBIENTES = ['produccion', 'qa'];

function ambienteDe(req, sesion) {
  const pedido = String(req.headers['x-ambiente'] || '').trim().toLowerCase();
  return sesion && sesion.rol === 'Administrador' && pedido === 'qa' ? 'qa' : 'produccion';
}

module.exports = { AMBIENTES, ambienteDe };
