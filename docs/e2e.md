# Flujo de punta a punta: subida → n8n → sistemas del MOP → KPIs

Corre contra los sistemas reales del MOP a través de la VPN: RRHH (`personal.mop.gob.cl`), SSD (`ssd.mop.gob.cl`, perfil Oficina de Partes)
y Firmador (`firmador.mop.gob.cl`). Hasta el 2026-11-14 corría sobre páginas que los emulaban (`legacy-mocks`), que se
eliminaron al pasar a los sistemas reales y volvieron el 2026-12-02 como [ambiente QA](#ambiente-qa).

## Ambiente QA
Para demostrar el flujo sin tocar los sistemas reales (presentación del 2026-12-09, con el MOP en cierre de mes).

- **Switch Producción / QA** abajo a la izquierda, **solo para el Administrador** y solo para su sesión
  (`sessionStorage`; cada login parte en producción). En QA la barra superior muestra "Ambiente QA".
  El frontend manda `X-Ambiente: qa` y el backend lo acepta solo si la sesión es de un Administrador
  ([backend/src/middleware/ambiente.js](../backend/src/middleware/ambiente.js)); para cualquier otro rol es producción.
- **Workflow aparte**: en QA el backend manda la carga a `subir-cometidos-qa` (workflow `Subir cometidos QA`), que corre
  el mismo `cometido-completo.js` contra `legacy-mocks` con URLs, credenciales y firmantes ficticios escritos en el
  propio comando (pisan el `.env`, así que nunca llega a los sistemas reales). Ver [legacy-mocks/README.md](../legacy-mocks/README.md).
- **Datos separados**: `ejecuciones` y `reportes_diarios` tienen columna `ambiente` (`produccion`/`qa`); un cometido
  es del ambiente de su carga (desde 2026-12-08 no se copia en `cometidos`).
  Dashboard, Reportes, "Mis cometidos" y la búsqueda por RUT muestran solo los del ambiente elegido; el correo semanal
  es solo de producción. El nombre que entrega el RRHH simulado solo se guarda si la persona no tenía nombre
  (nunca pisa el oficial).
- **Lo que no se separa**: la cola de cargas es común (corre una a la vez porque los dos ambientes usan el mismo Chromium del
  monitor) y el chatbot responde por N° de cometido sin mirar el ambiente.

## Flujo
```mermaid
sequenceDiagram
  participant U as Navegador (app.)
  participant B as Backend (api.)
  participant N as n8n
  participant C as Chromium del monitor
  participant M as RRHH, SSD y Firmador (VPN)
  participant P as PostgreSQL
  U->>U: lee la plantilla .xlsm (solo celdas; rechaza fórmulas)
  U->>B: POST /api/cometidos/validar (errores por fila)
  U->>B: POST /api/subir-cometidos (JSON de celdas)
  B->>P: crea la ejecución en la cola (en_cola)
  B->>N: si no hay otra en curso: filas validadas y normalizadas (JSON, red interna)
  B-->>U: 202 {ejecucionId, estado, posicion}
  N->>C: script cometido-completo.js por CDP (puerto 9222)
  C->>M: RRHH, SSD, RRHH, Firmador (visible en noVNC)
  N->>B: POST :3002/internal/ejecuciones/:id/resultado
  B->>P: guarda los cometidos
  B->>N: siguiente carga de la cola, si hay
  U->>B: consulta el estado (cada 3 s) y /api/kpis
```

## Qué hace la automatización en cada sistema
`n8n-workflows/scripts/cometido-completo.js`, una vez por fila:
1. **RRHH**: busca al funcionario por RUT (sin dígito verificador) en *Viáticos → Crear Cometido Individual*, llena
   fechas, objetivo, considerando, lugar, movilización, región, Atribución, TD5 e Imputación Presupuestaria, escribe en
   la línea presupuestaria cuántos días van a cada porcentaje (Fecha/Porc. Cometido de la planilla) y lee el monto que
   calcula RRHH (la planilla ya no lo trae). Deja la pestaña abierta sin el N° de Proceso SSD.
2. **SSD** (perfil Oficina de Partes; el de Secretarías, `ssdsec.mop.gov.cl`, ya no se usa): *Entrada → Crear Nuevos
   Documentos*, "A Trámite", firmado por la Unidad de RRHH y Administración, destinatario y "Enviado a" (obligatorio)
   Oficina de Partes, tipo "RESOLUCIÓN COMETIDO DE SERVICIO". Al grabar, SSD muestra el N° de Proceso en un alert.
3. **RRHH**, en la misma pestaña: completa el N° de Proceso, marca los días del cometido (Fecha Cometido N), graba (el N° de Cometido sale
   en el modal `#mensajeModal`) e imprime: la resolución se descarga como PDF en `/pdfs`.
4. **Firmador**: *Flujo → Enviar Documento a Flujo*, tipo "RESOLUCIÓN DE COMETIDO (OPV)", busca el documento por el
   N° de Proceso (trae la Materia), sube el PDF, agrega a las [personas que firman](#personas-que-firman) y crea el flujo con
   Oficina de Partes Valparaíso / "Resoluciones RCF Valparaíso".

Al crear el flujo, Firmador muestra un popup "Creación de flujo Correcto, Expediente NRO. #N" (primer flujo real el
2026-11-17): el script lee N de ese texto y presiona Aceptar. Si el popup no aparece en 30 s, el N° de Expediente queda
`null` (el flujo pudo quedar creado igual: revisarlo en Firmador).

El buscador de "Responsable de paso" no encuentra nombres escritos con tildes: el script teclea el nombre
sin tildes y elige solo la sugerencia con todas sus palabras (si calzan varias o ninguna, la fila falla).

### Personas que firman
Desde 2026-12-02 se configuran en la app, **Parámetros › Firmador (producción)** y **Parámetros › Firmador (QA)**:
cada uno con un nivel *Aprobador* y otro *Firmante*, y debajo una persona por registro (el nombre tal como aparece en
Firmador; las tildes se quitan solas). El flujo se arma con los aprobadores y luego los firmantes, en el orden en que se
crearon. El backend las manda con la carga y n8n las deja en el archivo que lee el script (nunca en el comando).
Si el ambiente no tiene ninguna, el script usa `FIRMADOR_PERSONAS` del `.env` (lo de antes). En QA, el Firmador
simulado acepta cualquier nombre de dos o más palabras, así que se puede agregar a alguien durante la demo.

## Piezas
- **Frontend** `features/xls-upload/`: descarga la plantilla oficial, lee el `.xlsm` (solo celdas: el VBA nunca se ejecuta; rechaza macros Excel 4.0,
  fórmulas y archivos renombrados) y muestra los errores por fila que devuelve el backend. Sigue la ejecución con enlaces
  al monitor y a n8n. Las reglas viven en `backend/src/services/validar-cometidos.js` (ver [backend/README.md](../backend/README.md#carga-de-cometidos-plantilla-oficial)).
- **Backend**: ver [`backend/README.md`](../backend/README.md).
- **Workflow de n8n** [`n8n-workflows/workflows/subir-cometidos.json`](../n8n-workflows/workflows/subir-cometidos.json):
  Webhook → `Preparar` (valida `ejecucion`) → guardar `/pdfs/cometidos-<id>.json` → ejecutar el script (y borrar el archivo,
  trae RUT) → armar resultado → informar al backend. Se importa y publica solo en cada arranque (`entrypoint-n8n.sh`):
  **un cambio hecho a mano en la interfaz de n8n se pierde al reiniciar el contenedor**, hay que hacerlo en el JSON del repo.
  El comando termina siempre en 0 para conservar el `stdout` (cada fila trae su `ok`)
  y se corrige la codificación latin1 del nodo Execute Command.
- **Monitor** `monitor.<dominio>`: noVNC; nginx redirige cualquier ruta a `/vnc_lite.html`. El Chromium se abre con
  `--remote-debugging-port=9222` y el script se conecta por CDP, por eso se ve el navegador moverse.
- Los scripts y workflows van **dentro de la imagen de n8n** (el deploy solo copia `docker-compose.yml`): un cambio
  en el script llega al servidor recién con el deploy del PR.

## Riesgo asumido
`NODES_EXCLUDE: "[]"` habilita **Execute Command** en el n8n de producción (decisión del líder del equipo, 2026-10-07).
Pendiente endurecer: Cloudflare Access, regla por IP o un ejecutor aparte que n8n llame por HTTP.

## Variables del servidor
En `n8n-workflows/.env` (plantilla en `n8n-workflows/.env.example`):
- `VPN_*` y un `VNC_PASSWORD` fijo (si queda vacío se genera uno nuevo en cada arranque).
- Credenciales: `RRHH_USUARIO`/`RRHH_CLAVE`, `SSD_USUARIO`/`SSD_CLAVE`, `FIRMADOR_USUARIO`/`FIRMADOR_CLAVE`.
- `FIRMADOR_PERSONAS`: respaldo de las [personas que firman](#personas-que-firman) si Parámetros no tiene ninguna,
  `"texto a buscar:ROL"` separado por `;` (roles APROBADOR, REVISOR, FIRMANTE).
- Trabas: `CONFIRMAR_RRHH_SSD=true` para grabar de verdad en RRHH y SSD; `CONFIRMAR_FIRMADOR=true` para crear el flujo
  de firmas (notifica a las personas que firman). Con `false`, la fila llena los formularios y termina con un error que
  lo indica, sin grabar.

n8n lee este archivo al arrancar: después de cambiarlo hay que recrear `n8n` (`docker compose up -d n8n`).

## Verificar en el servidor (`~/mop-cometidos`)
```bash
docker ps                                    # 6 contenedores Up
docker logs n8n 2>&1 | grep -i "importando\|Activated\|ADVERTENCIA"
docker logs backend --tail 10                # "BD lista"
docker exec n8n wget -qO- http://127.0.0.1:9222/json/version     # usar 127.0.0.1: con "localhost" puede probar IPv6 y fallar
docker exec n8n wget -qO- --post-data='{}' --header='Content-Type: application/json' \
  http://backend:3002/internal/ejecuciones/999999/resultado       # 404 esperado
```
Prueba por API:
```bash
# con un token de Administrador o Analista RRHH; carga.json = {"encabezados": [...14 títulos...], "filas": [[...], ...]}
curl -s -X POST "http://localhost:3000/api/cometidos/validar" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" --data-binary @carga.json
curl -s -X POST "http://localhost:3000/api/subir-cometidos?nombre=prueba.xlsx" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" --data-binary @carga.json
curl -s http://localhost:3000/api/ejecuciones/N      # en_proceso -> terminada
```

## Solución de problemas
| Síntoma | Qué revisar |
|---|---|
| Guardar muestra un error | `docker logs backend --tail 30`; que el workflow esté activo en n8n. |
| La ejecución queda `en_proceso` | La ejecución en n8n (en qué nodo quedó) y `docker logs n8n --tail 50`. |
| `con_errores` | El campo `error` de `GET /api/ejecuciones/:id` dice qué fila falló y por qué (p. ej. RRHH rechaza la línea presupuestaria o un día del cometido en fin de semana). |
| `Faltan variables de entorno: ...` | Completar `n8n-workflows/.env` y recrear `n8n`. |
| `...no grabado (CONFIRMAR_RRHH_SSD no está en true)` | Es la traba: se llenaron los formularios sin grabar. Poner `true` cuando corresponda. |
| `RRHH no reconoció el RUT` | El RUT no existe en RRHH o la sesión no entró (revisar usuario y clave). |
| Cometido con varios porcentajes | La planilla trae un porcentaje por día y el RPA escribe cuántos días van a cada columna de la línea presupuestaria. Con un solo porcentaje es lo ya probado en vivo; con varios aún no se prueba: si RRHH rechaza la línea, la fila queda como excepción con su mensaje. |
| La carga queda `en_cola` | Normal: hay otra en curso y empieza sola cuando termine (se ve en "Cola de cargas", también al volver a la página). Una carga en curso se da por colgada tras 20 min + 10 min por fila (cada cometido tarda ~6–7 min) y la siguiente parte igual; revisar en n8n. |
| Subir responde `409` | La cola ya tiene 10 cargas esperando. Esperar o quitar alguna de la cola. |
| `ECONNREFUSED ...:9222` o el monitor no se mueve | Puerto 9222 (comando de arriba); si `vpn-connector` se recreó, recrear también `n8n` (comparte su red). |
| Dashboard dice "Sin conexión con el backend" | El backend está caído o falla la BD. |
| En local, el backend no conecta a Postgres | El volumen `postgres_data` conserva la contraseña con la que se creó; no coincide con tu `.env` actual. |
