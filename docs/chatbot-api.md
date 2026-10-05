# API del chatbot (EP-08)

Alcance MVP confirmado: el chatbot **solo responde consultas de estado de cometidos**, nada más. El modelo (Ollama/`llama3.2:3b`) nunca inventa el estado — siempre lo obtiene del backend.

**Nota de diseño**: el ID de cometido se extrae con una expresión regular (`\d+`), no con el LLM. Se probó usar Ollama para la extracción (modo JSON, incluso con `temperature: 0`) y resultó poco confiable — un modelo de 3B no es consistente para esta tarea. Ollama se usa únicamente para la segunda parte (redactar la respuesta final a partir del dato real), que es donde sí aporta valor.

## Endpoint del chatbot

`POST /chat` (contenedor `chatbot`, puerto `3001`)

```json
// request
{ "message": "¿cómo va el cometido 123?" }

// response
{ "reply": "El cometido 123 de Juan Pérez está en revisión, actualizado el 2026-10-01." }
```

Si el mensaje no menciona un número de cometido, responde pidiéndolo directo (sin llamar a Ollama).

`GET /health` → `{ "status": "ok" }`

## Contrato con el backend (EP-04)

El chatbot llama a `GET {BACKEND_URL}/api/cometidos/:id` esperando:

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

**Hoy este endpoint es un mock** en `backend/server.js` (3 cometidos de ejemplo en memoria, IDs `123`/`456`/`789`), para que EP-08 se pueda desarrollar sin esperar a EP-04. Evelyn reemplaza el mock por la consulta real a Postgres **manteniendo esta misma forma de respuesta** — así el chatbot no necesita ningún cambio cuando el backend real esté listo, solo cambiar `BACKEND_URL` si corresponde.

## Probar localmente

```bash
docker compose up -d --build chatbot backend
curl -s http://localhost:3001/health
curl -s -X POST http://localhost:3001/chat -H 'Content-Type: application/json' \
  -d '{"message": "¿cómo va el cometido 123?"}'
curl -s -X POST http://localhost:3001/chat -H 'Content-Type: application/json' \
  -d '{"message": "hola"}'
curl -s -X POST http://localhost:3001/chat -H 'Content-Type: application/json' \
  -d '{"message": "¿y el cometido 999?"}'   # no existe -> debe responder que no lo encontro
```

## Pendiente (no implementado en este MVP)

- UI de chat en `frontend/` (siguiente paso).
- Autenticación/autorización (quién puede consultar qué cometido) — depende de que EP-04 tenga el módulo de auth.
- Historial de conversación (hoy cada mensaje es independiente, sin memoria de turnos previos).
