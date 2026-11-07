# Si agregas un COPY de un archivo nuevo, agregalo tambien en .github/filters.yml
# (si no, un cambio en ese archivo no dispara build ni deploy de esta imagen).
# Debian 13 (trixie) en vez de Ubuntu 22.04: trae Chromium en sus repositorios
# oficiales (amd64 y arm64, con parches de seguridad de Debian). En Ubuntu solo
# existe como snap, asi que se instalaba desde el PPA de un tercero
# (ppa:xtradeb/apps): cuando Launchpad se caia la imagen no se podia construir
# (2026-10-21, 503 en ambas arquitecturas) y apt confiaba como root en ese repo.
FROM debian:13.7-slim

ENV DEBIAN_FRONTEND=noninteractive

# Las librerias graficas que antes se listaban a mano las trae chromium como
# dependencias. Las fuentes van explicitas porque --no-install-recommends las omite.
RUN apt-get update && apt-get install -y --no-install-recommends \
    openconnect \
    dnsmasq-base \
    xvfb \
    x11vnc \
    python3 \
    python3-venv \
    nginx-light \
    openbox \
    pcmanfm \
    tint2 \
    xterm \
    chromium \
    fonts-liberation \
    fonts-dejavu-core \
    ca-certificates \
    curl \
    procps \
    && rm -rf /var/lib/apt/lists/*

# websockify + noVNC via pip/tarball en vez de los paquetes apt (novnc,
# websockify) -- esos arrastran python3-oslo.config (libreria de config de
# OpenStack, sin relacion) y versiones de numpy/PIL antiguas.
# En un venv: Debian 13 no permite `pip install` sobre el Python del sistema (PEP 668).
RUN python3 -m venv /opt/websockify \
    && /opt/websockify/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/websockify/bin/pip install --no-cache-dir websockify==0.13.0 \
    && ln -s /opt/websockify/bin/websockify /usr/local/bin/websockify \
    && curl -fsSL https://github.com/novnc/noVNC/archive/refs/tags/v1.7.0.tar.gz \
        | tar xz -C /usr/share \
    && mv /usr/share/noVNC-1.7.0 /usr/share/novnc

COPY novnc-nginx.conf /etc/nginx/novnc.conf
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

ENTRYPOINT ["/entrypoint.sh"]
