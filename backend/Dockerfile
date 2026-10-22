# Node 24 LTS (soporte hasta 2028-04-30), version fija: con la etiqueta flotante
# "24-alpine" la version real dependia del dia del build y el deploy selectivo
# no reconstruye por parches de la base. Subir aqui y en Dockerfile.n8n/chatbot.
# 24.22.1: CVEs de octubre 2026 (Brotli RCE, verificacion de hostname TLS).
FROM node:24.22.1-alpine

WORKDIR /app
# Sin telemetria ni aviso de version del CLI de Prisma.
ENV CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY . .
# Cliente de Prisma generado para esta imagen (el esquema esta en prisma/schema.prisma).
RUN npx prisma generate

EXPOSE 3000

# Al arrancar se aplican las migraciones pendientes (src/db/iniciar.js).
CMD ["node", "server.js"]
