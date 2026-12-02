// Pruebas del router publico (node:test, sin BD): rutas inexistentes -> 404,
// metodo no permitido -> 405, sin sesion -> 401, sin rol -> 403.
// Los controladores y auth.service se reemplazan por stubs antes de cargar el
// router, para no tocar Prisma ni PostgreSQL.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');

const SESIONES = { 'token-admin': { id: 1, rol: 'Administrador' }, 'token-consulta': { id: 2, rol: 'Consulta' } };

function stub(rel, exportsObj) {
  const archivo = require.resolve(path.join('..', 'src', rel));
  require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportsObj };
}
const ok = (nombre) => (req, res) => { req.resume(); res.writeHead(200); res.end(nombre); };

stub('services/auth.service', {
  sesionDeRequest: async (req) => SESIONES[(req.headers.authorization || '').replace('Bearer ', '')] || null,
  tieneRol: (sesion, ...roles) => Boolean(sesion) && roles.includes(sesion.rol),
});
stub('controllers/auth.controller', { login: ok('login') });
stub('controllers/enlaces.controller', { consultar: ok('enlace-consultar'), usar: ok('enlace-usar') });
stub('controllers/mfa.controller', {
  verificar: ok('mfa-verificar'), enrolar: ok('mfa-enrolar'), activar: ok('mfa-activar'), cuenta: ok('cuenta'),
  enrolarCuenta: ok('cuenta-enrolar'), activarCuenta: ok('cuenta-activar'), regenerarCodigos: ok('cuenta-codigos'),
  desactivarCuenta: ok('cuenta-desactivar'), restablecer: ok('restablecer-mfa'),
});
stub('controllers/chat.controller', { proxyChat: ok('chat') });
stub('controllers/cometidos.controller', { subir: ok('subir'), validar: ok('validar'), mios: ok('mios'), buscar: ok('buscar') });
stub('controllers/ejecuciones.controller', { obtener: ok('ejecucion') });
stub('controllers/kpis.controller', { obtener: ok('kpis') });
stub('controllers/parametros.controller', { listar: ok('parametros'), crear: ok('parametro-crear'), actualizar: ok('parametro-actualizar'), eliminar: ok('parametro-eliminar') });
stub('controllers/reportes.controller', { listar: ok('reportes'), detalle: ok('reporte-detalle') });
stub('controllers/usuarios.controller', { listarRoles: ok('roles'), listar: ok('usuarios'), crear: ok('crear'), actualizar: ok('actualizar'), enviarEnlace: ok('enviar-enlace') });

const { manejar } = require('../src/routes/publico');

let servidor;
let base;
before(async () => {
  servidor = http.createServer(manejar);
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor.close());

const pedir = (metodo, ruta, token) =>
  fetch(base + ruta, { method: metodo, headers: token ? { Authorization: `Bearer ${token}` } : {} });

test('rutas inexistentes fuera de /api responden 404 JSON', async () => {
  for (const ruta of ['/', '/.well-known/security.txt', '/no-existe']) {
    const r = await pedir('GET', ruta);
    assert.equal(r.status, 404, ruta);
    assert.deepEqual(await r.json(), { error: 'Ruta no encontrada.' });
  }
});

test('ruta inexistente bajo /api: 401 sin sesion, 404 con sesion', async () => {
  assert.equal((await pedir('GET', '/api/no-existe')).status, 401);
  assert.equal((await pedir('GET', '/api/no-existe', 'token-consulta')).status, 404);
});

test('/health y las rutas conocidas siguen respondiendo', async () => {
  assert.equal((await pedir('GET', '/health')).status, 200);
  assert.equal(await (await pedir('POST', '/api/login')).text(), 'login');
  assert.equal(await (await pedir('GET', '/api/kpis', 'token-admin')).text(), 'kpis');
  assert.equal(await (await pedir('GET', '/api/reportes?periodo=semanal', 'token-admin')).text(), 'reportes');
  assert.equal(await (await pedir('GET', '/api/reportes/diario/2026-11-18', 'token-admin')).text(), 'reporte-detalle');
});

test('Consulta solo ve sus cometidos: mis-cometidos si, busqueda/KPIs/reportes/ejecuciones no', async () => {
  assert.equal(await (await pedir('GET', '/api/mis-cometidos', 'token-consulta')).text(), 'mios');
  for (const ruta of ['/api/cometidos?rut=11111111-1', '/api/kpis', '/api/reportes', '/api/reportes/diario/2026-11-18', '/api/ejecuciones/1']) {
    assert.equal((await pedir('GET', ruta, 'token-consulta')).status, 403, ruta);
  }
  assert.equal((await pedir('POST', '/api/chat', 'token-consulta')).status, 403);
  assert.equal(await (await pedir('POST', '/api/chat', 'token-admin')).text(), 'chat');
  assert.equal(await (await pedir('GET', '/api/cometidos?rut=11111111-1', 'token-admin')).text(), 'buscar');
  assert.equal(await (await pedir('GET', '/api/ejecuciones/1', 'token-admin')).text(), 'ejecucion');
  assert.equal((await pedir('GET', '/api/mis-cometidos')).status, 401);
});

test('metodo no permitido sobre usuarios/roles: 403 sin rol admin, 405 con admin', async () => {
  assert.equal((await pedir('DELETE', '/api/usuarios/5', 'token-consulta')).status, 403);
  const r = await pedir('DELETE', '/api/usuarios/5', 'token-admin');
  assert.equal(r.status, 405);
  assert.deepEqual(await r.json(), { error: 'Método no permitido.' });
  assert.equal((await pedir('POST', '/api/roles', 'token-admin')).status, 405);
});

test('los enlaces del correo no piden sesion; solo POST', async () => {
  assert.equal(await (await pedir('POST', '/api/enlace/consultar')).text(), 'enlace-consultar');
  assert.equal(await (await pedir('POST', '/api/enlace/usar')).text(), 'enlace-usar');
  assert.equal((await pedir('GET', '/api/enlace/usar')).status, 401);
});

test('enviar enlace a un usuario: solo Administrador, solo POST', async () => {
  assert.equal((await pedir('POST', '/api/usuarios/5/enlace')).status, 401);
  assert.equal((await pedir('POST', '/api/usuarios/5/enlace', 'token-consulta')).status, 403);
  assert.equal(await (await pedir('POST', '/api/usuarios/5/enlace', 'token-admin')).text(), 'enviar-enlace');
  assert.equal((await pedir('GET', '/api/usuarios/5/enlace', 'token-admin')).status, 405);
});

test('pasos del MFA en el login: sin sesion (el desafio va en el body), solo POST', async () => {
  for (const paso of ['verificar', 'enrolar', 'activar']) {
    assert.equal(await (await pedir('POST', `/api/mfa/${paso}`)).text(), `mfa-${paso}`);
    assert.equal((await pedir('GET', `/api/mfa/${paso}`)).status, 401);
  }
});

test('Mi cuenta: exige sesion, sirve a cualquier rol', async () => {
  assert.equal((await pedir('GET', '/api/cuenta')).status, 401);
  assert.equal((await pedir('POST', '/api/cuenta/mfa/codigos')).status, 401);
  assert.equal(await (await pedir('GET', '/api/cuenta', 'token-consulta')).text(), 'cuenta');
  for (const [ruta, nombre] of [['enrolar', 'cuenta-enrolar'], ['activar', 'cuenta-activar'], ['codigos', 'cuenta-codigos'], ['desactivar', 'cuenta-desactivar']]) {
    assert.equal(await (await pedir('POST', `/api/cuenta/mfa/${ruta}`, 'token-consulta')).text(), nombre);
  }
});

test('restablecer el MFA de otro usuario: solo Administrador, solo POST', async () => {
  assert.equal((await pedir('POST', '/api/usuarios/5/restablecer-mfa', 'token-consulta')).status, 403);
  assert.equal(await (await pedir('POST', '/api/usuarios/5/restablecer-mfa', 'token-admin')).text(), 'restablecer-mfa');
  assert.equal((await pedir('GET', '/api/usuarios/5/restablecer-mfa', 'token-admin')).status, 405);
});

test('maestro de parametros: solo Administrador; otro metodo 405', async () => {
  for (const [metodo, ruta] of [['GET', '/api/parametros'], ['POST', '/api/parametros'], ['PUT', '/api/parametros/3'], ['DELETE', '/api/parametros/3']]) {
    assert.equal((await pedir(metodo, ruta, 'token-consulta')).status, 403, `${metodo} ${ruta}`);
  }
  assert.equal(await (await pedir('GET', '/api/parametros?padre=3', 'token-admin')).text(), 'parametros');
  assert.equal(await (await pedir('POST', '/api/parametros', 'token-admin')).text(), 'parametro-crear');
  assert.equal(await (await pedir('PUT', '/api/parametros/3', 'token-admin')).text(), 'parametro-actualizar');
  assert.equal(await (await pedir('DELETE', '/api/parametros/3', 'token-admin')).text(), 'parametro-eliminar');
  assert.equal((await pedir('PATCH', '/api/parametros/3', 'token-admin')).status, 405);
  assert.equal((await pedir('DELETE', '/api/parametros', 'token-admin')).status, 405);
});
