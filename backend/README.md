# Backend (EP-04 acotado)

Node 20 puro + `pg`, sin framework. Un solo archivo: [`server.js`](server.js).
**Sin autenticación ni usuarios en BD todavía** (pendiente de EP-04).

## Qué hace
1. Recibe el archivo que sube el frontend y lo reenvía a n8n por la red interna. El navegador
   no llama a `n8n.<dominio>`: ese host está detrás de un Managed Challenge de Cloudflare.
2. Recibe de n8n el resultado de cada ejecución (puerto interno `3002`) y lo guarda en PostgreSQL.
3. Entrega los cometidos al dashboard de KPIs.
4. Responde la consulta de cometidos del chatbot (contrato en [`../docs/chatbot-api.md`](../docs/chatbot-api.md)).

## Endpoints
Puerto público `3000` (CORS solo para `app.simple-cometidos-mop.cl` y `localhost:8080`):

| Método y ruta | Descripción |
|---|---|
| `GET /health` | `{"status":"ok"}` |
| `POST /api/subir-cometidos?nombre=` | Multipart con el campo `archivo` (máx. 10 MB). Crea la ejecución y reenvía el archivo al webhook de n8n. Responde `202 {ejecucionId, estado}`. |
| `GET /api/ejecuciones/:id` | Estado de la ejecución y sus filas (`en_proceso`, `terminada`, `con_errores`, `error`). |
| `GET /api/kpis?days=` | Cometidos de los últimos `2×days` días (hasta 2000) y cuántos son reales. El frontend calcula los indicadores. |
| `GET /api/cometidos/:id` | Cometido por N° (BD primero, luego mock de EP-08). |
| `POST /api/chat` | Proxy hacia el chatbot. |

Puerto interno `3002` (**no está en `ports:` del compose**, solo alcanzable desde la red de Docker):
`POST /internal/ejecuciones/:id/resultado`, que llama el workflow de n8n al terminar.

## Base de datos
Se crea sola al arrancar (reintenta hasta que PostgreSQL responda):
- `ejecuciones`: una por archivo subido (`estado`, `duracion_ms`, `error`).
- `cometidos`: uno por funcionario. `origen` es `'n8n'` (procesado por la automatización) o `'ejemplo'`
  (historial sembrado la primera vez para que el dashboard tenga contexto). Estados reales: `en_firma` y `excepcion`.

## Variables de entorno
`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` (si `DB_NAME`/`DB_USER` vienen vacíos se usa `postgres`),
`N8N_WEBHOOK_URL` (por defecto `http://vpn-connector:5678/webhook/subir-cometidos`: n8n comparte la red de `vpn-connector`),
`CHATBOT_URL`, `PORT`, `INTERNAL_PORT`.

## Probar en local
```bash
docker compose up -d --build backend postgres
curl -s localhost:3000/health
curl -s "localhost:3000/api/kpis?days=90" | head -c 300
```
Flujo completo (con n8n y el monitor): ver [`../docs/e2e-demo.md`](../docs/e2e-demo.md).
