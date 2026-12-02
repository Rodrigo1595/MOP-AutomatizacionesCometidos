// Personas del flujo de firmas en Firmador, desde el maestro de Parametros:
//   Firmador (produccion|QA) › Aprobador › [personas]
//                            › Firmante  › [personas]
// Una persona por registro (el nombre es el texto que se busca en Firmador). El
// flujo se arma en orden: aprobadores y luego firmantes, cada grupo en el orden en
// que se crearon. Sin personas cargadas se devuelve [] y el script usa
// FIRMADOR_PERSONAS del .env de n8n (lo de antes del 2026-12-02).
const parametros = require('../models/parametro.model');

const ROLES = [['aprobador', 'APROBADOR'], ['firmante', 'FIRMANTE']];
const MAX = 20;

// El buscador de responsables de Firmador no encuentra nombres con tildes en las
// vocales (2026-11-17); la ñ se deja. Misma regla que cometido-completo.js.
const sinTildes = (s) => s.replace(/[áéíóúüÁÉÍÓÚÜ]/g, (c) => c.normalize('NFD')[0]);

async function firmantesDe(ambiente = 'produccion') {
  const lista = [];
  for (const [sufijo, rol] of ROLES) {
    for (const nombre of await parametros.hijosDeClave(`firmador.${ambiente}.${sufijo}`)) {
      const responsable = sinTildes(String(nombre).trim());
      if (responsable) lista.push({ responsable, rol });
    }
  }
  return lista.slice(0, MAX);
}

module.exports = { firmantesDe, sinTildes };
