# Version fija (antes "latest": cambiaba sola en cada build). Subir a mano,
# probar el chatbot en local y revisar las notas de Ollama antes del PR.
FROM ollama/ollama:0.40.8

ENV DEBIAN_FRONTEND=noninteractive

# Node.js para el servicio de chat (server.js) que corre junto a Ollama
# dentro del mismo contenedor. Version fija, igual que backend/Dockerfile
# (24.22.1: CVEs de Node de octubre 2026); sin ella se instalaba la ultima del dia.
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && curl -fsSL https://deb.nodesource.com/setup_24.x | bash - \
    && apt-get install -y --no-install-recommends nodejs=24.22.1-1nodesource1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
COPY server.js ./

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 11434 3001

ENTRYPOINT ["/entrypoint.sh"]
