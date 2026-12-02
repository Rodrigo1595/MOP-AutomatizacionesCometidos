// CORS con lista explicita de origenes (ver config.ALLOWED_ORIGINS).
const { ALLOWED_ORIGINS } = require('../config');

function setCors(req, res) {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  // X-Ambiente: el switch produccion/QA del Administrador (ver middleware/ambiente.js).
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Ambiente');
}

module.exports = { setCors };
