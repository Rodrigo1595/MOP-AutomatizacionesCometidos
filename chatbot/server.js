// EP-08: chatbot del sistema de Cometidos. Alcance (confirmado 2026-10-05):
// estado de cometidos, saludar, explicar que es un cometido, explicar el
// flujo operativo (sin detalles tecnicos/infraestructura), y avisar que las
// consultas de KPIs aun no estan disponibles (sin inventar numeros).
//
// Deteccion de intencion por palabras clave, NO por LLM, para todo lo que
// no sea redactar el estado de un cometido especifico. Se probaron dos
// enfoques con llama3.2:3b (extraccion de ID en modo JSON, y explicar el
// flujo operativo con un system prompt que prohibia agregar detalles) y en
// ambos casos el modelo de 3B termino inventando contenido que no se le
// dio (un ID equivocado en el primer caso, pasos de proceso inventados en
// el segundo), incluso con temperature baja. Para un sistema de gobierno
// no es aceptable el riesgo de que el bot invente informacion sobre el
// proceso real, asi que esas respuestas son texto fijo, no generado.
// Ollama se usa UNICAMENTE para redactar el estado de un cometido a partir
// del dato real que entrega el backend -- ahi si funciona bien, porque el
// dato a parafrasear es chico y concreto (un JSON de 4 campos).
const http = require('http');

const PORT = process.env.PORT || 3001;
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2:3b';
const BACKEND_URL = process.env.BACKEND_URL || 'http://backend:3000';

const QUE_ES_UN_COMETIDO =
  'Un cometido es la solicitud y rendición de los viáticos/gastos asociados ' +
  'a una comisión de servicio de un funcionario del MOP, que hoy se ' +
  'tramita manualmente a través de los sistemas RRHH, SSD y Firmador.';

const FLUJO_OPERATIVO =
  'El sistema recibe los datos del cometido, los valida, los procesa ' +
  'automáticamente a través de los sistemas de RRHH y SSD, y termina con ' +
  'el cometido firmado digitalmente. Puedes consultar el estado en ' +
  'cualquier momento dándome el número de cometido.';

const QUE_PUEDO_HACER =
  'Puedo ayudarte con esto:\n' +
  '• Consultar el estado de un cometido (dame el número)\n' +
  '• Explicarte qué es un cometido\n' +
  '• Explicarte el flujo general del trámite\n' +
  '¿En qué te ayudo?';

const RESPUESTA_KPI =
  'Por ahora no puedo responder consultas de KPIs o estadísticas, esa función aún no está disponible.';

const RESPUESTA_TECNICA =
  'No puedo compartir detalles técnicos sobre cómo está construido el sistema. ' +
  'Sí puedo ayudarte con el estado de un cometido o explicarte cómo funciona el trámite.';

const RESPUESTA_FUERA_DE_TEMA =
  'Solo puedo ayudarte con consultas relacionadas a cometidos. ' +
  QUE_PUEDO_HACER;

// Orden importa: se evalua de arriba hacia abajo, la primera que matchea gana.
const INTENTS_GENERALES = [
  {
    patron: /\b(servidor|base de datos|docker|contenedor|arquitectura|tecnolog[ií]a|programad[oa]|c[oó]digo fuente|infraestructura|c[oó]mo est[aá] hecho|c[oó]mo est[aá] construido|de qu[eé] est[aá] hecho)\b/i,
    respuesta: () => RESPUESTA_TECNICA,
  },
  {
    patron: /\b(kpi|kpis|estad[ií]stica|estad[ií]sticas|reporte|reportes|m[eé]trica|m[eé]tricas)\b/i,
    respuesta: () => RESPUESTA_KPI,
  },
  {
    patron: /qu[eé] (es|son|significa).{0,15}cometido/i,
    respuesta: () => QUE_ES_UN_COMETIDO,
  },
  {
    patron: /\b(flujo|proceso|c[oó]mo funciona|c[oó]mo se hace|c[oó]mo se tramita|pasos)\b/i,
    respuesta: () => FLUJO_OPERATIVO,
  },
  {
    patron: /\b(qu[eé] puedes hacer|qu[eé] haces|ay[uú]da|ayudar|opciones|men[uú])\b/i,
    respuesta: () => QUE_PUEDO_HACER,
  },
  {
    patron: /^\s*(hola|buenas|buenos d[ií]as|buenas tardes|buenas noches|hey|qu[eé] tal)\b/i,
    respuesta: () => `¡Hola! Soy el asistente del sistema de Cometidos del MOP.\n\n${QUE_PUEDO_HACER}`,
  },
];

function responderIntentGeneral(message) {
  for (const intent of INTENTS_GENERALES) {
    if (intent.patron.test(message)) {
      return intent.respuesta();
    }
  }
  return RESPUESTA_FUERA_DE_TEMA;
}

function extraerCometidoId(message) {
  const match = message.match(/\d+/);
  return match ? match[0] : null;
}

async function ollamaChat(systemPrompt, message) {
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: false,
      // temperature baja: queremos que se apegue al texto que le dimos,
      // no que "elabore" ni invente detalles del proceso que no tiene.
      options: { temperature: 0.2 },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: message },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Ollama fallo: ${res.status}`);
  const data = await res.json();
  return data.message.content.trim();
}

async function redactarRespuestaEstado(message, cometido) {
  return ollamaChat(
    'Eres el asistente de estado de cometidos del MOP. Respondes en ' +
      'español, de forma breve y clara, usando UNICAMENTE el dato de ' +
      'cometido que se te entrega a continuación. Nunca inventes ni ' +
      'asumas datos que no estén en ese JSON, y nunca reveles detalles ' +
      'técnicos del sistema.\n\n' +
      `Dato del cometido: ${JSON.stringify(cometido)}`,
    message
  );
}

async function buscarCometido(id) {
  const res = await fetch(`${BACKEND_URL}/api/cometidos/${encodeURIComponent(id)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Backend fallo: ${res.status}`);
  return res.json();
}

async function handleChat(message) {
  const cometidoId = extraerCometidoId(message);

  if (cometidoId) {
    const cometido = await buscarCometido(cometidoId);
    if (!cometido) {
      return `No encontré ningún cometido con el número ${cometidoId}.`;
    }
    return redactarRespuestaEstado(message, cometido);
  }

  return responderIntentGeneral(message);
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
