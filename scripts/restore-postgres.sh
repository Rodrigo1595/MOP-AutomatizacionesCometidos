#!/usr/bin/env bash
# Restaura un dump desde Cloudflare R2 (o uno local ya descargado) al
# contenedor 'postgres'. USAR CON CUIDADO: sobreescribe la base de datos
# actual. Pensado para probar restauraciones, no para uso casual.
#
# Los dumps hechos antes del 2026-10-23 no traen DROP (se generaban sin
# --clean): solo restauran sobre una base vacia; sobre una con datos fallan
# con "already exists" y no reemplazan nada.
#
# Uso: ./restore-postgres.sh <nombre-del-archivo.sql.gz>
#   (busca primero en ./backups/, si no esta lo descarga de R2)
set -euo pipefail

COMPOSE_DIR="$HOME/mop-cometidos"
BACKUP_DIR="$HOME/mop-cometidos/backups"
R2_REMOTE="r2:mop-cometidos-backup"

FILE="${1:?Uso: $0 <archivo.sql.gz>}"
LOCAL_PATH="${BACKUP_DIR}/${FILE}"

cd "$COMPOSE_DIR"
set -a
source .env
set +a

if [[ ! -f "$LOCAL_PATH" ]]; then
  echo "No está local, descargando de R2..."
  mkdir -p "$BACKUP_DIR"
  rclone copy "${R2_REMOTE}/${FILE}" "$BACKUP_DIR"
fi

echo "Esto va a REEMPLAZAR la base de datos '${DB_NAME}' actual. Ctrl+C para cancelar."
sleep 5

gunzip -c "$LOCAL_PATH" | docker compose exec -T postgres psql -U "$DB_USER" -d "$DB_NAME"

echo "Restauración completa desde ${FILE}"
