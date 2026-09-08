FROM ubuntu:22.04

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    openconnect \
    python3 \
    python3-pip \
    xvfb \
    x11vnc \
    novnc \
    websockify \
    openbox \
    pcmanfm \
    tint2 \
    xterm \
    libnss3 \
    libxss1 \
    libasound2 \
    libgbm1 \
    libxcomposite1 \
    libxdamage1 \
    libxfixes3 \
    libxrandr2 \
    libxrender1 \
    libxtst6 \
    libxi6 \
    libxcursor1 \
    libxinerama1 \
    libxkbcommon0 \
    libxkbcommon-x11-0 \
    libegl1 \
    libegl-mesa0 \
    libgl1 \
    libgl1-mesa-dri \
    libopengl0 \
    libgles2 \
    libdbus-1-3 \
    libfontconfig1 \
    libfreetype6 \
    libharfbuzz0b \
    libpng16-16 \
    libglib2.0-0 \
    ca-certificates \
    curl \
    procps \
    software-properties-common \
    && rm -rf /var/lib/apt/lists/*

# Chromium nativo (sin snap) — agrega el PPA manualmente sin gpg-agent
RUN curl -fsSL "https://keyserver.ubuntu.com/pks/lookup?op=get&search=0x5301FA4FD93244FBC6F6149982BB6851C64F6880" \
        | gpg --dearmor > /etc/apt/trusted.gpg.d/xtradeb-ubuntu-apps.gpg \
    && echo "deb https://ppa.launchpadcontent.net/xtradeb/apps/ubuntu/ jammy main" \
        > /etc/apt/sources.list.d/xtradeb-ubuntu-apps.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends chromium \
    && rm -rf /var/lib/apt/lists/*

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

ENTRYPOINT ["/entrypoint.sh"]
