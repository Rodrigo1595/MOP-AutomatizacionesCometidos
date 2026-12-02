// Pruebas de los reportes diarios/semanales (node:test, sin BD): el modelo se
// reemplaza por un stub antes de cargar el servicio.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

let filasHistorial = [];
const pedidos = [];
function stub(rel, exportsObj) {
  const archivo = require.resolve(path.join('..', 'src', rel));
  require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportsObj };
}
stub('models/cometido.model', {
  ultimosDias: async () => [],
  conHistorialEntre: async (desde, hasta) => { pedidos.push([desde, hasta]); return filasHistorial; },
});
// El controlador carga el correo semanal (que usa Prisma): sin BD en la CI.
stub('services/reporte-semanal.service', { enviarAhora: async () => ({ estado: 'enviado' }) });

const reportes = require('../src/services/reportes.service');
const { listar, detalle } = require('../src/controllers/reportes.controller');
const { diaLocal, lunesDe } = reportes._internos;

function respuesta() {
  return {
    status: 0, body: null,
    writeHead(s) { this.status = s; },
    end(txt) { this.body = JSON.parse(txt); },
  };
}

const cometido = (iso, estado, extra = {}) => ({ creado_en: new Date(iso), estado, min_total: null, monto_clp: null, ...extra });

test('el dia es el de Chile, no el de UTC', () => {
  // 02:00 UTC del 18 = 23:00 del 17 en Chile (UTC-3 en noviembre).
  assert.equal(diaLocal(new Date('2026-11-18T02:00:00Z')), '2026-11-17');
  assert.equal(diaLocal(new Date('2026-11-18T04:00:00Z')), '2026-11-18');
});

test('la semana empieza el lunes', () => {
  assert.equal(lunesDe('2026-11-18'), '2026-11-16'); // miercoles
  assert.equal(lunesDe('2026-11-16'), '2026-11-16'); // lunes
  assert.equal(lunesDe('2026-11-22'), '2026-11-16'); // domingo
  assert.equal(lunesDe('2026-01-01'), '2025-12-29'); // cruza el año
});

test('agrupa por dia con totales, el mas reciente primero', () => {
  const filas = reportes.agrupar([
    cometido('2026-11-17T15:00:00Z', 'en_firma', { min_total: 4, monto_clp: 50000 }),
    cometido('2026-11-17T16:00:00Z', 'excepcion', { min_total: 2 }),
    cometido('2026-11-16T15:00:00Z', 'en_proceso'),
  ], 'diario');
  assert.deepEqual(filas.map((f) => f.clave), ['2026-11-17', '2026-11-16']);
  assert.deepEqual(filas[0], {
    clave: '2026-11-17', desde: '2026-11-17', hasta: '2026-11-17',
    total: 2, exitosos: 1, en_proceso: 0, con_problemas: 1, min_promedio: 3, monto_total: 50000,
  });
  assert.equal(filas[1].min_promedio, null);
});

test('agrupa por semana de lunes a domingo y descarta lo anterior a `desde`', () => {
  const filas = reportes.agrupar([
    cometido('2026-11-17T15:00:00Z', 'firmado'),
    cometido('2026-11-21T15:00:00Z', 'rechazado'),
    cometido('2026-11-10T15:00:00Z', 'en_firma'),
    cometido('2026-10-01T15:00:00Z', 'en_firma'),
  ], 'semanal', '2026-11-09');
  assert.deepEqual(filas.map((f) => [f.clave, f.hasta, f.total]), [['2026-11-16', '2026-11-22', 2], ['2026-11-09', '2026-11-15', 1]]);
});

test('valida el dia del calendario', () => {
  assert.ok(reportes.esDiaValido('2026-11-17'));
  assert.ok(!reportes.esDiaValido('2026-02-30'));
  assert.ok(!reportes.esDiaValido('17-11-2026'));
});

test('lista: periodo invalido -> 400', async () => {
  const res = respuesta();
  await listar({}, res, { url: new URL('http://x/api/reportes?periodo=mensual') });
  assert.equal(res.status, 400);
});

test('detalle: fecha invalida -> 400; periodo invalido -> 400', async () => {
  let res = respuesta();
  await detalle({}, res, { params: ['diario', '2026-13-01'] });
  assert.equal(res.status, 400);
  res = respuesta();
  await detalle({}, res, { params: ['anual', '2026-11-17'] });
  assert.equal(res.status, 400);
});

test('detalle semanal: lleva la fecha al lunes y deja solo los dias de esa semana en Chile', async () => {
  const historial = { estados_proceso: [], operaciones: [] };
  filasHistorial = [
    { ...cometido('2026-11-16T02:00:00Z', 'en_firma'), ...historial }, // domingo 15 en Chile: fuera
    { ...cometido('2026-11-16T12:00:00Z', 'en_firma'), ...historial },
    { ...cometido('2026-11-23T02:00:00Z', 'excepcion'), ...historial }, // domingo 22 en Chile: dentro
    { ...cometido('2026-11-23T12:00:00Z', 'en_firma'), ...historial }, // lunes 23: fuera
  ];
  const res = respuesta();
  await detalle({}, res, { params: ['semanal', '2026-11-19'] });
  assert.equal(res.status, 200);
  assert.equal(res.body.clave, '2026-11-16');
  assert.equal(res.body.hasta, '2026-11-22');
  assert.equal(res.body.cometidos.length, 2);
  assert.equal(res.body.resumen.con_problemas, 1);
  const [desde, hasta] = pedidos.at(-1);
  assert.equal(desde.toISOString(), '2026-11-15T00:00:00.000Z');
  assert.equal(hasta.toISOString(), '2026-11-24T00:00:00.000Z');
});
