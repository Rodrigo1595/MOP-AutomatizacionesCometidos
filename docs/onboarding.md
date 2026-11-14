# Onboarding

Guía de arranque para Roberto y Evelyn. Aquí está lo que necesitas para programar tu parte; la infraestructura (servidor, CI/CD, Cloudflare) la lleva el líder de equipo.

## Setup (una sola vez)

```bash
git clone <url-del-repo>
cd MOP-AutomatizacionesCometidos
cp .env.example .env
cp n8n-workflows/.env.example n8n-workflows/.env
```

Completa ambos `.env`:
- **VPN y sistemas del MOP**: `VPN_*` y las credenciales de RRHH, SSD y Firmador de `n8n-workflows/.env` pueden quedar vacías si no vas a correr la automatización: `docker-compose.override.yml` desactiva la conexión automática de la VPN. El resto de la app (login, carga, dashboard, chatbot) funciona sin ellas.
- **Resto** (`DB_*`, `JWT_SECRET`, `N8N_ENCRYPTION_KEY`): necesitan un valor, pero en local sirve cualquier texto. `JWT_SECRET` pide al menos 32 caracteres (el override trae uno de desarrollo).

```bash
docker compose up -d --build
docker compose ps
```

El `--build` es importante: sin él, Docker puede bajar la imagen publicada en GHCR en vez de construir tu código local.

Con el stack arriba, entras a `http://localhost:8080` con el administrador de desarrollo `demo@local.test` / `demo-cometidos`. Las URLs de los demás servicios están en el [README](../README.md#levantarlo-en-local).

## Convenciones (ya decididas, no reabrir sin razón nueva)

- **Ramas**: `feature/EP-XX-descripcion-breve` para trabajo de una épica; `fix/`, `chore/` y `docs/` para arreglos, tareas y documentación.
- **PR hacia `main`**, sin push directo. La CI corre en cada PR y construye (amd64 y arm64) solo las imágenes de los servicios que cambiaste.
- **`bcryptjs`, no `bcrypt` nativo**: el backend corre en laptops x86 y en un servidor ARM, y `bcrypt` nativo exige compilar por arquitectura. `bcryptjs` es JavaScript puro y funciona igual en ambas.
- **Versiones fijas** en las imágenes base y en las dependencias críticas (ver [CLAUDE.md](../CLAUDE.md)). Si cambias una, hazlo en un PR aparte.
- **Nunca commitear `.env` ni credenciales.** Si agregas una variable, actualiza el `.env.example` correspondiente en el mismo PR.

## Roberto: EP-02 (RPA Legacy) y EP-08 (Chatbot)

### EP-02: automatización RRHH, SSD y Firmador

Carpeta: [`n8n-workflows/`](../n8n-workflows/README.md). El contenedor `n8n` comparte red con `vpn-connector` (`network_mode`) y se conecta por CDP al Chromium que se ve en el monitor.

- **n8n en local**: `http://localhost:5678`. El primer arranque te pide crear un usuario administrador en la propia interfaz (n8n 2.x tiene sus propias cuentas; no usa variables del `.env` para entrar).
- **Monitor visual (noVNC)**: `http://localhost:6080`. Cualquier ruta redirige a `/vnc_lite.html`. La clave es `VNC_PASSWORD` del `.env`; si la dejas vacía, se genera una al azar y aparece en los logs.
- **Scripts de Playwright**: `n8n-workflows/scripts/`. En local se montan desde el repo (editas sin reconstruir); en producción van dentro de la imagen de n8n, porque el deploy solo copia `docker-compose.yml` al servidor.
- **Workflows**: `n8n-workflows/workflows/`. Se importan y publican solos en cada arranque, así que un cambio hecho a mano en la interfaz de n8n se pierde al reiniciar: cámbialo en el JSON del repo. El flujo completo está en [e2e-demo.md](e2e-demo.md).
- **La automatización corre solo contra los sistemas reales** (RRHH, SSD y Firmador), con la VPN conectada (`conecta.mop.gob.cl`) y las credenciales en `n8n-workflows/.env`. Ya no hay sistemas emulados: las páginas de `legacy-mocks` se eliminaron el 2026-11-14. Prueba en el servidor o pide acceso temporal a la VPN.
- **Trabas**: sin `CONFIRMAR_RRHH_SSD=true` la automatización llena RRHH y SSD pero no graba, y sin `CONFIRMAR_FIRMADOR=true` no crea el flujo de firmas (que notifica a las personas que firman). Úsalas en `false` mientras pruebas.
- La imagen de `vpn-connector` parte de Debian 13 (trixie), que trae Chromium en sus repositorios oficiales para amd64 y arm64. Antes usaba Ubuntu 22.04 con un PPA de terceros, y la imagen dejó de construirse cuando Launchpad cayó (2026-10-21).

### EP-08: chatbot de consultas

Carpeta: [`chatbot/`](../chatbot/). Funciona de punta a punta: `server.js` decide la respuesta por palabras clave y usa Ollama (`llama3.2:3b`) solo para redactar el estado de un cometido con los datos reales del backend. El contrato y las razones de ese diseño están en [chatbot-api.md](chatbot-api.md).

- Ollama escucha en el puerto `11434` **dentro** del contenedor y no se publica. El navegador le habla al backend (`POST /api/chat`) y el backend al chatbot (`http://chatbot:3001`). Para probar el chatbot directo, usa `http://localhost:3001`.
- La primera vez baja el modelo (~2 GB) y puede tardar varios minutos. Queda en el volumen `ollama_data`.
- Pendiente: historial de conversación, autorización por cometido (depende de EP-04) y KPIs reales. El alcance quedó confirmado el 2026-10-05; confírmalo con el equipo antes de ampliarlo.

## Evelyn: EP-04 (Backend y API REST)

Carpeta: [`backend/`](../backend/README.md). Node sin framework, en capas, con Prisma sobre PostgreSQL. Ya tiene login con usuarios y roles, mantenedor de usuarios, validación de las cargas, KPIs, proxy al chatbot y recepción de los resultados de n8n. Lo que falta del modelo de datos (`cargas`, `estados_proceso`, `log_operaciones`, `alertas`, `reportes_diarios`) está en [CLAUDE.md](../CLAUDE.md).

- **Puerto**: el backend escucha en `3000`. Si necesitas otro, avisa para actualizar también `scripts/cloudflared-config.example.yml` y el Tunnel.
- **Dockerfile**: Node con versión fija (hoy `node:24.22.1-alpine`) u otra imagen que exista para arm64 y amd64. Evita dependencias con binarios nativos sin verificar que compilan en arm64.
- **Postgres**: el contenedor `postgres` es alcanzable en `postgres:5432` desde la red Docker (`DB_HOST=postgres`). Las credenciales vienen de tu `.env`.
- **Tablas**: se definen en `backend/prisma/schema.prisma`, y cada cambio es una migración de Prisma que el backend aplica al arrancar (cómo crearla: [backend/README.md](../backend/README.md#migraciones-prisma)). La CI falla si el esquema y las migraciones no coinciden.
- **Autenticación**: JWT y `bcryptjs`, con `JWT_SECRET` en tu `.env`. Las reglas de contraseñas y de bloqueo están en el README del backend.

## Dudas o bloqueos

Si algo de esta guía no coincide con lo que ves en el repo (rutas movidas, puertos distintos), probablemente cambió después de escribirse. Avisa al líder de equipo antes de asumir.
