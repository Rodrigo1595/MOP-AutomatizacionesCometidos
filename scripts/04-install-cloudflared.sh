#!/usr/bin/env bash
# Instala cloudflared como servicio systemd nativo (no Docker) en el servidor
# Oracle (Ubuntu 24.04, ARM64). Deja el binario listo; la autenticacion del
# tunnel (`cloudflared tunnel login`) requiere un navegador y se hace a mano
# despues de correr este script (ver docs/cloudflare-setup.md).
# Idempotente.
#
# Uso: ssh ubuntu@<ORACLE_HOST> 'sudo bash -s' < scripts/04-install-cloudflared.sh

set -euo pipefail

if command -v cloudflared &> /dev/null; then
  echo "cloudflared ya está instalado ($(cloudflared --version)). Nada que hacer."
  exit 0
fi

echo "Agregando repositorio oficial de Cloudflare..."
install -m 0755 -d /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/cloudflare-main.gpg

CODENAME=$(. /etc/os-release && echo "$VERSION_CODENAME")
echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared ${CODENAME} main" \
  > /etc/apt/sources.list.d/cloudflared.list

apt-get update -y
apt-get install -y cloudflared

echo "Listo: $(cloudflared --version)"
echo ""
echo "Próximos pasos (manuales, ver docs/cloudflare-setup.md):"
echo "  1. cloudflared tunnel login"
echo "  2. cloudflared tunnel create mop-cometidos"
echo "  3. Crear /etc/cloudflared/config.yml (ver scripts/cloudflared-config.example.yml)"
echo "  4. cloudflared tunnel route dns mop-cometidos app.simple-cometidos-mop.cl"
echo "  5. cloudflared service install"
