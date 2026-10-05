// Placeholder minimo hasta que EP-04 (Backend/API/Auth) tenga codigo real.
// Reemplazar por la app definitiva sin tocar el docker-compose.yml raiz
// (misma imagen node:20-alpine, mismo CMD/puerto).
const http = require('http');

const PORT = process.env.PORT || 3000;
const CHATBOT_URL = process.env.CHATBOT_URL || 'http://chatbot:3001';

// El frontend (app.simple-cometidos-mop.cl) y el backend (api.) son
// subdominios distintos -> origenes distintos para CORS. Se permite la
// lista explicita, nunca '*', por ser un sistema de gobierno.
const ALLOWED_ORIGINS = [
  'https://app.simple-cometidos-mop.cl',
  'http://localhost:8080',
];

// Mock de GET /api/cometidos/:id para que el chatbot (EP-08) pueda
// desarrollarse sin esperar a EP-04. Contrato documentado en
// docs/chatbot-api.md -- Evelyn reemplaza esto por la consulta real a
// Postgres manteniendo la misma forma de respuesta.
const COMETIDOS_MOCK = {
  '123': { id: '123', estado: 'en_revision', fecha_actualizacion: '2026-10-01', solicitante: 'Juan Pérez' },
  '456': { id: '456', estado: 'aprobado', fecha_actualizacion: '2026-09-28', solicitante: 'María González' },
  '789': { id: '789', estado: 'rechazado', fecha_actualizacion: '2026-09-20', solicitante: 'Pedro Soto' },
};

function setCors(req, res) {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

async function proxyChat(req, res) {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', async () => {
    try {
      const chatbotRes = await fetch(`${CHATBOT_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      const data = await chatbotRes.text();
      res.writeHead(chatbotRes.status, { 'Content-Type': 'application/json' });
      res.end(data);
    } catch (err) {
      console.error('Error al reenviar a chatbot:', err);
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'El asistente no está disponible, intenta de nuevo.' }));
    }
  });
}

const server = http.createServer((req, res) => {
  setCors(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  if (req.url === '/api/chat' && req.method === 'POST') {
    proxyChat(req, res);
    return;
  }

  const cometidoMatch = req.url.match(/^\/api\/cometidos\/([^/]+)$/);
  if (cometidoMatch) {
    const cometido = COMETIDOS_MOCK[cometidoMatch[1]];
    if (!cometido) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Cometido no encontrado' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(cometido));
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Backend MOP Cometidos - placeholder (EP-04 pendiente)');
});

server.listen(PORT, () => {
  console.log(`Backend placeholder escuchando en :${PORT}`);
});
