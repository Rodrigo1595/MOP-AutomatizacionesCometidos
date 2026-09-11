#!/usr/bin/env bash
# Crea el usuario dedicado de deploy (no-root, sin password, solo llave SSH,
# miembro del grupo docker para poder correr `docker compose` sin sudo).
# Pensado para que GitHub Actions (deploy.yml) haga SSH como este usuario.
# Idempotente.
#
# Uso (en el servidor, como root o con sudo):
#   sudo bash scripts/02-create-deploy-user.sh "ssh-ed25519 AAAA... deploy@github-actions"
#
# La llave pública corresponde a un par generado aparte (ej: `ssh-keygen -t ed25519 -C deploy@github-actions`);
# la privada va a GitHub Secrets como ORACLE_SSH_KEY, nunca a este repo.

set -euo pipefail

DEPLOY_USER="deploy"
PUBKEY="${1:-}"

if [[ -z "$PUBKEY" ]]; then
  echo "Uso: $0 '<clave-publica-ssh>'" >&2
  exit 1
fi

if ! id "$DEPLOY_USER" &> /dev/null; then
  echo "Creando usuario ${DEPLOY_USER}..."
  adduser --disabled-password --gecos "" "$DEPLOY_USER"
else
  echo "Usuario ${DEPLOY_USER} ya existe."
fi

usermod -aG docker "$DEPLOY_USER"

DEPLOY_HOME="/home/${DEPLOY_USER}"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "${DEPLOY_HOME}/.ssh"

AUTH_KEYS="${DEPLOY_HOME}/.ssh/authorized_keys"
touch "$AUTH_KEYS"
if ! grep -qF "$PUBKEY" "$AUTH_KEYS"; then
  echo "$PUBKEY" >> "$AUTH_KEYS"
fi
chmod 600 "$AUTH_KEYS"
chown "$DEPLOY_USER:$DEPLOY_USER" "$AUTH_KEYS"

passwd -l "$DEPLOY_USER" > /dev/null

echo "Listo. Verificar login con: ssh -i <llave-privada> ${DEPLOY_USER}@<ORACLE_HOST> docker ps"
