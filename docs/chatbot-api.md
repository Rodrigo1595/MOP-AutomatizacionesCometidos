# API del chatbot (EP-08)

## Alcance

Confirmado el 2026-10-05. El chatbot:
- consulta el **estado de un cometido**;
- **saluda** y explica **qué es un cometido** y **el flujo operativo**, sin detalles técnicos ni de infraestructura;
- ante una consulta de **KPIs**, deriva a la sección Dashboard KPIs sin dar cifras;
- rechaza con amabilidad cualquier intento de sonsacarle detalles técnicos del sistema;
- ante cualquier otra cosa, responde que solo puede ayudar con consultas de cometidos.

## Por qué casi nada usa el modelo para decidir

Se probaron dos usos de `llama3.2:3b`: extraer el número del cometido en modo JSON y explicar el flujo operativo con un prompt que prohibía agregar detalles. En ambos el modelo inventó contenido que no se le dio: un número equivocado en el primero y pasos del proceso en el segundo (formularios, firma digital, etc. que no existen), incluso con `temperature` en 0. En un sistema de gobierno no se acepta ese riesgo.

Por eso la intención (saludo, qué es un cometido, flujo, KPIs, pregunta técnica, fuera de tema) se detecta por **palabras clave**, y esas respuestas son **texto fijo**. Ollama solo redacta el estado de un cometido a partir del dato real del backend (un JSON de 4 campos), tarea en la que sí es confiable.

## Endpoint del chatbot

`POST /chat` (contenedor `chatbot`, puerto `3001`)

```json
// request
{ "message": "¿cómo va el cometido 123?" }

// response
{ "reply": "El cometido 123 de Juan Pérez está en revisión, actualizado el 2026-10-01." }
```

Si el mensaje contiene un número, se trata como consulta de estado de ese cometido (backend y luego Ollama). Si no, se compara por palabras clave contra las respuestas fijas; la lista y el orden de evaluación están en `INTENTS_GENERALES` de `chatbot/server.js`.

| Respuesta | Cuándo |
|---|---|
| `200 {reply}` | Siempre que pueda responder, incluido "no encontré el cometido N" |
| `400` | Falta `message` o no es un string |
| `502` | Falló el backend o Ollama |

`GET /health` devuelve `{ "status": "ok" }`.

## Contrato con el backend (EP-04)

El chatbot llama a `GET {BACKEND_URL}/api/cometidos/:id`, con `BACKEND_URL=http://backend:3002`. Ese es el puerto **interno** del backend y no exige token; en el público (`3000`) todo `/api/*` requiere sesión.

```json
{
  "id": "123",
  "estado": "en_revision",
  "fecha_actualizacion": "2026-10-01",
  "solicitante": "Juan Pérez"
}
```

- `404` si el cometido no existe.
- `estado` es un texto libre por ahora (`en_revision`, `aprobado`, `rechazado`). Si EP-04 define un catálogo de estados, avisar para ajustar el prompt de redacción.

**Cómo lo resuelve el backend hoy:** busca primero en PostgreSQL por `numero_cometido` (los cometidos que procesó la automatización de n8n y el historial de ejemplo) y, si no está, cae a un mock de 3 cometidos en memoria (`123`, `456` y `789`). La forma de la respuesta es la misma en ambos casos, así que el chatbot no necesita cambios. Un cometido real recién procesado queda con `estado: "en_firma"` (flujo de firma creado en Firmador).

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
  -d '{"message": "¿y el cometido 999?"}'   # no existe: debe responder que no lo encontró
```

## Pendiente

- Autorización: quién puede consultar qué cometido (depende del módulo de auth de EP-04).
- Historial de conversación: hoy cada mensaje es independiente.
- Consultas de KPIs con cifras reales: hoy solo deriva al Dashboard, que mezcla el historial de ejemplo con los cometidos reales de la automatización.
