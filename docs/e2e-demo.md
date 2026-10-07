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
  U->>U: valida el archivo (CSV/XLS/XLSX)
  U->>B: POST /api/subir-cometidos
  B->>P: crea la ejecución
  B->>N: reenvía el archivo al webhook (red interna)
  B-->>U: 202 {ejecucionId}
  N->>C: script cometido-completo.js por CDP (puerto 9222)
  C->>M: RRHH, SSD, RRHH, Firmador (visible en noVNC)
  N->>B: POST :3002/internal/ejecuciones/:id/resultado
  B->>P: guarda los cometidos
  U->>B: consulta el estado (cada 3 s) y /api/kpis
```

## Piezas
- **Frontend** `features/xls-upload/`: valida (encabezado `Nombre;RUT;Fecha;Origen;Destino;Motivo;Monto`, campos
  obligatorios, RUT con dígito verificador, fecha `dd-mm-aaaa`, monto > 0) y sigue la ejecución con enlaces al monitor y a n8n.
  Las reglas las propusimos nosotros: **confirmar con el cliente**. Excel se convierte a CSV en el navegador.
- **Backend**: ver [`backend/README.md`](../backend/README.md).
- **Workflow de n8n** [`n8n-workflows/workflows/subir-cometidos.json`](../n8n-workflows/workflows/subir-cometidos.json):
  Webhook → guardar CSV en `/pdfs` → ejecutar el script → armar resultado → informar al backend. Se importa y publica solo
  en cada arranque (`entrypoint-n8n.sh`). El comando termina siempre en 0 para conservar el `stdout` (cada fila trae su `ok`)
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
curl -s -X POST "http://localhost:3000/api/subir-cometidos?nombre=demo.csv" -F "archivo=@/tmp/demo.csv;type=text/csv"
curl -s http://localhost:3000/api/ejecuciones/N      # en_proceso -> terminada (~100 s para 3 filas)
```
RUT que reconoce el mock de RRHH: `20529998-K`, `10195227-4` y `16401342-1`; cualquier otro falla esa fila con
"Funcionario no encontrado" sin detener las demás.

## Variables del servidor
En `n8n-workflows/.env`: `VPN_AUTO_CONNECT=false` (sin VPN no hay nada que conectar; con `true` el contenedor espera el 2FA)
y un `VNC_PASSWORD` fijo (si queda vacío se genera uno nuevo en cada arranque).

## Solución de problemas
| Síntoma | Qué revisar |
|---|---|
| Guardar muestra un error | `docker logs backend --tail 30`; que el workflow esté activo en n8n. |
| La ejecución queda `en_proceso` | La ejecución en n8n (en qué nodo quedó) y `docker logs n8n --tail 50`. |
| `con_errores` | El campo `error` de `GET /api/ejecuciones/:id` dice qué fila falló y por qué. |
| El monitor no se mueve | Puerto 9222 (comando de arriba); si `vpn-connector` se recreó, recrear también `n8n` (comparte su red). |
| Dashboard dice "Sin conexión con el backend" | El backend está caído o falla la BD. |
| En local, el backend no conecta a Postgres | El volumen `postgres_data` conserva la contraseña con la que se creó; no coincide con tu `.env` actual. |
