// Utilidades HTTP sin framework: responder JSON, leer el body y un router minimo.

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function leerJson(req, limite = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > limite) { reject(new Error('Body demasiado grande')); req.destroy(); }
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch (err) { reject(err); }
    });
    req.on('error', reject);
  });
}

// Recorre la tabla de rutas en orden: la primera con mismo metodo (o sin metodo)
// y ruta que calce atiende la request. Devuelve false si ninguna calza.
// Cada ruta: { metodo?, ruta: RegExp, handler(req, res, ctx) }; los grupos de la
// regex llegan en ctx.params.
async function despachar(rutas, req, res, ctx) {
  for (const r of rutas) {
    if (r.metodo && r.metodo !== req.method) continue;
    const m = ctx.url.pathname.match(r.ruta);
    if (!m) continue;
    await r.handler(req, res, { ...ctx, params: m.slice(1) });
    return true;
  }
  return false;
}

module.exports = { json, leerJson, despachar };
