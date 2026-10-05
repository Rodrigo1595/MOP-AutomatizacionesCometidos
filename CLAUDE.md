# Contexto del proyecto — Automatización de Cometidos MOP

Proyecto APT (Portafolio de Título, Duoc UC). Rol de quien trabaja en este repo: **Líder de Equipo / DevOps** — la infraestructura y el CI/CD son responsabilidad propia; Roberto y Evelyn solo deben programar (`git clone` → `.env` → `docker compose up`).

## Stack

- **Servidor**: Oracle Cloud Infrastructure, `VM.Standard.A1.Flex` (Ampere A1, **ARM**), 2 OCPU, 12 GB RAM, 200 GB SSD NVMe, Ubuntu 24.04.
- **4 contenedores Docker**: (1) frontend (Alpine.js + Tailwind, sin build step) + monitor visual noVNC, (2) n8n + Playwright sobre CDP, (3) backend Node.js + PostgreSQL + autenticación (JWT + bcryptjs, **no** `bcrypt` nativo por compilación multi-arch), (4) chatbot Ollama + Llama 3.2 3B autoalojado.
- **Dominio + Cloudflare**: `simple-cometidos-mop.cl`, comprado y agregado a Cloudflare. Subdominios: `app.` (frontend), `api.` (backend), `n8n.` (n8n, protegido con Managed Challenge — Cloudflare Access no se activó por pedir tarjeta y no tener IP fija aún). DNS, proxy/CDN, SSL Full Strict, WAF, Cloudflare Tunnel (evitar exponer puertos directos) — ver [docs/cloudflare-setup.md](docs/cloudflare-setup.md).
- **GitHub**: repo privado, monorepo. Runners ARM64 nativos gratis (`ubuntu-24.04-arm`) — evita self-hosted runner en el propio servidor.
- **Seguridad**: análisis de vulnerabilidades con **Claude Opus 5** (no Fable, por costo), ejecutado en paralelo desde la Semana 5 (shift-left QA), no solo al cierre.
- **Backups**: `pg_dump` diario vía cron → Cloudflare R2 (rclone), retención 30 días.

## Épicas del backlog (para nombrar ramas: `feature/EP-XX-descripcion`)

EP-01 Formularios · EP-02 RPA Legacy (RRHH/SSD/Firmador) · EP-03 Validación TD5 · EP-04 Backend/API/Auth · EP-05 KPIs+Chatbot · EP-06 Gestión de excepciones · EP-07 Dashboard · EP-08 Chatbot IA

## Decisiones clave ya tomadas (no reabrir sin razón nueva)

- Sin Kubernetes — un solo nodo, sobre-ingeniería para este tamaño.
- Sin Raspberry Pi — todo en el servidor Oracle único.
- Chatbot autoalojado (Ollama), no GPT-4o mini ni OpenAI — costo y soberanía de datos del MOP.
- Imágenes Docker multi-arch (`docker buildx`, amd64 + arm64) — el equipo desarrolla en laptops x86, el servidor es ARM; nunca depender de emulación QEMU para desarrollo diario.

## Checklist de infraestructura (orden secuencial)

- [x] 1. Repositorio: estructura `/frontend /backend /n8n-workflows /docs /scripts`, `.env.example`, `CONTRIBUTING.md`, `README.md`
- [x] 2. Servidor Oracle: Docker + Compose instalados, usuario no-root, usuario SSH dedicado al deploy con llave propia
- [x] 3. Cloudflare: DNS del dominio, proxy, SSL, WAF, Tunnel — ver [docs/cloudflare-setup.md](docs/cloudflare-setup.md)
- [x] 4. `docker-compose.yml` de producción: 4 contenedores, `restart: unless-stopped`, `mem_limit` por contenedor, Dockerfiles multi-arch (validado: los 5 Dockerfiles compilan en amd64 y arm64 nativos vía ci.yml, PR de prueba #1)
- [x] 5. GitHub Actions: `ci.yml` validado en vivo (12/12 checks verdes, PR de prueba) y `deploy.yml` escrito. Branch protection en `main` **no se puede forzar** en el plan Free con repo privado (GitHub lo cambió a pago, ni "Branch protection rules" clásico ni "Rulesets" quedan gratis) — se sigue el flujo de PR + review por disciplina propia, sin bloqueo automático de GitHub. Revisar si se justifica GitHub Pro (~US$4/mes) más adelante
- [x] 6. Backups: script `pg_dump` + `rclone` a R2 (bucket `mop-cometidos-backup`), cron diario 3 AM configurado, **backup+restauración probados en vivo y funcionando** — ver [docs/backups.md](docs/backups.md) (incluye el fix `no_check_bucket = true`, necesario con tokens R2 scoped a bucket)
- [x] 7. Secrets en GitHub: `ORACLE_HOST` y `ORACLE_SSH_KEY` configurados. PR de prueba end-to-end (#2) validó el pipeline completo: build+push a GHCR → deploy real al servidor → **primer despliegue exitoso**, los 6 contenedores (`frontend`, `backend`, `postgres`, `vpn-connector`, `n8n`, `chatbot`) `Up`, accesibles vía `app.`/`api.`/`n8n.simple-cometidos-mop.cl` a través del Tunnel. Se detectó y corrigió un bug real: faltaba `docker login ghcr.io` en el servidor antes del `pull` (el paquete es privado). `JWT_SECRET`/`N8N_ENCRYPTION_KEY`/`DB_PASSWORD`/`CLOUDFLARE_API_TOKEN` viven solo en el `.env` del servidor. `ANTHROPIC_API_KEY` pendiente hasta que exista un workflow de análisis de seguridad
- [x] 8. Onboarding Roberto/Evelyn: agregados como colaboradores, `docker-compose.override.yml` de desarrollo local (desactiva VPN_AUTO_CONNECT), `CONTRIBUTING.md` actualizado, guía específica por épica en [docs/onboarding.md](docs/onboarding.md) (Roberto: EP-02/EP-08, Evelyn: EP-04)

## Épicas en desarrollo

- **EP-08 Chatbot**: funcionando end-to-end (2026-10-05). Alcance: estado de cometidos, saludar, explicar qué es un cometido y el flujo operativo (sin detalles técnicos), avisar que KPIs aún no está disponible, y rechazar amablemente cualquier intento de sonsacar detalles técnicos/infraestructura. **Casi todo esto es texto fijo por palabras clave, no generado por el LLM** — se probó dos veces usar `llama3.2:3b` para tareas que exigían fidelidad exacta (extraer el ID de cometido en modo JSON, y explicar el flujo sin agregar detalles) y en ambos casos el modelo de 3B inventó contenido que no se le dio, incluso con `temperature: 0`/baja — inaceptable en un sistema de gobierno. Ollama se usa solo para redactar el estado de un cometido a partir del JSON real que entrega el backend (ahí sí es confiable). Backend expone un mock de `GET /api/cometidos/:id` (3 cometidos de ejemplo) hasta que EP-04 tenga la consulta real a Postgres — contrato documentado en [docs/chatbot-api.md](docs/chatbot-api.md). UI conectada en el widget que ya existía en `frontend/shared/partials/chrome.html`, vía proxy `POST /api/chat` en el backend (CORS explícito, sin exponer el puerto del chatbot a internet). Pendiente: historial de conversación (cada mensaje es independiente), autenticación de quién puede consultar qué cometido (depende de EP-04), y KPIs reales.

## Pendiente de decidir / no inventar sin confirmar

- Si EP-05 se fusiona con EP-07/EP-08 (duplicidad detectada en el documento de épicas, sin resolver aún)
- Reforzar la protección de `n8n.simple-cometidos-mop.cl` y `monitor.simple-cometidos-mop.cl` cuando haya IP de salida fija (VPN del MOP): regla de firewall por IP y/o activar Cloudflare Access (ver nota en docs/cloudflare-setup.md#9)
- **Escaneo de vulnerabilidades (`docker scout cves`, hecho manualmente 2026-09-16)** — resultado por imagen: `frontend` 0C/1H, `backend` 4C/34H, `postgres` 4C/32H, `chatbot` 9C/30H, `n8n` 20C/180H, `vpn-connector` 0C/7H (bajado de 38 tras sacar `python3`/`software-properties-common` sin uso y reemplazar `novnc`/`websockify` de apt por pip+tarball, ver commit `ea45e3d`). El resto son vulnerabilidades de las imágenes base/dependencias de terceros (npm interno de `node:20-alpine`, paquetes Alpine, imagen oficial de Ollama, árbol de dependencias de n8n) — no accionables sin cambiar de base image o esperar parches upstream. Pendiente: wirear esto en CI (`docker scout` o similar) para tener visibilidad continua en vez de chequeos manuales — esto es lo que la Semana 5 (análisis con Claude Opus 5) del plan original buscaba cubrir