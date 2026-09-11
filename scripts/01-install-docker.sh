#!/usr/bin/env bash
# Instala Docker Engine + Compose plugin en el servidor Oracle (Ubuntu 24.04, ARM64).
# Idempotente: se puede correr varias veces sin romper nada.
#
# Uso: copiar al servidor y ejecutar con sudo, o via SSH:
#   ssh ubuntu@<ORACLE_HOST> 'sudo bash -s' < scripts/01-install-docker.sh

set -euo pipefail

if command -v docker &> /dev/null; then
  echo "Docker ya está instalado ($(docker --version)). Nada que hacer."
  exit 0
fi

echo "Instalando dependencias..."
apt-get update -y
apt-get install -y ca-certificates curl

echo "Agregando repositorio oficial de Docker..."
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc

ARCH=$(dpkg --print-architecture)
CODENAME=$(. /etc/os-release && echo "$VERSION_CODENAME")
echo "deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${CODENAME} stable" \
  > /etc/apt/sources.list.d/docker.list

apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

systemctl enable --now docker

echo "Listo: $(docker --version) / $(docker compose version)"
