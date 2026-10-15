# Backend (EP-04 acotado)

Node 20 puro + `pg`, sin framework: [`server.js`](server.js) y [`auth.js`](auth.js).
**Autenticación provisoria**: usuarios en la variable `AUTH_USERS` (sin BD) y token JWT HS256.
Usuarios en BD / IdP y roles quedan para EP-04 completo (ver [Autenticación](#autenticación)).

## Qué hace
1. Recibe el archivo que sube el frontend y lo reenvía a n8n por la red interna. El navegador
   no llama a `n8n.<dominio>`: ese host está detrás de un Managed Challenge de Cloudflare.
2. Recibe de n8n el resultado de cada ejecución (puerto interno `3002`) y lo guarda en PostgreSQL.
3. Entrega los cometidos al dashboard de KPIs.
4. Responde la consulta de cometidos del chatbot (contrato en [`../docs/chatbot-api.md`](../docs/chatbot-api.md)).

## Endpoints
Puerto público `3000` (CORS solo para `app.simple-cometidos-mop.cl` y `localhost:8080`).
**Todo `/api/*` exige `Authorization: Bearer <token>`** salvo `/api/login`; sin token válido responde `401`.

| Método y ruta | Descripción |
|---|---|
| `GET /health` | `{"status":"ok"}` |
| `POST /api/login` | `{usuario, clave}` → `200 {usuario, token, expira}`, `401` credenciales malas, `429` tras 10 fallos por IP en 15 min, `503` si la auth no está configurada. |
| `POST /api/subir-cometidos?nombre=` | Multipart con el campo `archivo` (máx. 10 MB). Crea la ejecución y reenvía el archivo al webhook de n8n. Responde `202 {ejecucionId, estado}`. |
| `GET /api/ejecuciones/:id` | Estado de la ejecución y sus filas (`en_proceso`, `terminada`, `con_errores`, `error`). |
| `GET /api/kpis?days=` | Cometidos de los últimos `2×days` días (hasta 2000) y cuántos son reales. El frontend calcula los indicadores. |
| `POST /api/chat` | Proxy hacia el chatbot. |

Puerto interno `3002` (**no está en `ports:` del compose**, solo alcanzable desde la red de Docker):
`POST /internal/ejecuciones/:id/resultado`, que llama el workflow de n8n al terminar, y
`GET /api/cometidos/:id` (cometido por N°, BD primero y luego mock de EP-08), que usa el chatbot. No exigen token.

## Base de datos
Se crea sola al arrancar (reintenta hasta que PostgreSQL responda):
- `ejecuciones`: una por archivo subido (`estado`, `duracion_ms`, `error`).
- `cometidos`: uno por funcionario. `origen` es `'n8n'` (procesado por la automatización) o `'ejemplo'`
  (historial sembrado la primera vez para que el dashboard tenga contexto). Estados reales: `en_firma` y `excepcion`.

## Variables de entorno
`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` (si `DB_NAME`/`DB_USER` vienen vacíos se usa `postgres`),
`N8N_WEBHOOK_URL` (por defecto `http://vpn-connector:5678/webhook/subir-cometidos`: n8n comparte la red de `vpn-connector`),
`CHATBOT_URL`, `PORT`, `INTERNAL_PORT`, `JWT_SECRET` (mínimo 32 caracteres), `AUTH_USERS`.

## Autenticación
Solución provisoria, simple pero real: la protección está en el backend (el frontend estático solo redirige).
- `AUTH_USERS="usuario:salt:hash,otro:salt:hash"` — contraseñas con scrypt (`crypto` de Node, sin dependencias).
  Generar cada entrada con `node backend/scripts/hash-password.js <usuario>` desde la raíz del repo (pide la clave dos veces sin mostrarla; funciona en PowerShell y bash) o `docker compose exec backend node scripts/hash-password.js <usuario>`.
- El token dura 8 h y va firmado con `JWT_SECRET`. No hay revocación: para sacar a alguien se quita de `AUTH_USERS`
  (sus tokens dejan de valer al reiniciar) o se cambia `JWT_SECRET` (cierra todas las sesiones).
- **Falla cerrado**: si falta `JWT_SECRET` (o es corto) o `AUTH_USERS` está vacío, el login responde `503` y todo `/api/*` `401`.
- Local: `docker-compose.override.yml` trae el usuario `demo` / clave `demo-cometidos`. Producción: solo en el `.env` del servidor.
- Para EP-04 completo, el contrato hacia el frontend (`POST /api/login` → `token`, header `Bearer`) puede mantenerse
  y cambiar solo `auth.js` (usuarios en BD, IdP, roles).

## Probar en local
```bash
docker compose up -d --build backend postgres
curl -s localhost:3000/health
TOKEN=$(curl -s localhost:3000/api/login -H 'Content-Type: application/json' \
  -d '{"usuario":"demo","clave":"demo-cometidos"}' | sed 's/.*"token":"\([^"]*\)".*/\1/')
curl -s "localhost:3000/api/kpis?days=90" -H "Authorization: Bearer $TOKEN" | head -c 300
```
Flujo completo (con n8n y el monitor): ver [`../docs/e2e-demo.md`](../docs/e2e-demo.md).
