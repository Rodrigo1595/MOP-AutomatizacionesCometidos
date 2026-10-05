// EP-08: chatbot de estado de cometidos. MVP -- solo responde consultas de
// estado, nada mas (alcance confirmado, ver CLAUDE.md).
//
// El modelo (Ollama) NUNCA inventa el estado de un cometido ni decide el ID:
// el ID se extrae con una expresion regular (es solo un numero, no necesita
// un LLM -- se probo la extraccion via llama3.2:3b en modo JSON y es poco
// confiable incluso con temperature 0, un modelo de 3B no da para esto de
// forma consistente). Ollama se usa solo para redactar la respuesta final a
// partir del dato real que entrega el backend, nunca para inventar datos.
const http = require('http');

const PORT = process.env.PORT || 3001;
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2:3b';
const BACKEND_URL = process.env.BACKEND_URL || 'http://backend:3000';

function extraerCometidoId(message) {
  const match = message.match(/\d+/);
  return match ? match[0] : null;
}

async function redactarRespuesta(message, cometido) {
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: false,
      messages: [
        {
          role: 'system',
          content:
            'Eres el asistente de estado de cometidos del MOP. Respondes ' +
            'en español, de forma breve y clara, usando UNICAMENTE el dato ' +
            'de cometido que se te entrega a continuación. Nunca inventes ' +
            'ni asumas datos que no esten en ese JSON.\n\n' +
            `Dato del cometido: ${JSON.stringify(cometido)}`,
        },
        { role: 'user', content: message },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Ollama redactar fallo: ${res.status}`);
  const data = await res.json();
  return data.message.content.trim();
}

async function buscarCometido(id) {
  const res = await fetch(`${BACKEND_URL}/api/cometidos/${encodeURIComponent(id)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Backend fallo: ${res.status}`);
  return res.json();
}

async function handleChat(message) {
  const cometidoId = extraerCometidoId(message);

  if (!cometidoId) {
    return '¿Cuál es el número de cometido que quieres consultar?';
  }

  const cometido = await buscarCometido(cometidoId);
  if (!cometido) {
    return `No encontré ningún cometido con el número ${cometidoId}.`;
  }

  return redactarRespuesta(message, cometido);
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  if (req.url === '/chat' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', async () => {
      try {
        const { message } = JSON.parse(body);
        if (!message || typeof message !== 'string') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Falta "message" (string) en el body' }));
          return;
        }
        const reply = await handleChat(message);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reply }));
      } catch (err) {
        console.error('Error en /chat:', err);
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'No se pudo procesar la consulta, intenta de nuevo.' }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, () => {
  console.log(`Chatbot API escuchando en :${PORT} (Ollama: ${OLLAMA_URL}, backend: ${BACKEND_URL})`);
});
