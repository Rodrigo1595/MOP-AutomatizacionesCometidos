FROM ollama/ollama:latest

ENV DEBIAN_FRONTEND=noninteractive

# Node.js para el servicio de chat (server.js) que corre junto a Ollama
# dentro del mismo contenedor.
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && curl -fsSL https://deb.nodesource.com/setup_24.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
COPY server.js ./

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 11434 3001

ENTRYPOINT ["/entrypoint.sh"]
