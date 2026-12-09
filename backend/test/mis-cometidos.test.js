// Pruebas de GET /api/mis-cometidos y GET /api/cometidos?rut= (node:test, sin BD):
// el modelo se reemplaza por un stub antes de cargar el controlador.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const FILAS = {
  '11111111-1': [{
    numero_cometido_rrhh: '9001', numero_expediente_firmador: null, numero_proceso_ssd: '77', nombre: 'PERSONA FICTICIA',
    estado: 'excepcion', creado_en: new Date('2026-11-14T15:00:00Z'), monto_clp: 54000, excepcion: 'Selector no encontrado en SSD',
  }],
};
const pedidos = [];
const ambientesPedidos = [];
function stub(rel, exportsObj) {
  const archivo = require.resolve(path.join('..', 'src', rel));
  require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportsObj };
}
let diasPedidos = [];
stub('models/cometido.model', {
  porRut: async (rut, ambiente) => { pedidos.push(rut); ambientesPedidos.push(ambiente); return (FILAS[rut] || []).map((f) => ({ ...f, ambiente: ambiente || 'qa' })); },
  recientes: async (dias, ambiente) => { diasPedidos.push([dias, ambiente]); return Object.entries(FILAS).flatMap(([rut, fs]) => fs.map((f) => ({ ...f, rut }))); },
});
// El controlador tambien importa la carga (n8n y ejecuciones): sin Prisma en el test.
stub('models/ejecucion.model', {});
stub('services/n8n.service', {});
stub('services/firmantes.service', { firmantesDe: async () => [] });

const { mios, buscar } = require('../src/controllers/cometidos.controller');

// Respuesta falsa que guarda status y JSON.
function respuesta() {
  return {
    status: 0, body: null,
    writeHead(s) { this.status = s; },
    end(txt) { this.body = JSON.parse(txt); },
  };
}
const url = (q) => new URL(`http://x/api/cometidos${q}`);

test('Consulta ve sus cometidos sin el texto de la excepcion', async () => {
  const res = respuesta();
  await mios({}, res, { sesion: { id: 2, rol: 'Consulta', rut: '11111111-1' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.rut, '11111111-1');
  assert.equal(res.body.cometidos.length, 1);
  assert.equal(res.body.cometidos[0].estado, 'excepcion');
  assert.equal(res.body.cometidos[0].creado_en, '2026-11-14T15:00:00.000Z');
  assert.equal(res.body.cometidos[0].nombre, 'PERSONA FICTICIA');
  assert.ok(!('excepcion' in res.body.cometidos[0]));
});

test('Analista ve el detalle de la excepcion en sus cometidos', async () => {
  const res = respuesta();
  await mios({}, res, { sesion: { id: 3, rol: 'Analista RRHH', rut: '11111111-1' } });
  assert.equal(res.body.cometidos[0].excepcion, 'Selector no encontrado en SSD');
});

test('usuario sin RUT: lista vacia, sin consultar la BD', async () => {
  const antes = pedidos.length;
  const res = respuesta();
  await mios({}, res, { sesion: { id: 4, rol: 'Consulta', rut: null } });
  assert.deepEqual(res.body, { rut: null, cometidos: [] });
  assert.equal(pedidos.length, antes);
});

test('busqueda normaliza el RUT (con puntos) y rechaza uno invalido o vacio', async () => {
  let res = respuesta();
  await buscar({}, res, { url: url('?rut=11.111.111-1') });
  assert.equal(res.status, 200);
  assert.equal(res.body.rut, '11111111-1');
  assert.equal(res.body.cometidos[0].excepcion, 'Selector no encontrado en SSD');

  for (const q of ['?rut=11111111-2', '?rut=abc', '']) {
    res = respuesta();
    await buscar({}, res, { url: url(q) });
    assert.equal(res.status, 400, q);
  }
});

test('busqueda sin RUT: los ultimos N dias (1 a 30) del ambiente, con el RUT de cada uno', async () => {
  let res = respuesta();
  await buscar({}, res, { url: url('?dias=30'), ambiente: 'qa' });
  assert.equal(res.status, 200);
  assert.equal(res.body.rut, null);
  assert.equal(res.body.dias, 30);
  assert.ok(res.body.cometidos.length > 0);
  assert.ok(res.body.cometidos.every((c) => c.rut && 'excepcion' in c));
  assert.deepEqual(diasPedidos.at(-1), [30, 'qa']);
  for (const q of ['?dias=0', '?dias=31', '?dias=abc', '?dias=']) {
    res = respuesta();
    await buscar({}, res, { url: url(q) });
    assert.equal(res.status, 400, q);
  }
});

test('Mis cometidos trae los dos ambientes (cada uno con el suyo); la busqueda por RUT, solo el de la sesion', async () => {
  ambientesPedidos.length = 0;
  let res = respuesta();
  await mios({}, res, { sesion: { id: 2, rol: 'Consulta', rut: '11111111-1' }, ambiente: 'produccion' });
  assert.deepEqual(ambientesPedidos, [null]);
  assert.equal(res.body.cometidos[0].ambiente, 'qa');

  res = respuesta();
  await buscar({}, res, { url: url('?rut=11111111-1'), ambiente: 'produccion' });
  assert.deepEqual(ambientesPedidos, [null, 'produccion']);
});
