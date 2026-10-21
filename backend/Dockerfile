# Node 24 LTS (soporte hasta 2028-04-30). Node 20 dejo de tener parches el 2026-04-30.
FROM node:24-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY . .

EXPOSE 3000

CMD ["node", "server.js"]
