# Backend (EP-04 acotado)

Node 24 puro + **Prisma 7** (sobre `pg`) + `bcryptjs`, sin framework, ordenado en capas (ver [Estructura](#estructura)).
[`server.js`](server.js) solo arranca los dos servidores; el código está en [`src/`](src/).
**Autenticación**: usuarios y roles en PostgreSQL, claves con bcryptjs y token JWT HS256 (ver [Autenticación](#autenticación)).

## Estructura

```
backend/
├── server.js            arranque: puerto público (3000) e interno (3002), inicia la BD
├── prisma/              schema.prisma (tablas) y migrations/ (cambios versionados)
├── data/                catalogos.json (plantilla), claves-comunes.txt (política de contraseñas)
├── scripts/             hash-password.js (hash del admin inicial)
├── test/                node --test (npm test)
└── src/
    ├── config.js        variables de entorno y constantes
    ├── db/              prisma.js (cliente único), iniciar.js (migraciones y admin inicial al arrancar)
    ├── models/          SOLO acceso a datos (Prisma): usuario, rol, cometido, ejecucion
    ├── services/        reglas de negocio, sin req/res: auth, password-policy, rut,
    │                    validar-cometidos, usuarios, ejecuciones, cometidos (chatbot), n8n
    ├── controllers/     leen la request, llaman servicios/modelos y responden JSON
    ├── routes/          publico.js e interno.js: tabla de rutas y rol que exige cada una
    ├── middleware/      cors.js, roles.js
    └── http/            json(), leerJson() y el router mínimo (despachar)
```

Reglas para mantener el orden:
- **Acceso a datos solo en `models/`**, con Prisma. Cuando haga falta SQL (operaciones atómicas, locks), con
  `` prisma.$queryRaw`...${valor}` `` (parametriza solo); **nunca `$queryRawUnsafe` con texto armado**. Los `campos` de
  crear/editar usuario salen ya validados por el servicio, nunca directo del body.
- Los modelos devuelven objetos con los nombres de columna (snake_case): es el JSON que consume el frontend.
- **`services/` no conoce `req`/`res`**: recibe datos y devuelve resultados o errores. Así se prueba sin HTTP (`test/`).
- **`controllers/` no escribe SQL ni reglas**: traduce HTTP ↔ servicio.
- **Una ruta nueva** = una línea en `routes/publico.js` (o `interno.js`), con su rol vía `soloRoles(...)`.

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
| `POST /api/login` | `{usuario, clave}` (`usuario` = correo) → `200 {usuario, nombre, rol, token, expira}`, `401` credenciales malas, `403` usuario desactivado, `429` cuenta bloqueada (3 fallos) o IP bloqueada (10 fallos en 15 min), `503` si falta `JWT_SECRET`. |
| `GET /api/usuarios` | **Administrador.** Lista `{id, rut, nombre, email, rol, unidad, activo, bloqueado, ultimo_acceso, creado_en}` (nunca el hash). |
| `POST /api/usuarios` | **Administrador.** `{nombre, email, rut, rol, clave, unidad?, activo?}` → `201` con el usuario, `400` validación (RUT obligatorio con dígito verificador, [política de contraseñas](#política-de-contraseñas-owasp)), `409` correo/RUT duplicado. |
| `PUT /api/usuarios/:id` | **Administrador.** Body parcial con los mismos campos (`clave` cambia la contraseña; el RUT no se puede borrar) + `desbloquear: true`. No hay borrado: se desactiva. Un admin no puede desactivarse ni quitarse el rol. |
| `GET /api/roles` | **Administrador.** Roles disponibles. Otro rol → `403` en estas cuatro rutas. |
| `POST /api/cometidos/validar` | **Administrador / Analista RRHH.** JSON `{encabezados, filas}` (celdas de la hoja `Cometidos` de la plantilla) → `200 {ok, filas, errores, advertencias}`. Sin efectos. |
| `POST /api/subir-cometidos?nombre=` | **Administrador / Analista RRHH.** Mismo JSON. `400` con `errores` si no valida, `409` si la cola ya tiene 10 cargas esperando, `413` si pasa de 512 KB, `415` si no es JSON. Si valida: crea la ejecución en la **cola de cargas** (`en_cola`, con las filas normalizadas) y sus cometidos (`en_proceso`, con quién subió la carga). Si no hay otra en curso, la manda al webhook de n8n en el acto; si hay, espera su turno. Responde `202 {ejecucionId, estado, posicion, filas, advertencias}` (`estado` `en_proceso` o `en_cola`; `502` si n8n no la recibió). Ver [Carga de cometidos](#carga-de-cometidos-plantilla-oficial). |
| Header `X-Ambiente: qa` | **Solo Administrador** (otro rol o valor → producción). La subida va al workflow de QA (`N8N_WEBHOOK_URL_QA`, sistemas simulados de `legacy-mocks`) y KPIs, reportes y búsquedas de cometidos responden solo con datos de QA; `subir-cometidos`, `kpis` y `reportes` devuelven `ambiente`. Ver [../docs/e2e.md](../docs/e2e.md#ambiente-qa). |
| `GET /api/cola` | **Administrador / Analista RRHH.** Cola de cargas: `{activas, recientes}`. `activas` es la que corre y las que esperan, en orden; `recientes` son las 5 últimas terminadas en 24 h del ambiente de la sesión. Cada una trae `{id, estado, posicion, archivo, filas, subidaPor, creada, iniciada, terminada, error, puedeQuitar}`. La cola es común a los dos ambientes: una carga del otro ambiente sale como `otroAmbiente: true`, sin archivo ni usuario. La página de subida la consulta al volver, así que salir por error no pierde nada. |
| `DELETE /api/ejecuciones/:id` | **Administrador / Analista RRHH.** Quita una carga que sigue `en_cola` (queda `cancelada` y se borran sus cometidos). Solo quien la subió, o un Administrador. `404`, `403`, `409` si ya empezó. |
| `GET /api/ejecuciones/:id` | **Administrador / Analista RRHH.** Estado de la ejecución (`en_cola` con `posicion`, `en_proceso`, `terminada`, `con_errores`, `error`, `cancelada`) y sus filas `{numero_fila, rut, nombre, numero_proceso_ssd, numero_cometido_rrhh, numero_expediente_firmador, estado, excepcion}`. |
| `GET /api/kpis?days=` | **Administrador / Supervisor / Analista RRHH.** Cometidos de los últimos `2×days` días (hasta 2000). El frontend calcula los indicadores. |
| `GET /api/reportes?periodo=diario\|semanal` | **Administrador / Supervisor / Analista RRHH.** Totales por día (últimos 31) o por semana de lunes a domingo (últimas 12), en hora de Chile; solo períodos con cometidos. |
| `GET /api/reportes/:periodo/:aaaa-mm-dd` | **Administrador / Supervisor / Analista RRHH.** Cometidos de ese día o semana (cualquier fecha de la semana sirve) con su historial de etapas (`estados_proceso`) y operaciones por sistema (`log_operaciones`). `400` si el período o la fecha no son válidos. |
| `POST /api/reportes/enviar` | **Solo Administrador.** Envía ahora el correo del reporte (últimos 7 días, solo lunes a viernes, ambiente de la sesión) → `200 {estado, ambiente, desde, hasta, para, cometidos}`; `409` sin destinatarios, `429` si se envió hace menos de un minuto, `502` si falla Resend. Ver [Correo semanal](#base-de-datos). |
| `GET /api/parametros?padre=` | **Solo Administrador.** Un nivel del maestro de parámetros: `{ nivel, ruta, parametros }` (sin `padre` = nivel raíz; cada parámetro trae cuántos `hijos` tiene). |
| `POST /api/parametros` | **Solo Administrador.** `{ padre_id, nombre, valor }`. Nombre 1–100 caracteres (se puede repetir entre hermanos desde 2026-12-02; cada nivel se lista en orden de creación); valor opcional hasta 1000; sin saltos de línea; hasta 10 niveles. |
| `PUT /api/parametros/:id` | **Solo Administrador.** `{ nombre?, valor? }`. Un parámetro con `clave` (lo usa el sistema) solo cambia su valor, con el formato que exija esa clave. |
| `DELETE /api/parametros/:id` | **Solo Administrador.** `409` si tiene subniveles (se eliminan antes) y `400` si tiene `clave`. |
| `GET /api/mis-cometidos` | **Cualquier rol.** Cometidos procesados del RUT del usuario de la sesión → `200 {rut, cometidos: [{numero_cometido_rrhh, numero_expediente_firmador, numero_proceso_ssd, nombre, estado, creado_en, monto_clp, ambiente}]}`. Trae los de **producción y QA** (cada uno con su `ambiente`; el frontend marca "QA"), porque son solo los de la propia persona y Consulta no tiene el switch. Sin RUT en el usuario → `{rut: null, cometidos: []}`. El texto de `excepcion` solo va para los roles de abajo. |
| `GET /api/cometidos?rut=` | **Administrador / Supervisor / Analista RRHH.** Lo mismo para cualquier RUT (acepta puntos y guion), con `excepcion`. `400` si el RUT no es válido. |
| `GET /api/cometidos?dias=N` | **Administrador / Supervisor / Analista RRHH.** Todos los cometidos de los últimos N días (1 a 30), sin RUT, del ambiente de la sesión, con el `rut` y `excepcion` de cada uno (máximo 1000). `400` fuera de rango. Lo usa el botón "Últimos 30 días" de Mis cometidos. |
| `POST /api/chat` | **Administrador / Supervisor / Analista RRHH.** Proxy hacia el chatbot. |
| Cualquier otra ruta | `404 {error}` (con sesión; sin sesión, `/api/*` responde `401`). Un método no soportado en `/api/usuarios` o `/api/roles` responde `405` al Administrador. |

Puerto interno `3002` (**no está en `ports:` del compose**, solo alcanzable desde la red de Docker):
`POST /internal/ejecuciones/:id/resultado`, que llama el workflow de n8n al terminar (y despacha la siguiente carga de la cola; además el backend revisa la cola cada 60 s y al arrancar, por si una carga quedó colgada), y
`GET /api/cometidos/:id` (cometido por N°, desde la BD; `404` si no existe), que usa el chatbot. No exigen token.

## Base de datos
Esquema en [`prisma/schema.prisma`](prisma/schema.prisma), cambios versionados en [`prisma/migrations/`](prisma/migrations/).
Al arrancar, el backend aplica las migraciones pendientes (`prisma migrate deploy`, reintenta hasta que PostgreSQL
responda) y crea el admin inicial si no hay usuarios. Modelo completo en [`../docs/mer.md`](../docs/mer.md):
- `ejecuciones`: una por archivo subido (`estado`, `duracion_ms`, `error`). Es también la tabla `cargas` del MER
  (se unificó para no duplicarla): `usuario_id`, `tamano_bytes`, `hash_sha256`, `total_filas`, opcionales porque
  las ejecuciones anteriores no los tienen.
- `estados_proceso`, `log_operaciones`, `alertas`, `reportes_diarios`: según el MER (historial de etapas, operaciones
  del RPA por sistema, alertas de saldo TD5 / excepción técnica, reporte diario). `estados_proceso` guarda cada cambio
  de estado de un cometido. `log_operaciones` guarda, por cometido, lo que hizo el RPA en cada sistema en orden
  (RRHH → SSD → RRHH → Firmador): `EXITOSO` con el número obtenido y, si la fila falló, el `ERROR` del sistema
  donde se cortó (lo arma [`src/services/operaciones-rpa.js`](src/services/operaciones-rpa.js) desde el resultado
  de n8n, con los `pasos` que informa el script), más el cambio de nombre que trae RRHH. Cada operación queda
  enlazada (`reporte_id`) al `reportes_diarios` del día de Chile, que se crea en `PENDIENTE` y recalcula
  `total_exitosas` / `total_errores` con cada resultado; si ese reporte ya no está `PENDIENTE`, la operación queda
  con `reporte_id` NULL (no informada). `alertas` todavía no se usa.
- **Correo semanal del reporte** ([`src/services/reporte-semanal.service.js`](src/services/reporte-semanal.service.js)):
  uno por semana, no diario, para ahorrar envíos de Resend (el día a día se ve en la pestaña Reportes). Solo cuenta
  días hábiles (lunes a viernes). El backend revisa cada hora; desde el **viernes 19:00** (hora de Chile, decisión
  del cliente 2026-12-02) envía los días de sábado a viernes, o sea lunes a viernes de esa semana, si alguno de sus
  `reportes_diarios` de producción sigue `PENDIENTE`, y los marca `ENVIADO` con el id de Resend, o `FALLIDO` con el
  error (se reintenta cada hora solo ese viernes). No se duplica al reiniciar, y una semana sin reportes no envía nada.
  Un cometido procesado en sábado o domingo no entra al correo (su día queda `PENDIENTE`).
  **Botón "Enviar reporte ahora"** (pestaña Reportes, solo Administrador, `POST /api/reportes/enviar`): de hoy hacia
  atrás 7 días, solo hábiles, del ambiente de la sesión (en QA el asunto parte con `[QA]`). No cambia el estado de
  los `reportes_diarios` ni el envío del viernes; uno por minuto como máximo.
  Destinatarios: parámetro **Parámetros › Reporte semanal › Destinatarios**: un subnivel por persona con el correo como valor (también sirven correos separados por coma en el valor del propio parámetro; los que no son correo se ignoran). Sin ninguno = no
  se envía. En local (`CORREO_MODO=consola`) el correo sale en `docker compose logs backend`.
- `parametros`: maestro de parámetros en árbol (`padre_id` NULL = raíz), editable desde la app (solo Administrador).
  Un nivel con subniveles no se elimina (FK `RESTRICT`). `clave` la ponen solo las migraciones para los parámetros
  que lee el sistema (hoy `reporte_semanal` y `reporte_semanal.destinatarios`): no se renombran ni se eliminan.
  Sus `id` son `bigint` (salvo `reportes_diarios`):
  Prisma los entrega como `BigInt`, que `JSON.stringify` no serializa; convertirlos en el modelo antes de responder.
- `persona`: `rut` (UK, `12345678-K`, obligatorio) y `nombre`. Es el funcionario de los cometidos, el usuario del
  sistema o ambos. El nombre oficial es el de RRHH: la planilla trae solo el RUT, así que un funcionario nuevo queda con
  `nombre` NULL hasta que el RPA lo lee de RRHH (se muestra su RUT mientras tanto). Los usuarios siempre lo tienen.
- `cometidos`: uno por fila de la planilla (`ejecucion_id` + `numero_fila` UK), con su `persona_id`. Se crea al subir
  (`en_proceso`, con los datos de la planilla) y el resultado de n8n lo completa: `numero_proceso_ssd` (UK),
  `numero_cometido_rrhh`, `numero_expediente_firmador`, `en_firma` o `excepcion`. `estado` es el enum `estado_cometido`.
  Una fila sin resultado (o con el de otro RUT) queda en `excepcion` y la ejecución pasa a `con_errores`, aunque n8n
  haya informado bien las demás.
  `monto_clp` y `saldo_td5_clp` son `bigint`: el modelo los convierte a número antes de responder.
- `roles`: `Administrador`, `Supervisor`, `Analista RRHH`, `Consulta` (sembrados con `ON CONFLICT DO NOTHING`).
- `usuarios`: según el MER (`persona_id` UK, `email` UK en minúsculas, `password_hash` bcrypt, `activo`,
  `intentos_fallidos`, `bloqueado_hasta`, `ultimo_acceso`, `creado_en`, `actualizado_en`) + `unidad`,
  `email_verificado_en` y `sesiones_desde`. `password_hash` es NULL mientras la persona no use su invitación. El RUT y el nombre
  están en `persona`; la API los sigue entregando en el usuario. Solo el superusuario del `.env` no tiene persona (se
  muestra como "Administrador").
  Cambiar el RUT de un usuario al de una persona que ya existe lo asocia a ella **sin renombrarla** (su nombre es el
  de RRHH y está en sus cometidos), salvo que en el mismo cambio se edite también el nombre.
- `tokens_correo`: enlaces enviados por correo (solo el SHA-256 del token), ver "Invitación y verificación de correo".

### Migraciones (Prisma)
Para cambiar tablas **nunca** se edita la BD a mano ni una migración ya commiteada (Prisma guarda su checksum):
1. Editar `prisma/schema.prisma`.
2. Generar la migración contra la BD local (con `docker compose up -d postgres` corriendo), desde la raíz del repo:
   ```
   docker compose run --rm --build --no-deps -v ./backend/prisma:/app/prisma backend npx prisma migrate dev --create-only --name agregar_algo
   ```
   Queda en `prisma/migrations/<fecha>_agregar_algo/migration.sql`: **revisar el SQL** (renombrar una columna Prisma lo
   escribe como borrar + crear, y se pierden datos; corregirlo a `RENAME COLUMN` a mano antes del commit).
   Con Node 24 local también sirve `npm run migracion:nueva -- agregar_algo` en `backend/`.
3. `docker compose up --build backend`: la aplica al arrancar. En producción pasa lo mismo con el deploy.

La CI (`migraciones = schema.prisma`) aplica las migraciones en una BD vacía y falla si `schema.prisma` no coincide
con ellas, o sea, si alguien cambió el esquema sin su migración.

**`0_init`** es el esquema que existía antes de Prisma y es idempotente. Una BD creada antes de Prisma (producción, o
un volumen local antiguo) no tiene la tabla `_prisma_migrations` y `migrate deploy` la rechaza (P3005): el backend la
detecta, ejecuta `0_init`, la marca como aplicada y sigue ([`src/db/iniciar.js`](src/db/iniciar.js)). No hay pasos manuales.

El CHECK `email = lower(email)` de `usuarios` no se puede expresar en `schema.prisma`: vive en `0_init` y la BD lo
sigue aplicando.

## Variables de entorno
`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` (si `DB_NAME`/`DB_USER` vienen vacíos se usa `postgres`),
`N8N_WEBHOOK_URL` (por defecto `http://vpn-connector:5678/webhook/subir-cometidos`: n8n comparte la red de `vpn-connector`),
`N8N_WEBHOOK_URL_QA` (por defecto `http://vpn-connector:5678/webhook/subir-cometidos-qa`, ambiente QA),
`CHATBOT_URL`, `PORT`, `INTERNAL_PORT`, `JWT_SECRET` (mínimo 32 caracteres), `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`.

## Autenticación
La protección está en el backend (el frontend estático solo redirige y oculta el menú de usuarios a quien no es admin).
- Login por **correo** + clave. Claves con `bcryptjs` (costo 10, JS puro: sin compilación nativa en ARM).
- **Primer administrador**: si `usuarios` está vacía al arrancar, se crea con `ADMIN_EMAIL` + `ADMIN_PASSWORD_HASH`.
  El hash se genera con `docker compose exec backend node scripts/hash-password.js` (pide la clave dos veces sin mostrarla;
  o `node backend/scripts/hash-password.js` tras `npm install` en `backend/`). En el `.env` va entre comillas simples
  porque tiene `$`: `ADMIN_PASSWORD_HASH='$2a$10$...'`. Una vez creado, esas variables ya no se usan.
- El token dura 8 h y va firmado con `JWT_SECRET`. En cada request se revisa en la BD que el usuario siga activo
  y con el correo verificado, y se toma su rol actual: desactivar a alguien o cambiarle el rol rige de inmediato.
- **Cierre de sesiones** (`usuarios.sesiones_desde`): cambiar la clave con un enlace, cambiar el correo o desactivar
  la cuenta invalida todos los tokens emitidos hasta ese segundo. Sin esto, un token robado seguía sirviendo tras
  cambiar la clave, y reactivar una cuenta revivía sus tokens viejos.
- Bloqueos: 3 claves malas seguidas bloquean la **cuenta** 15 min (un admin puede desbloquearla); además, 10 fallos
  desde una **IP** en 15 min la bloquean (memoria del proceso, frena a quien prueba correos inexistentes).
- **Falla cerrado**: si falta `JWT_SECRET` (o es corto), el login responde `503` y todo `/api/*` `401`.

### Invitación y verificación de correo
El administrador **no define claves**. Crear un usuario le envía al correo un enlace de un solo uso
([`src/services/enlaces.service.js`](src/services/enlaces.service.js)); con él la persona define su clave, y eso
prueba que el correo es suyo (`usuarios.email_verificado_en`). Sin correo verificado no se puede iniciar sesión.
- Tipos de enlace según la cuenta: `invitacion` (sin clave aún), `verificacion` (el admin le cambió el correo: solo
  lo confirma, la clave no cambia) y `clave` (cuenta verificada: "Nueva contraseña" en el mantenedor; la clave anterior
  sirve hasta que use el enlace).
- Token de 32 bytes al azar que viaja **solo en el correo**, en el fragmento del enlace (`definir-clave.html#t=...`,
  no llega a Cloudflare ni a nginx). En `tokens_correo` se guarda su SHA-256, el correo de destino, quién lo pidió y
  cuándo vence (**48 h**). Cada enlace nuevo anula los anteriores del usuario; usarlo anula el resto.
- Rutas públicas: `POST /api/enlace/consultar {token}` y `POST /api/enlace/usar {token, clave}`, con el mismo límite
  por IP que el login. Admin: `POST /api/usuarios/:id/enlace` (reenviar).
- **Tope de 20 enlaces por hora** entre todos los admins (`MAX_ENLACES_POR_HORA`): frena la creación masiva de cuentas
  con una sesión de admin robada. Crear un usuario con el tope alcanzado responde `429`.
- Cambiar el correo de alguien lo deja sin verificar: su sesión se corta de inmediato y no entra hasta confirmar la
  nueva dirección. Un admin no puede cambiar su propio correo (otro admin, o `psql`).
- Si el correo no sale (Resend caído, sin configurar), el usuario igual se crea/guarda y la respuesta trae `aviso`;
  se reintenta con "Reenviar invitación".
- Envío: API HTTP de **Resend** con `fetch` ([`src/services/correo.service.js`](src/services/correo.service.js)),
  variables `CORREO_API_KEY` y `CORREO_REMITENTE`. En local (`CORREO_MODO=consola`, lo pone el override) el correo
  se escribe en `docker compose logs backend`.
- Los usuarios que existían antes de esta función quedaron verificados en la migración `verificacion_correo`.

### Segundo factor (MFA TOTP)
Obligatorio para **todos los roles** en producción (`MFA_OBLIGATORIO`, por defecto `true`). En local el override lo deja
opcional: se entra con `demo@local.test` sin teléfono y cada persona puede activarlo en "Mi cuenta".
- **Login en dos pasos.** Con la clave correcta, `POST /api/login` ya no entrega la sesión, sino
  `{ mfa: "codigo" | "enrolar", desafio }`: un token de 5 min firmado con una clave **derivada distinta** de la de
  sesión, que solo sirve para `/api/mfa/*` (`sesionDeRequest` lo rechaza). Luego:
  - `POST /api/mfa/verificar {desafio, codigo}` → sesión. El código es el de 6 dígitos de la app o uno de recuperación.
  - Primera vez: `POST /api/mfa/enrolar {desafio}` → `{secreto, uri}` (QR) y `POST /api/mfa/activar {desafio, codigo}` →
    10 códigos de recuperación + sesión. Con un desafío **no** se puede reemplazar un MFA ya activo (409).
- **TOTP con `crypto`** ([`src/services/totp.js`](src/services/totp.js), RFC 6238: HMAC-SHA1, 6 dígitos, 30 s, ±1 paso).
  Un código ya aceptado no se acepta de nuevo (`usuarios.totp_ultimo_paso`).
- **Secreto cifrado** con AES-256-GCM ([`src/services/mfa-cripto.js`](src/services/mfa-cripto.js)), clave derivada de
  `MFA_ENC_KEY` y el id del usuario como dato autenticado. Los 10 **códigos de recuperación** (de un solo uso) se guardan
  como HMAC en `codigos_recuperacion`. Un `pg_dump` solo no sirve para generar códigos ni para usar uno de recuperación.
- **Fuerza bruta:** cada código equivocado cuenta para el bloqueo de la cuenta (3 → 15 min) y de la IP. La clave correcta
  **no** reinicia el contador hasta pasar el segundo factor.
- **Mi cuenta** (`frontend/features/cuenta`, cualquier rol): `GET /api/cuenta`; `POST /api/cuenta/mfa/enrolar {codigo}` y
  `/activar {codigo}` para cambiar de teléfono (pide un código actual o de recuperación; el anterior sirve hasta
  confirmar; al confirmar se cierran las demás sesiones); `/codigos {codigo}` regenera los códigos (solo con código de
  la app); `/desactivar` solo si el MFA no es obligatorio. Un código equivocado responde `400` (no `401`, que en el
  frontend cierra la sesión).
- **Administrador:** "Restablecer MFA" en el mantenedor (`POST /api/usuarios/:id/restablecer-mfa`) borra el MFA de otra
  persona y cierra sus sesiones; en su próximo login lo vuelve a configurar.
- **QR en el navegador** con `frontend/shared/vendor/qrcode-generator.js` (versión fija): el secreto no va a ningún servicio externo.
- **Falla cerrado:** sin `MFA_ENC_KEY` válida (64 hex) y con el MFA obligatorio, el login responde `503`. Si se pierde o
  cambia `MFA_ENC_KEY`, ningún secreto se puede descifrar y todos deben restablecerse: respaldarla junto a `JWT_SECRET`.
- Depende de la **hora del servidor**: `timedatectl` debe decir `System clock synchronized: yes`.

### Recuperar contraseña ("¿Olvidaste tu contraseña?")
Siempre exige **acceso al correo + segundo factor** (con solo el teléfono o solo el correo no se cambia la clave).
- `POST /api/recuperar {email}` → siempre `200 {ok: true}`, exista o no la cuenta; el envío va en segundo plano para
  que el tiempo de respuesta tampoco lo revele. El login muestra "Si `abc`xxxxx existe como correo electrónico, recibirás
  un enlace…" (3 letras de lo escrito y censura de largo fijo). Solo envía a cuentas activas, verificadas y con clave
  (una invitación pendiente se reenvía desde el mantenedor). Límites: 5 pedidos por IP cada 15 min (`429`), un correo
  cada 2 min por cuenta (en silencio) y el tope global de 20 enlaces/hora.
- El enlace (`tipo = 'recuperacion'` en `tokens_correo`) vence a los **30 min** y abre `definir-clave.html`, que con
  `POST /api/enlace/consultar` sabe si la cuenta tiene MFA.
- Con MFA: `POST /api/enlace/verificar {token, codigo}` → `{permiso, factor}`. La página pide el código de la app y
  ofrece desde el inicio "Perdí mi teléfono" para usar un código de recuperación; **tras 3 fallos solo acepta uno de
  recuperación** (`solo_recuperacion`), y **tras 6 el enlace se anula**. Los fallos se
  cuentan en el enlace (`tokens_correo.intentos`) y en la IP, no en la cuenta: si no, el bloqueo de 3 intentos
  impediría pasar al código de recuperación. El `permiso` (10 min, firmado con la clave derivada de los desafíos y
  ligado a ese enlace) se manda a `POST /api/enlace/usar {token, clave, permiso}`; sin él responde `403`.
- Al cambiar la clave se cierran todas las sesiones. Si se pasó con un **código de recuperación**, se borran la app y
  los códigos (`configurar_mfa: true`) y en el próximo login se vuelve a enrolar. Con el código de la app el MFA se conserva.
- Sin MFA (cuenta que aún no lo configura): basta el enlace y se enrola en el siguiente login.

### Carga de cometidos (plantilla oficial)
- La plantilla (`frontend/plantillas/plantilla-cometidos.xlsm`, con macros) y sus listas salen de [`data/catalogos.json`](data/catalogos.json): columnas, regiones, tipos de movilización, atribuciones, TD5 y porcentajes de viático. Al cambiar el catálogo, regenerar con `python scripts/plantilla/generar_plantilla.py` (la CI lo verifica). Las macros: ver [scripts/README.md](../scripts/README.md).
- [`src/services/validar-cometidos.js`](src/services/validar-cometidos.js) es la validación que manda; el frontend solo lee las celdas. Reglas: encabezados exactos; 1–200 filas; texto con lista permitida de caracteres y sin `= + - @` al inicio, `;` ni saltos de línea; RUT con DV; fechas `dd-mm-aaaa` con término ≥ inicio; Considerando `sigla_DIA n persona, …_razones DS[_razón aparte]` (solo el formato, no se cruza con los días); por cada día un par Fecha Cometido N / Porc. Cometido N tras Considerando: los primeros Días pares llenos (fechas dentro del rango, sin repetir; porcentaje de la lista) y el resto vacíos; con 1 día solo el porcentaje y Fecha Inicio = Fecha Término; sin Monto (lo calcula RRHH y llega con el resultado del RPA); origen/región/movilización/atribución/TD5 del catálogo; un RUT no puede tener cometidos que se traslapen.
- Pruebas: `npm test` (node:test, sin dependencias).

### Política de contraseñas (OWASP)
Se valida en el backend ([`src/services/password-policy.js`](src/services/password-policy.js)), en `POST /api/enlace/usar` y en `scripts/hash-password.js`.
La página del enlace ([`frontend/shared/js/clave.js`](../frontend/shared/js/clave.js)) solo repite el largo y los datos del usuario para avisar antes de enviar.
- **12 a 64 caracteres**. Se acepta cualquier carácter imprimible (espacios, tildes, ñ). **No** se exigen mayúsculas/números/símbolos:
  una frase de varias palabras es más segura que `P@ssw0rd!`. Se normaliza a Unicode NFKC al guardar y al comparar.
- bcrypt solo usa 72 **bytes**: una clave con muchos emoji que los supere se rechaza en vez de truncarse sin aviso.
- **Lista de bloqueo**: ~47 mil contraseñas filtradas reales de 12+ caracteres ([`data/claves-comunes.txt`](data/claves-comunes.txt),
  de SecLists: xato-net top 1M + NCSC top 100k, en minúsculas). Tampoco puede contener el nombre, el correo o el RUT del usuario,
  palabras de la plataforma (`mop`, `cometido`, `duoc`, `ministerio`…) ni ser repetitiva (menos de 5 caracteres distintos).
- **Sin rotación obligatoria**: solo se cambia ante sospecha de filtración.
- Las claves ya guardadas siguen sirviendo aunque no cumplan; la política rige al crear o cambiar una clave.
- El **RUT es obligatorio** al crear un usuario (con dígito verificador). Solo el administrador inicial puede quedar sin RUT,
  porque se crea desde el `.env`; se le agrega editándolo en el mantenedor.
- Local: `docker-compose.override.yml` trae `demo@local.test` / `demo-cometidos`. Producción: solo en el `.env` del servidor.

### Recuperar el acceso de administrador
- Cuenta bloqueada: se libera sola a los 15 min, o otro Administrador usa "Desbloquear" en el mantenedor.
- Clave olvidada con otro Administrador disponible: él usa "Nueva contraseña" en el mantenedor y llega un enlace al correo.
- Ningún Administrador puede entrar: cambiar `ADMIN_*` **no sirve** (la tabla ya tiene usuarios). En el servidor:
  ```bash
  cd ~/mop-cometidos
  docker compose -f docker-compose.yml exec backend node scripts/hash-password.js
  docker compose -f docker-compose.yml exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "${POSTGRES_DB:-$POSTGRES_USER}"'
  ```
  ```sql
  UPDATE usuarios SET password_hash = '$2a$10$...',
    activo = true, intentos_fallidos = 0, bloqueado_hasta = NULL, email_verificado_en = now(),
    rol_id = (SELECT id FROM roles WHERE nombre = 'Administrador'), actualizado_en = now()
  WHERE email = 'correo@dominio.cl';
  ```
  Debe responder `UPDATE 1` (si es `0`, el correo no existe: `SELECT id, email, activo FROM usuarios;`). No hace falta reiniciar.
- **Perdió el teléfono y los códigos de recuperación (MFA):** otro Administrador usa "Restablecer MFA" en el mantenedor.
  Si es el único Administrador, en `psql`:
  ```sql
  DELETE FROM codigos_recuperacion WHERE usuario_id = (SELECT id FROM usuarios WHERE email = 'correo@dominio.cl');
  UPDATE usuarios SET totp_secreto = NULL, totp_secreto_pendiente = NULL, totp_activo_desde = NULL,
    totp_ultimo_paso = NULL, sesiones_desde = now(), actualizado_en = now()
  WHERE email = 'correo@dominio.cl';
  ```
  En el próximo login vuelve a configurar la app autenticadora.

## Probar en local
```bash
docker compose up -d --build backend postgres
curl -s localhost:3000/health
TOKEN=$(curl -s localhost:3000/api/login -H 'Content-Type: application/json' \
  -d '{"usuario":"demo@local.test","clave":"demo-cometidos"}' | sed 's/.*"token":"\([^"]*\)".*/\1/')
curl -s "localhost:3000/api/kpis?days=90" -H "Authorization: Bearer $TOKEN" | head -c 300
curl -s localhost:3000/api/usuarios -H "Authorization: Bearer $TOKEN"
```
Invitación en local: crear un usuario en el mantenedor (`http://localhost:8080`) y copiar el enlace del log:
`docker compose logs backend | grep -A6 "modo consola"`.
Flujo completo (con n8n y el monitor): ver [`../docs/e2e.md`](../docs/e2e.md).
