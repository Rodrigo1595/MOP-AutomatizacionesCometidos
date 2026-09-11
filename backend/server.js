// Placeholder minimo hasta que EP-04 (Backend/API/Auth) tenga codigo real.
// Reemplazar por la app definitiva sin tocar el docker-compose.yml raiz
// (misma imagen node:20-alpine, mismo CMD/puerto).
const http = require('http');

const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Backend MOP Cometidos - placeholder (EP-04 pendiente)');
});

server.listen(PORT, () => {
  console.log(`Backend placeholder escuchando en :${PORT}`);
});
