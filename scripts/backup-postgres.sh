#!/usr/bin/env bash
# Dump de la base de datos del contenedor 'postgres', comprimido y subido a
# Cloudflare R2. Pensado para correr por cron diario como usuario deploy.
# La retencion de 30 dias se maneja con una lifecycle rule en el bucket R2
# (ver docs/backups.md paso 5), no en este script.
set -euo pipefail

COMPOSE_DIR="$HOME/mop-cometidos"
BACKUP_DIR="$HOME/mop-cometidos/backups"
R2_REMOTE="r2:mop-cometidos-backup"
TIMESTAMP=$(date +%Y-%m-%d_%H%M%S)
DUMP_FILE="cometidos-${TIMESTAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"
cd "$COMPOSE_DIR"

set -a
source .env
set +a

# --clean --if-exists: el dump trae los DROP, y asi restore-postgres.sh puede reemplazar una
# base con datos (sin esto, restaurar sobre tablas existentes falla con "already exists").
docker compose exec -T postgres pg_dump --clean --if-exists -U "$DB_USER" "$DB_NAME" | gzip > "${BACKUP_DIR}/${DUMP_FILE}"

rclone copy "${BACKUP_DIR}/${DUMP_FILE}" "$R2_REMOTE"

# Solo conservar los ultimos 3 dumps localmente (R2 ya guarda 30 dias)
find "$BACKUP_DIR" -name 'cometidos-*.sql.gz' -type f -printf '%T@ %p\n' \
  | sort -rn | tail -n +4 | cut -d' ' -f2- | xargs -r rm --

echo "Backup ${DUMP_FILE} subido a ${R2_REMOTE}"
