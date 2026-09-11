#!/usr/bin/env bash
# Endurece sshd: deshabilita login por password y por root, solo llaves.
# SOLO correr si ya verificaste que puedes entrar por llave (ubuntu y/o deploy) —
# de lo contrario puedes quedar fuera del servidor.
# Idempotente.
#
# Uso: ssh ubuntu@<ORACLE_HOST> 'sudo bash -s' < scripts/03-harden-ssh.sh

set -euo pipefail

CONF_DIR="/etc/ssh/sshd_config.d"
CONF_FILE="${CONF_DIR}/99-hardening.conf"

install -d "$CONF_DIR"

cat > "$CONF_FILE" <<'EOF'
PasswordAuthentication no
PermitRootLogin no
KbdInteractiveAuthentication no
EOF

echo "Validando sintaxis de sshd..."
sshd -t

echo "Reiniciando sshd..."
systemctl reload ssh || systemctl reload sshd

echo "Listo. Abre una NUEVA terminal y confirma que aún puedes entrar por llave antes de cerrar esta sesión."
