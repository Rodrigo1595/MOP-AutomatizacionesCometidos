// POST /api/chat -- proxy hacia el chatbot (no se expone su puerto a internet).
const { CHATBOT_URL } = require('../config');
const { json } = require('../http/respuesta');

function proxyChat(req, res) {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', async () => {
    try {
      const chatbotRes = await fetch(`${CHATBOT_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      res.writeHead(chatbotRes.status, { 'Content-Type': 'application/json' });
      res.end(await chatbotRes.text());
    } catch (err) {
      console.error('Error al reenviar a chatbot:', err);
      json(res, 502, { error: 'El asistente no está disponible, intenta de nuevo.' });
    }
  });
}

module.exports = { proxyChat };
