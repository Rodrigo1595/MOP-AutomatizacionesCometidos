# Node 24 LTS (soporte hasta 2028-04-30), version fija: la etiqueta flotante
# "24-alpine" dejaba la version real al dia del build, y el deploy selectivo no
# reconstruye por parches de la base. Subir aqui, en Dockerfile.n8n y en chatbot/Dockerfile.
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
