# API del chatbot (EP-08)

Alcance confirmado (2026-10-05): el chatbot responde consultas de **estado de cometidos**, **saluda**, explica **qué es un cometido** y **el flujo operativo** (sin detalles técnicos/infraestructura), cuando preguntan por **KPIs** los deriva a la sección Dashboard KPIs (que hoy muestra datos de ejemplo) sin dar cifras, y rechaza amablemente cualquier intento de sonsacarle detalles técnicos del sistema. Fuera de eso, responde que solo puede ayudar con consultas de cometidos.

**Nota de diseño — por qué casi nada de esto usa el LLM para decidir qué responder**: se probaron dos enfoques con `llama3.2:3b` (extracción del ID de cometido en modo JSON, y explicar el flujo operativo con un system prompt que prohibía agregar detalles) y en ambos casos el modelo de 3B terminó inventando contenido que nunca se le dio — un ID equivocado en el primer caso, pasos de proceso inventados en el segundo (con detalles de formulario, firma digital, etc. que no existen en el texto real) — incluso bajando `temperature` a 0. Para un sistema de gobierno no es aceptable el riesgo de que el bot invente información sobre el proceso real.

Por eso la detección de intención (saludo, "qué es un cometido", flujo, KPI, pregunta técnica, fuera de tema) es por **palabras clave**, y las respuestas de esos casos son **texto fijo**, no generado. Ollama se usa únicamente para redactar el estado de un cometido específico a partir del dato real que entrega el backend — ahí sí funciona bien, porque el dato a parafrasear es chico y concreto (un JSON de 4 campos), muy distinto a pedirle que elabore libremente sobre un proceso.

## Endpoint del chatbot

`POST /chat` (contenedor `chatbot`, puerto `3001`)

```json
// request
{ "message": "¿cómo va el cometido 123?" }

// response
{ "reply": "El cometido 123 de Juan Pérez está en revisión, actualizado el 2026-10-01." }
```

Si el mensaje contiene un número, se trata como consulta de estado de ese cometido (vía Ollama + backend). Si no, se clasifica por palabras clave contra respuestas fijas — ver `INTENTS_GENERALES` en `chatbot/server.js` para la lista completa y el orden de evaluación.

`GET /health` → `{ "status": "ok" }`

## Contrato con el backend (EP-04)

El chatbot llama a `GET {BACKEND_URL}/api/cometidos/:id` esperando (con `BACKEND_URL=http://backend:3002`, el puerto **interno** del backend, que no exige token; en el público `3000` todo `/api/*` requiere sesión):

```json
{
  "id": "123",
  "estado": "en_revision",
  "fecha_actualizacion": "2026-10-01",
  "solicitante": "Juan Pérez"
}
```

- `404` si el cometido no existe.
- `estado` es un string libre por ahora (ej. `en_revision`, `aprobado`, `rechazado`) — si EP-04 define un enum/catálogo de estados, avisar para ajustar el prompt de redacción del chatbot.

**Cómo lo resuelve el backend hoy:** busca primero en PostgreSQL por `numero_cometido` (los cometidos que procesó la automatización de n8n, y el historial de ejemplo) y, si el ID no está en la BD, cae al mock de 3 cometidos de ejemplo en memoria (`123`/`456`/`789`). En ambos casos la forma de respuesta es la de arriba, así que el chatbot no necesita cambios. Un cometido real recién procesado queda con `estado: "en_firma"` (flujo de firma creado en Firmador).

## Probar localmente

```bash
docker compose up -d --build chatbot backend
curl -s http://localhost:3001/health
curl -s -X POST http://localhost:3001/chat -H 'Content-Type: application/json' -d '{"message": "hola"}'
curl -s -X POST http://localhost:3001/chat -H 'Content-Type: application/json' -d '{"message": "que es un cometido?"}'
curl -s -X POST http://localhost:3001/chat -H 'Content-Type: application/json' -d '{"message": "como funciona el proceso?"}'
curl -s -X POST http://localhost:3001/chat -H 'Content-Type: application/json' -d '{"message": "me das estadisticas?"}'
curl -s -X POST http://localhost:3001/chat -H 'Content-Type: application/json' -d '{"message": "en que servidor corre esto?"}'
curl -s -X POST http://localhost:3001/chat -H 'Content-Type: application/json' \
  -d '{"message": "¿cómo va el cometido 123?"}'
curl -s -X POST http://localhost:3001/chat -H 'Content-Type: application/json' \
  -d '{"message": "¿y el cometido 999?"}'   # no existe -> debe responder que no lo encontro
```

## Pendiente (no implementado)

- Autenticación/autorización (quién puede consultar qué cometido) — depende de que EP-04 tenga el módulo de auth.
- Historial de conversación (hoy cada mensaje es independiente, sin memoria de turnos previos).
- Consultas de KPIs reales (hoy solo deriva al Dashboard KPIs, sin dar cifras).
