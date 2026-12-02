# Automatización de Confección de Cometidos — MOP

[![CI](https://github.com/Rodrigo1595/MOP-AutomatizacionesCometidos/actions/workflows/ci.yml/badge.svg)](https://github.com/Rodrigo1595/MOP-AutomatizacionesCometidos/actions/workflows/ci.yml)
[![Deploy](https://github.com/Rodrigo1595/MOP-AutomatizacionesCometidos/actions/workflows/deploy.yml/badge.svg)](https://github.com/Rodrigo1595/MOP-AutomatizacionesCometidos/actions/workflows/deploy.yml)

Proyecto APT (Portafolio de Título, Duoc UC) para la Dirección de Vialidad del Ministerio de Obras Públicas, Región de Valparaíso. Automatiza la confección de cometidos, que hoy se hace a mano en tres sistemas aislados (RRHH, SSD y Firmador) sin API ni integración entre ellos.

## Tabla de contenido

- [Visión](#visión)
- [Estado actual](#estado-actual)
- [Equipo](#equipo)
- [Arquitectura](#arquitectura)
- [Stack tecnológico](#stack-tecnológico)
- [Levantarlo en local](#levantarlo-en-local)
- [Despliegue y operación](#despliegue-y-operación)
- [Documentación](#documentación)
- [Épicas del producto](#épicas-del-producto)
- [Metodología y QA](#metodología-y-qa)
- [Información del proyecto](#información-del-proyecto)

## Visión

Un analista de RRHH sube una planilla con los cometidos; el sistema la valida y completa el trámite en RRHH, SSD y Firmador de forma desatendida, de la carga de datos al cometido firmado. Lo que no calza (por ejemplo, una línea presupuestaria que RRHH rechaza) queda como excepción para revisarlo a mano. La orquestación usa n8n y Playwright sobre el protocolo CDP, en contenedores Docker, con software libre y autoalojado en vez de soluciones licenciadas.

| | |
|---|---|
| **Grupo objetivo** | Dirección de Vialidad (MOP); funcionarios administrativos; personal en terreno que solicita viáticos |
| **Necesidades** | Reducir la digitación manual; integrar plataformas aisladas; estandarizar y normalizar los datos |
| **Producto/Servicio** | Automatización con n8n + Playwright y monitor visual; API y base de datos en contenedores; chatbot para consultar el estado de un cometido |
| **Valor** | Menos carga operativa manual; menos errores de digitación; trazabilidad centralizada del estado de cada cometido |

## Estado actual

*Al 2026-11-15.*

**En producción**, contra los sistemas reales del MOP (RRHH, SSD y Firmador) a través de la VPN institucional:

1. Login con usuarios y roles en la base de datos (Administrador, Supervisor, Analista RRHH, Consulta).
2. Carga de la planilla oficial `.xlsm` (sus macros muestran las columnas de fecha y porcentaje según los días): el navegador lee las celdas y el backend valida cada fila (RUT, catálogos, un porcentaje por día).
3. n8n ejecuta el flujo RRHH → SSD → RRHH → Firmador con Playwright; el avance se ve en vivo en el monitor (noVNC).
4. El resultado queda en PostgreSQL y alimenta el dashboard de KPIs y el chatbot.

El dashboard muestra solo los cometidos procesados por la automatización; no hay datos de ejemplo ni de respaldo inventados: si el backend no responde, el dashboard y el chatbot lo avisan en vez de mostrar cifras o estados ficticios.

Las páginas que emulaban RRHH, SSD y Firmador (`legacy-mocks`) se usaron hasta el 2026-11-14 y se eliminaron al pasar a los sistemas reales.

**Pendiente:**
- Primera prueba completa contra los sistemas reales (falta confirmar qué muestra Firmador al crear el flujo, para leer el N° de Expediente).
- Cometidos con varios porcentajes: la planilla ya trae uno por día y el RPA los reparte en RRHH, pero ese caso aún no se prueba en vivo.
- Endurecer el monitor de `vpn-connector` (acceso, usuario no-root, credenciales fuera del escritorio) antes de dejar la VPN real abierta todo el día.
- Tablas restantes del modelo de datos (cargas, estados, log de operaciones, alertas, reportes diarios).
- Segundo factor de autenticación (MFA), mantenedor de parámetros e historial de conversación en el chatbot.
- Por confirmar con el cliente: catálogo completo de atribuciones y TD5, y valores de viático 2026.

## Equipo

| Rol | Integrante | Responsabilidades |
|---|---|---|
| Líder de Equipo / DevOps | Rodrigo Amigo Morgado | Arquitectura, servidor, Docker, CI/CD, Cloudflare, backups y VPN |
| Equipo de Desarrollo | Roberto Febre Bahamondes | Automatizaciones RRHH/SSD/Firmador (EP-02) y chatbot de estado (EP-08) |
| Equipo de Desarrollo | Evelyn López Baeza | Backend, API, base de datos y autenticación (EP-04) |

## Arquitectura

Todo corre en un único servidor Oracle Cloud, en 6 contenedores Docker. Ningún puerto queda expuesto a internet: cada servicio escucha solo en `127.0.0.1` y Cloudflare Tunnel lo publica en su subdominio.

| Contenedor | Qué hace | Subdominio | Memoria |
|---|---|---|---|
| `frontend` | Interfaz web (nginx): login, carga de planillas, dashboard de KPIs, mantenedor de usuarios y widget del chatbot | `app.` | 128 MB |
| `backend` | API REST en Node.js: autenticación, validación de cargas, KPIs y consulta de cometidos; aplica las migraciones de Prisma al arrancar | `api.` | 512 MB |
| `postgres` | Base de datos | (interno) | 512 MB |
| `vpn-connector` | Cliente VPN hacia el MOP y escritorio virtual con Chromium, visible por noVNC | `monitor.` | 2 GB |
| `n8n` | Orquesta los flujos y ejecuta los scripts de Playwright (comparte la red de `vpn-connector`) | `n8n.` | 2 GB |
| `chatbot` | Ollama con Llama 3.2 3B y el servicio de chat | (interno) | 4 GB |

La VPN del MOP acepta solo el certificado conocido de su servidor, usa una subred y un DNS propios para no pisar la red de Docker, y puede mantenerse activa con consultas a intervalos al azar (el MOP corta la sesión tras 30 minutos sin tráfico). Si `vpn-connector` se reinicia, `n8n` se reinicia solo para volver a engancharse a su red.

El chatbot responde con texto fijo casi todo (saludos, qué es un cometido, el flujo) y usa el modelo solo para redactar el estado de un cometido a partir de los datos reales del backend. Con un modelo de 3B, dejarlo generar libremente producía datos inventados.

## Stack tecnológico

| Capa | Tecnología |
|---|---|
| Frontend | HTML + CSS propio + Alpine.js 3.14, sin build step; SheetJS 0.20.3 (servido localmente) para leer las planillas en el navegador |
| Backend | Node.js 24.22.1 sin framework, en capas (routes, controllers, services, models); Prisma 7.10.1 sobre PostgreSQL 16.15; JWT + bcryptjs |
| Automatización | n8n 2.45.1 + Playwright 1.63.0, conectado por CDP al Chromium del escritorio virtual (Debian 13.7) que muestra el monitor |
| Chatbot | Ollama 0.40.8 + `llama3.2:3b`, autoalojado |
| Infraestructura | Docker multi-arquitectura (amd64 + arm64), GitHub Actions, imágenes en GitHub Container Registry |
| Red y seguridad | Cloudflare: DNS, Tunnel, SSL Full Strict, WAF, HSTS, rate limit en el login |
| Respaldos | `pg_dump` diario a Cloudflare R2 con 30 días de retención |

Todas las imágenes base usan versión exacta (sin `latest`): la base no cambia sola entre un build y otro, y un parche de seguridad se aplica cambiando la versión en el Dockerfile.

## Levantarlo en local

Requiere Docker con Compose. El primer arranque descarga el modelo del chatbot (~2 GB).

```bash
git clone https://github.com/Rodrigo1595/MOP-AutomatizacionesCometidos.git
cd MOP-AutomatizacionesCometidos
cp .env.example .env
cp n8n-workflows/.env.example n8n-workflows/.env
# completar ambos .env
docker compose up -d --build
```

`docker-compose.override.yml` se aplica solo en local: desactiva la VPN y crea el administrador de desarrollo `demo@local.test` / `demo-cometidos`.

| Servicio | URL local |
|---|---|
| Frontend | http://localhost:8080 |
| API | http://localhost:3000/health |
| n8n | http://localhost:5678 |
| Monitor (noVNC) | http://localhost:6080 |

En producción la automatización corre contra los sistemas reales del MOP, con la VPN conectada y las credenciales en `n8n-workflows/.env`. Sin VPN se usa el ambiente QA: los sistemas simulados de [legacy-mocks](legacy-mocks/README.md) (http://localhost:8090) y el workflow `Subir cometidos QA`.

Ramas, flujo de PR y reglas de trabajo: [CONTRIBUTING.md](CONTRIBUTING.md). Guía por épica: [docs/onboarding.md](docs/onboarding.md).

## Despliegue y operación

- **CI** ([ci.yml](.github/workflows/ci.yml)): en cada PR construye en amd64 y arm64 solo las imágenes de los servicios que cambiaron, valida que las migraciones calcen con `schema.prisma`, corre las pruebas del backend y verifica que la plantilla de carga no traiga macros, fórmulas ni datos reales.
- **Deploy** ([deploy.yml](.github/workflows/deploy.yml)): al fusionar en `main`, publica las imágenes cambiadas y las actualiza en el servidor por SSH. Un cambio solo en documentación no despliega nada.
- **Backups**: cron diario a las 03:00 UTC hacia R2; un workflow ([backup-check.yml](.github/workflows/backup-check.yml)) revisa cada día que el backup haya llegado y avisa por correo si no. La restauración está probada ([docs/backups.md](docs/backups.md)).
- **Secretos**: GitHub guarda solo el acceso SSH al servidor y un token de lectura de R2; las claves de la aplicación viven en el `.env` del servidor y nunca pasan por el repo.

## Documentación

| Documento | Contenido |
|---|---|
| [CONTRIBUTING.md](CONTRIBUTING.md) | Setup local, ramas, flujo de PR, variables de entorno |
| [docs/onboarding.md](docs/onboarding.md) | Guía para empezar por épica |
| [docs/e2e.md](docs/e2e.md) | Flujo de punta a punta, cómo verificarlo y solución de problemas |
| [docs/chatbot-api.md](docs/chatbot-api.md) | Contrato entre el chatbot y el backend |
| [docs/cloudflare-setup.md](docs/cloudflare-setup.md) | DNS, Tunnel, SSL y reglas de seguridad |
| [docs/backups.md](docs/backups.md) | Backups a R2, restauración y alerta diaria |
| [backend/README.md](backend/README.md) | Estructura del backend, autenticación y migraciones |
| [frontend/README.md](frontend/README.md) | Pantallas y cómo correr el frontend solo |

## Épicas del producto

| ID | Épica | Prioridad |
|---|---|---|
| EP-01 | Estandarización y Validación de Formularios | Imprescindible |
| EP-02 | Automatización RPA de Sistemas Legacy (RRHH/SSD/Firmador) | Imprescindible |
| EP-03 | Validación Presupuestaria (TD5) | Debería incluirse |
| EP-04 | Backend Centralizado y API REST | Imprescindible |
| EP-05 | KPIs y Chatbot con IA | Debería incluirse |
| EP-06 | Gestión de Excepciones | Imprescindible |
| EP-07 | Dashboard de Gestión | Imprescindible |
| EP-08 | Chatbot Inteligente de Consultas | Imprescindible |

*Priorización por dependencia técnica de la arquitectura e impacto operacional en la Dirección de Vialidad.*

## Metodología y QA

Metodología ágil e iterativa (Kanban), en tres fases del Portafolio de Título:

- **Fase 1 (S1–S4):** levantamiento de requerimientos y diseño de la arquitectura técnica.
- **Fase 2 (S5–S16):** desarrollo de flujos, backend, autenticación y chatbot, con QA y análisis de vulnerabilidades en paralelo al desarrollo (enfoque *shift-left*).
- **Fase 3 (S17–S18):** auditoría final de seguridad, despliegue y cierre documental.

Controles de seguridad aplicados: política de contraseñas según OWASP, bloqueo de cuenta tras 3 intentos fallidos, validación de las cargas con lista permitida de caracteres y protección contra inyección de fórmulas, y revocación inmediata de sesiones. El análisis de vulnerabilidades con Claude Opus 5 está planificado para integrarse a la CI; el último escaneo de las imágenes fue manual (`docker scout`, 2026-09-16).

## Información del proyecto

| | |
|---|---|
| Organización | Duoc UC, Escuela de Informática y Telecomunicaciones |
| Sección | 001V |
| Docente | Jorge Alejandro Gómez Flores |
| Patrocinador principal | Dirección de Vialidad, Región de Valparaíso (MOP) |
| Fecha de inicio | 08/2026 |
| Fecha de término | 12/2026 |
