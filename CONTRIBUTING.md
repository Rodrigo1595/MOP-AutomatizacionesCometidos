# Contribuir al proyecto

## Setup local (Roberto / Evelyn)

```bash
git clone <url-del-repo>
cp .env.example .env
# completar .env con los valores que te entregue el líder de equipo
# (cada carpeta de componente puede tener su propio .env.example adicional)
docker compose up
```

No es necesario configurar Docker, el servidor ni CI/CD — eso es responsabilidad del líder de equipo (DevOps). Si algo falla al levantar el stack, avisar antes de tocar la infraestructura.

## Ramas

Nombrar según la épica que corresponda:

```
feature/EP-XX-descripcion-breve
```

Ejemplo: `feature/EP-02-automatizacion-rrhh`.

## Flujo de trabajo

1. Crear la rama desde `main` actualizado.
2. Commits descriptivos, en español o inglés, consistentes con el resto del historial.
3. Abrir Pull Request hacia `main`.
4. `main` tiene branch protection: requiere CI en verde (`ci.yml`) + 1 review antes de mergear.
5. No hacer push directo a `main`.

## Variables de entorno y secretos

- Nunca commitear archivos `.env` reales — están en `.gitignore`.
- Si se agrega una variable nueva, actualizar el `.env.example` correspondiente en el mismo PR.
- Secretos de despliegue (`ANTHROPIC_API_KEY`, `ORACLE_HOST`, `ORACLE_SSH_KEY`, `JWT_SECRET`, `N8N_ENCRYPTION_KEY`, `DB_PASSWORD`, `CLOUDFLARE_API_TOKEN`) viven solo en GitHub Secrets, nunca en el repo.

## Seguridad

Los cambios pasan por análisis de vulnerabilidades (Claude Opus 5) en paralelo al desarrollo desde la Semana 5, no solo al cierre. Si el PR introduce una dependencia nueva o toca autenticación, mencionarlo explícitamente en la descripción del PR.
