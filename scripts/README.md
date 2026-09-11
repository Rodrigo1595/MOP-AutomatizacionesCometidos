# Scripts

Scripts operativos que no pertenecen a un contenedor específico: setup del servidor Oracle, backups (`pg_dump` + `rclone` a R2), restauración de prueba, tareas de mantenimiento.

## Setup inicial del servidor Oracle (ítem 2 del checklist)

1. **Instalar Docker + Compose** (una sola vez, como `ubuntu` con sudo):
   ```bash
   ssh ubuntu@<ORACLE_HOST> 'sudo bash -s' < scripts/01-install-docker.sh
   ```

2. **Generar el par de llaves para el deploy** (en tu máquina local, no en el servidor):
   ```bash
   ssh-keygen -t ed25519 -C deploy@github-actions -f deploy_key -N ""
   ```
   La privada (`deploy_key`) va a GitHub Secrets como `ORACLE_SSH_KEY` (ítem 7 del checklist) — nunca al repo.

3. **Crear el usuario dedicado `deploy`** (no-root, sin password, solo llave SSH, en el grupo `docker`):
   ```bash
   ssh ubuntu@<ORACLE_HOST> 'sudo bash -s' < scripts/02-create-deploy-user.sh "$(cat deploy_key.pub)"
   ```

4. **Verificar**:
   ```bash
   ssh -i deploy_key deploy@<ORACLE_HOST> docker ps
   ```

5. **Endurecer SSH del servidor** (solo después de confirmar que `ubuntu` y `deploy` entran por llave sin problema):
   ```bash
   ssh ubuntu@<ORACLE_HOST> 'sudo bash -s' < scripts/03-harden-ssh.sh
   ```
   Deshabilita login por password y por `root`. **Antes de cerrar la sesión actual**, abrir una terminal nueva y confirmar que el login por llave sigue funcionando — si algo sale mal, la sesión activa es el único respaldo para revertir (`sudo rm /etc/ssh/sshd_config.d/99-hardening.conf && sudo systemctl reload ssh`).

## Preparar el servidor para el deploy automático (ítem 5, una sola vez)

`deploy.yml` (GitHub Actions) solo copia `docker-compose.yml` al servidor por SCP y hace `docker compose pull && up -d` — los `.env` **nunca viajan por CI**, deben existir de antemano en el servidor:

```bash
ssh deploy@<ORACLE_HOST>
mkdir -p ~/mop-cometidos/n8n-workflows
```

Copiar ahí (con `scp` desde tu máquina, o recreando el contenido a mano con `nano`) los mismos `.env` que ya usaste localmente:
- `~/mop-cometidos/.env` (raíz)
- `~/mop-cometidos/n8n-workflows/.env`

El resto de las carpetas que usa `docker-compose.yml` como volúmenes (`n8n-workflows/scripts`, `n8n-workflows/pdfs`) las crea Docker automáticamente si no existen — vacías. Si esas carpetas necesitan contenido real (scripts de Playwright/OCR ya escritos), hay que copiarlos ahí manualmente aparte; el pipeline de deploy no sincroniza código fuente, solo `docker-compose.yml` + imágenes desde GHCR.

## Backups a Cloudflare R2 (ítem 6)

Runbook completo en [docs/backups.md](../docs/backups.md): crear bucket + API token de R2, instalar `rclone`, configurar `backup-postgres.sh` por cron diario a las 3 AM, y probar `restore-postgres.sh`.
