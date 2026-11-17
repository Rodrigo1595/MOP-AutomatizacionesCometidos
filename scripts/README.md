# Scripts

Scripts operativos que no pertenecen a un contenedor: preparar el servidor Oracle, respaldar y restaurar la base de datos, y generar la plantilla de carga.

| Script | Qué hace | Cuándo se usa |
|---|---|---|
| `01-install-docker.sh` | Instala Docker Engine y el plugin de Compose (Ubuntu 24.04, ARM64). Es idempotente. | Una vez, al preparar el servidor |
| `02-create-deploy-user.sh` | Crea el usuario `deploy`: sin root, sin password, solo llave SSH, en el grupo `docker`. | Una vez |
| `03-harden-ssh.sh` | Desactiva el login por password y por `root`. | Una vez, solo tras confirmar que `ubuntu` y `deploy` entran por llave |
| `04-install-cloudflared.sh` | Instala `cloudflared` como servicio de systemd. | Una vez ([cloudflare-setup.md](../docs/cloudflare-setup.md)) |
| `cloudflared-config.example.yml` | Plantilla del `config.yml` del Tunnel, con los 4 hostnames. | Al configurar el Tunnel |
| `backup-postgres.sh` | `pg_dump` del contenedor `postgres`, comprimido y subido a R2 con `rclone`. | Cron diario a las 03:00 ([backups.md](../docs/backups.md)) |
| `restore-postgres.sh` | Restaura un dump de R2 (o uno local) en el contenedor `postgres`. **Sobrescribe la base actual.** | Pruebas de restauración o emergencias |
| `plantilla/` | Genera y verifica la plantilla `.xlsm` de carga de cometidos desde `backend/data/catalogos.json`; `compilar_macros.ps1` compila sus macros (`macros/*.vba`, necesita Excel). | Cuando cambia el catálogo; la CI lo comprueba |

El hash de la contraseña del administrador inicial se genera con [`backend/scripts/hash-password.js`](../backend/scripts/hash-password.js), no con esta carpeta.

## Preparar el servidor Oracle (una sola vez)

1. **Instalar Docker y Compose**, como `ubuntu` con sudo:
   ```bash
   ssh ubuntu@<ORACLE_HOST> 'sudo bash -s' < scripts/01-install-docker.sh
   ```

2. **Generar el par de llaves del deploy**, en tu máquina local y no en el servidor:
   ```bash
   ssh-keygen -t ed25519 -C deploy@github-actions -f deploy_key -N ""
   ```
   La privada (`deploy_key`) va a GitHub Secrets como `ORACLE_SSH_KEY`, nunca al repo.

3. **Crear el usuario `deploy`**:
   ```bash
   ssh ubuntu@<ORACLE_HOST> 'sudo bash -s' < scripts/02-create-deploy-user.sh "$(cat deploy_key.pub)"
   ```

4. **Verificar**:
   ```bash
   ssh -i deploy_key deploy@<ORACLE_HOST> docker ps
   ```

5. **Endurecer SSH**, solo después de confirmar que `ubuntu` y `deploy` entran por llave:
   ```bash
   ssh ubuntu@<ORACLE_HOST> 'sudo bash -s' < scripts/03-harden-ssh.sh
   ```
   **Antes de cerrar la sesión actual**, abre una terminal nueva y confirma que el login por llave sigue funcionando. Si algo sale mal, la sesión abierta es tu único respaldo para revertir (`sudo rm /etc/ssh/sshd_config.d/99-hardening.conf && sudo systemctl reload ssh`).

## Preparar el servidor para el deploy automático (una sola vez)

El deploy ([`deploy.yml`](../.github/workflows/deploy.yml)) hace tres cosas en el servidor, y solo con los servicios que cambiaron:
1. Copia `docker-compose.yml` por SCP.
2. Hace `docker login` en GHCR y `docker compose pull` de esos servicios.
3. Ejecuta `docker compose up -d`, que recrea solo los contenedores cuya imagen o configuración cambió.

Los `.env` **nunca viajan por CI**: deben existir antes en el servidor.

```bash
ssh deploy@<ORACLE_HOST>
mkdir -p ~/mop-cometidos/n8n-workflows
```

Copia ahí (con `scp` desde tu máquina, o recreándolos a mano con `nano`) los mismos `.env` que usaste en local:
- `~/mop-cometidos/.env`
- `~/mop-cometidos/n8n-workflows/.env`

El código no se sincroniza: los scripts y workflows de n8n van dentro de su imagen, y el código del resto de los servicios, dentro de las suyas. Los datos de n8n, de los PDFs, de PostgreSQL y de Ollama viven en volúmenes de Docker que se crean solos.

El deploy tampoco actualiza los scripts de esta carpeta que corren en el servidor (`backup-postgres.sh` y `restore-postgres.sh`): si cambian, hay que copiarlos de nuevo.

## Backups a Cloudflare R2

El procedimiento completo está en [docs/backups.md](../docs/backups.md): bucket y token de R2, `rclone`, cron diario a las 03:00, prueba de restauración y la alerta si el backup no llega.
