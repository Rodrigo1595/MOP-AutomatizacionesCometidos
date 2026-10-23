# E2E de la demo: subida → n8n → monitor → KPIs

Estado: funcionando en producción desde el 2026-10-07. Corre sobre **páginas emuladas** de RRHH, SSD y Firmador
([`legacy-mocks/`](../legacy-mocks/README.md)), sin VPN ni credenciales reales del MOP.

## Flujo
```mermaid
sequenceDiagram
  participant U as Navegador (app.)
  participant B as Backend (api.)
  participant N as n8n
  participant C as Chromium del monitor
  participant M as legacy-mocks
  participant P as PostgreSQL
  U->>U: lee la plantilla .xlsx (rechaza macros y fórmulas)
  U->>B: POST /api/cometidos/validar (errores por fila)
  U->>B: POST /api/subir-cometidos (JSON de celdas)
  B->>P: crea la ejecución
  B->>N: filas validadas y normalizadas (JSON, red interna)
  B-->>U: 202 {ejecucionId}
  N->>C: script cometido-completo.js por CDP (puerto 9222)
  C->>M: RRHH, SSD, RRHH, Firmador (visible en noVNC)
  N->>B: POST :3002/internal/ejecuciones/:id/resultado
  B->>P: guarda los cometidos
  U->>B: consulta el estado (cada 3 s) y /api/kpis
```

## Piezas
- **Frontend** `features/xls-upload/`: descarga la plantilla oficial, lee el `.xlsx` (solo celdas; rechaza macros,
  fórmulas y archivos renombrados) y muestra los errores por fila que devuelve el backend. Sigue la ejecución con enlaces
  al monitor y a n8n. Las reglas viven en `backend/src/services/validar-cometidos.js` (ver [backend/README.md](../backend/README.md#carga-de-cometidos-plantilla-oficial)).
- **Backend**: ver [`backend/README.md`](../backend/README.md).
- **Workflow de n8n** [`n8n-workflows/workflows/subir-cometidos.json`](../n8n-workflows/workflows/subir-cometidos.json):
  Webhook → `Preparar` (valida `ejecucion`) → guardar `/pdfs/cometidos-<id>.json` → ejecutar el script (y borrar el archivo,
  trae RUT) → armar resultado → informar al backend. Se importa y publica solo en cada arranque (`entrypoint-n8n.sh`).
  El comando termina siempre en 0 para conservar el `stdout` (cada fila trae su `ok`)
  y se corrige la codificación latin1 del nodo Execute Command.
- **Monitor** `monitor.<dominio>`: noVNC; nginx redirige cualquier ruta a `/vnc_lite.html`. El Chromium se abre con
  `--remote-debugging-port=9222` y el script se conecta por CDP, por eso se ve el navegador moverse.
- Los scripts y workflows van **dentro de la imagen de n8n** (el deploy solo copia `docker-compose.yml`).

## Riesgo asumido
`NODES_EXCLUDE: "[]"` habilita **Execute Command** en el n8n de producción (decisión del líder del equipo, 2026-10-07).
Pendiente endurecer: Cloudflare Access, regla por IP o un ejecutor aparte que n8n llame por HTTP.

## Verificar en el servidor (`~/mop-cometidos`)
```bash
docker ps                                    # 7 contenedores Up (incluye legacy-mocks)
docker logs n8n 2>&1 | grep -i "importando\|Activated\|ADVERTENCIA"
docker logs backend --tail 10                # "BD lista"
docker exec n8n wget -qO- http://legacy-mocks/rrhh/ | head -3
docker exec n8n wget -qO- http://127.0.0.1:9222/json/version     # usar 127.0.0.1: con "localhost" busybox puede probar IPv6 y fallar
docker exec n8n wget -qO- --post-data='{}' --header='Content-Type: application/json' \
  http://backend:3002/internal/ejecuciones/999999/resultado       # 404 esperado
```
Prueba por API:
```bash
# con un token de Administrador o Analista RRHH; carga.json = {"encabezados": [...14 títulos...], "filas": [[...], ...]}
curl -s -X POST "http://localhost:3000/api/cometidos/validar" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" --data-binary @carga.json
curl -s -X POST "http://localhost:3000/api/subir-cometidos?nombre=demo.xlsx" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" --data-binary @carga.json
curl -s http://localhost:3000/api/ejecuciones/N      # en_proceso -> terminada (~100 s para 3 filas)
```
RUT que reconoce el mock de RRHH (funcionarios ficticios): `11111111-1`, `22222222-2` y `12345678-5`; cualquier otro falla esa fila con
"Funcionario no encontrado" sin detener las demás.

## Variables del servidor
En `n8n-workflows/.env`: `VPN_AUTO_CONNECT=false` (sin VPN no hay nada que conectar; con `true` el contenedor espera el 2FA)
y un `VNC_PASSWORD` fijo (si queda vacío se genera uno nuevo en cada arranque).

## Solución de problemas
| Síntoma | Qué revisar |
|---|---|
| Guardar muestra un error | `docker logs backend --tail 30`; que el workflow esté activo en n8n. |
| La ejecución queda `en_proceso` | La ejecución en n8n (en qué nodo quedó) y `docker logs n8n --tail 50`. |
| `con_errores` | El campo `error` de `GET /api/ejecuciones/:id` dice qué fila falló y por qué (p. ej. monto que no calza con RRHH o un día del Considerando en fin de semana). |
| Subir responde `409` | Hay otra ejecución `en_proceso` (de menos de 20 min). Esperar o revisar en n8n si quedó colgada. |
| El monitor no se mueve | Puerto 9222 (comando de arriba); si `vpn-connector` se recreó, recrear también `n8n` (comparte su red). |
| Dashboard dice "Sin conexión con el backend" | El backend está caído o falla la BD. |
| En local, el backend no conecta a Postgres | El volumen `postgres_data` conserva la contraseña con la que se creó; no coincide con tu `.env` actual. |
