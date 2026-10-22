# Onboarding

Guía de arranque para Roberto y Evelyn. La infraestructura (Docker, servidor, CI/CD, Cloudflare) es responsabilidad del líder de equipo — aquí solo lo que necesitas para programar tu parte.

## Setup general (una sola vez)

```bash
git clone <url-del-repo>
cd MOP-AutomatizacionesCometidos
cp .env.example .env
cp n8n-workflows/.env.example n8n-workflows/.env
```

Completa ambos `.env` — para desarrollo local no necesitas las credenciales reales de la VPN del MOP (`VPN_SERVER`/`VPN_USER`/`VPN_PASSWORD` en `n8n-workflows/.env` pueden quedar vacíos, `docker-compose.override.yml` ya desactiva la conexión VPN automática en local). El resto de las variables (`DB_*`, `JWT_SECRET`, `N8N_ENCRYPTION_KEY`) sí necesitan un valor — para desarrollo pueden ser cualquier string, no tienen que coincidir con producción.

```bash
docker compose up -d --build
```

El `--build` es importante: sin él, Docker puede intentar bajar la imagen ya publicada en GHCR en vez de construir desde tu código local.

Verifica que todo levantó:
```bash
docker compose ps
```

## Convenciones del proyecto (ya decididas, no reabrir sin razón nueva)

- Ramas: `feature/EP-XX-descripcion-breve` (ver tu épica abajo).
- PR hacia `main`, no push directo. CI (`ci.yml`) corre automático en cada PR — build de todos los Dockerfiles en amd64 y arm64.
- **`bcryptjs`, no `bcrypt` nativo** — el backend corre en contenedores multi-arch (amd64 en laptops, arm64 en el servidor), y `bcrypt` nativo requiere compilación específica por arquitectura. `bcryptjs` es puro JS, funciona igual en ambas sin configuración extra.
- Nunca commitear `.env` reales ni credenciales — si agregas una variable nueva, actualiza el `.env.example` correspondiente en el mismo PR.

## Roberto — EP-02 (RPA Legacy) y EP-08 (Chatbot)

### EP-02: Automatización RRHH/SSD/Firmador

Carpeta: [`n8n-workflows/`](../n8n-workflows/). El contenedor `n8n` corre en la misma red que `vpn-connector` (comparten `network_mode`), con Playwright preinstalado apuntando a Chromium vía CDP.

- UI de n8n en local: `http://localhost:5678` (usuario/password los que pusiste en `n8n-workflows/.env`, claves `N8N_BASIC_AUTH_USER`/`N8N_BASIC_AUTH_PASSWORD` — aunque n8n hoy usa su propio sistema de cuentas, esas variables quedan como referencia histórica, el primer arranque te pide crear un usuario admin directo en la UI).
- Monitor visual (noVNC, para ver el navegador controlado por Playwright): `http://localhost:6080` (cualquier ruta redirige a `/vnc_lite.html`).
- Scripts de Playwright/OCR: `n8n-workflows/scripts/`. En local se montan como volumen `/scripts` (el override los trae del repo, así editas sin reconstruir); **en producción van dentro de la imagen** de n8n, porque el deploy solo copia `docker-compose.yml` al servidor. Workflows de n8n versionados en `n8n-workflows/workflows/` (se importan y publican solos al arrancar). Flujo completo de la demo en [e2e-demo.md](e2e-demo.md).
- **Sin la VPN real conectada**, los nodos que necesitan llegar a RRHH/SSD (dominio `conecta.mop.gob.cl`) no van a completar en tu laptop — desarrolla la lógica del workflow y pruébala contra el servidor cuando esté lista, o pide acceso temporal a la VPN si necesitas iterar rápido contra los sistemas reales.
- `n8n-workflows/Dockerfile` (el de `vpn-connector`) usa Debian 13 (trixie), que trae Chromium en sus repositorios oficiales para amd64 y arm64 (antes era Ubuntu 22.04 + un PPA de Launchpad, que dejaba de compilar cuando Launchpad se caía)s al reconstruir localmente.

### EP-08: Chatbot inteligente de consultas

Carpeta: [`chatbot/`](../chatbot/) — hoy es un Dockerfile base (Ollama + `entrypoint.sh` que descarga `llama3.2:3b` al primer arranque), sin lógica de aplicación todavía. Es tu punto de partida.

- El contenedor expone Ollama en el puerto `11434` **solo dentro de la red de Docker** (no publicado al host) — el backend le habla por `http://chatbot:11434`, no por `localhost`. Si necesitas pegarle directo para probar, agrega temporalmente `ports: ["11434:11434"]` en tu propio `docker-compose.override.yml` local sin commitearlo.
- La primera vez que levantes el contenedor, va a tardar varios minutos en bajar el modelo (varios GB) — es normal, solo pasa una vez (el modelo queda en el volumen `ollama_data`).
- Pendiente de decidir (ver `CLAUDE.md`): si el chatbot solo valida estatus de cometidos o también otras consultas — no asumas el alcance, confirma con el equipo antes de diseñar el prompt.

## Evelyn — EP-04 (Backend Centralizado y API REST)

Carpeta: [`backend/`](../backend/) — hoy es un backend mínimo (Node puro + Prisma sobre `pg`, sin framework) con PostgreSQL, proxy hacia n8n, KPIs y consulta de cometidos (ver [`backend/README.md`](../backend/README.md)); **aún sin autenticación ni usuarios en BD**, que es lo que falta de EP-04. Puedes crecer sobre esa base o reemplazarla; el `Dockerfile` y el `docker-compose.yml` ya están armados para lo que sea que pongas ahí, mientras:
- Siga escuchando en el puerto `3000` (o cambia `EXPOSE`/el mapeo de puerto en `docker-compose.yml` si necesitas otro, avisa para que lo actualice también en `scripts/cloudflared-config.example.yml` y el Tunnel).
- El `Dockerfile` use Node con versión fija (hoy `node:24.22.1-alpine`) u otra imagen que exista para arm64 y amd64. Evita dependencias con binarios nativos sin antes verificar que compilan en arm64.

Conexión a Postgres: el contenedor `postgres` está en la misma red Docker, alcanzable en `postgres:5432` desde el backend (variable `DB_HOST=postgres` ya seteada en `docker-compose.yml`). Las credenciales (`DB_NAME`, `DB_USER`, `DB_PASSWORD`) vienen de tu `.env` local.

- Auth: JWT + `bcryptjs` (ver convenciones arriba) — el secret vive en `JWT_SECRET` de tu `.env`.
- Épica de referencia completa: EP-04 en `README.md` — "API REST en Node.js y base de datos PostgreSQL, tabla de usuarios, módulo de autenticación, mantenedor de usuarios".
- Las tablas se definen en `backend/prisma/schema.prisma` y cada cambio es una **migración de Prisma** que el backend aplica al arrancar (cómo crear una: `backend/README.md`, sección "Migraciones"). La CI falla si el esquema y las migraciones no coinciden.

## Dudas / bloqueos

Si algo de esta guía no coincide con lo que ves en el repo (rutas movidas, puertos distintos, etc.), probablemente cambió después de escribirse esto — avisa al líder de equipo antes de asumir.
