# Contribuir al proyecto

## Setup local (Roberto / Evelyn)

Ver [docs/onboarding.md](docs/onboarding.md) para el setup paso a paso y la guía específica de tu épica (EP-02/EP-08 para Roberto, EP-04 para Evelyn).

Resumen rápido:

```bash
git clone <url-del-repo>
cp .env.example .env
cp n8n-workflows/.env.example n8n-workflows/.env
# completar ambos .env
docker compose up -d --build
```

No es necesario configurar Docker, el servidor ni CI/CD: eso es responsabilidad del líder de equipo (DevOps). Si algo falla al levantar el stack, avisar antes de tocar la infraestructura.

## Ramas

Nombrar según la épica que corresponda:

```
feature/EP-XX-descripcion-breve
```

Ejemplo: `feature/EP-02-automatizacion-rrhh`.

Para trabajo que no es de una épica: `fix/` (arreglos), `chore/` (infraestructura, dependencias, CI) y `docs/` (documentación). Ejemplo: `fix/aviso-no-oficial`.

## Flujo de trabajo

1. Crear la rama desde `main` actualizado.
2. Commits descriptivos, en español o inglés, consistentes con el resto del historial.
3. Abrir Pull Request hacia `main`.
4. `main` **no tiene branch protection forzado por GitHub** (limitación del plan Free en repo privado). El equipo sigue la regla de CI en verde + 1 review por disciplina propia; GitHub no la bloquea.
5. No hacer push directo a `main` salvo fixes de infraestructura/CI acordados con el líder de equipo.
6. CI y deploy son **selectivos por servicio**: solo se construye y redespliega la imagen cuya carpeta cambió (rutas en [`.github/filters.yml`](.github/filters.yml)). Si un Dockerfile empieza a copiar un archivo nuevo, agregarlo ahí en el mismo PR.

## Deploy manual y actualizaciones de imágenes base

Como el deploy ya no hace un `pull` general, las imágenes de terceros no se actualizan solas:
- **Reconstruir/redesplegar a mano**: Actions → *Deploy* → *Run workflow*, con `servicios` = `todos` o una lista (ej. `chatbot` para traer una base nueva de `ollama/ollama`).
- **PostgreSQL** (`postgres:16.15-alpine`, versión fija en `docker-compose.yml`, sin build propio): para actualizar, cambiar la etiqueta en un PR; al fusionarlo, el deploy recrea el contenedor con la versión nueva (los datos viven en el volumen `postgres_data`). Correr un backup manual antes ([docs/backups.md](docs/backups.md), paso 8). Dentro de 16.x es seguro; pasar a 17 exige `pg_upgrade`.

## Variables de entorno y secretos

- Nunca commitear archivos `.env` reales — están en `.gitignore`.
- Si se agrega una variable nueva, actualizar el `.env.example` correspondiente en el mismo PR.
- GitHub Secrets guarda `ORACLE_HOST` y `ORACLE_SSH_KEY` (los usa `deploy.yml`) y `R2_ACCOUNT_ID`, `R2_LECTURA_ACCESS_KEY_ID` y `R2_LECTURA_SECRET_ACCESS_KEY` (los usa `backup-check.yml`, con un token de solo lectura). `JWT_SECRET`, `N8N_ENCRYPTION_KEY`, `DB_PASSWORD` y `CLOUDFLARE_API_TOKEN` viven únicamente en el `.env` del servidor y nunca pasan por CI ni por el repo.

## Seguridad

El plan es analizar los cambios con Claude Opus 5 en paralelo al desarrollo, desde la Semana 5 y no solo al cierre. Todavía no corre en la CI (está pendiente, ver [CLAUDE.md](CLAUDE.md)). Si el PR agrega una dependencia o toca la autenticación, dilo explícitamente en su descripción.
