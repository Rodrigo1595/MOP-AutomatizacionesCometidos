// Pruebas de la traduccion del resultado del RPA a operaciones por sistema
// (log_operaciones) y de lo que procesarResultado agrega (node:test, sin BD).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { operacionesDeFila } = require('../src/services/operaciones-rpa');
const { procesarResultado } = require('../src/services/ejecuciones.service');

const resumen = (ops) => ops.map((o) => `${o.sistema}:${o.resultado}`);

test('fila exitosa: las cuatro fases, con los numeros obtenidos', () => {
  const ops = operacionesDeFila({
    ok: true, rut: '1-9', monto: 106777, numeroProceso: '5001', numeroCometido: '9001', numeroExpediente: '71', pasos: [],
  });
  assert.deepEqual(resumen(ops), ['RRHH:EXITOSO', 'SSD:EXITOSO', 'RRHH:EXITOSO', 'FIRMADOR:EXITOSO']);
  assert.match(ops[0].detalle, /monto calculado \$106\.777/);
  assert.match(ops[1].detalle, /N° de proceso 5001/);
  assert.match(ops[2].detalle, /N° 9001/);
  assert.match(ops[3].detalle, /expediente N° 71/);
});

test('falla en el login de RRHH: un solo ERROR en RRHH', () => {
  const ops = operacionesDeFila({ ok: false, rut: '1-9', error: 'Timeout 30000ms exceeded', pasos: ['RRHH: login'] });
  assert.deepEqual(resumen(ops), ['RRHH:ERROR']);
  assert.equal(ops[0].detalle, 'Timeout 30000ms exceeded');
});

test('con pasos: un error generico dentro de SSD se anota en SSD', () => {
  const ops = operacionesDeFila({
    ok: false, rut: '1-9', nombre: 'X', monto: 5000, error: 'Timeout 30000ms exceeded',
    pasos: ['RRHH: login', 'RRHH: leer el monto calculado', 'SSD: login'],
  });
  assert.deepEqual(resumen(ops), ['RRHH:EXITOSO', 'SSD:ERROR']);
});

test('traba CONFIRMAR_RRHH_SSD: RRHH ok y SSD con el aviso', () => {
  const error = 'SSD: formulario llenado pero no grabado (CONFIRMAR_RRHH_SSD no está en true).';
  const ops = operacionesDeFila({ ok: false, rut: '1-9', error, pasos: ['RRHH: login', 'SSD: login'] });
  assert.deepEqual(resumen(ops), ['RRHH:EXITOSO', 'SSD:ERROR']);
  assert.equal(ops[1].detalle, error);
});

test('con N° de proceso pero sin N° de cometido: fallo al grabar en RRHH', () => {
  const ops = operacionesDeFila({
    ok: false, rut: '1-9', numeroProceso: '5001', error: 'Timeout',
    pasos: ['RRHH: login', 'SSD: login', 'RRHH: grabar cometido y capturar N° de Cometido'],
  });
  assert.deepEqual(resumen(ops), ['RRHH:EXITOSO', 'SSD:EXITOSO', 'RRHH:ERROR']);
});

test('con pasos: si fallo al imprimir el PDF (aun en RRHH) no culpa al Firmador', () => {
  const ops = operacionesDeFila({
    ok: false, rut: '1-9', numeroProceso: '5001', numeroCometido: '9001', error: 'download timeout',
    pasos: ['RRHH: login', 'SSD: login', 'RRHH: imprimir cometido y guardar el PDF de la resolución'],
  });
  assert.deepEqual(resumen(ops), ['RRHH:EXITOSO', 'SSD:EXITOSO', 'RRHH:ERROR']);
});

test('falla en Firmador: tres EXITOSO y el ERROR en FIRMADOR', () => {
  const ops = operacionesDeFila({
    ok: false, rut: '1-9', numeroProceso: '5001', numeroCometido: '9001',
    error: 'Firmador no encontró el documento SSD con N° de Proceso 5001', pasos: ['RRHH: login', 'SSD: login', 'Firmador: login'],
  });
  assert.deepEqual(resumen(ops), ['RRHH:EXITOSO', 'SSD:EXITOSO', 'RRHH:EXITOSO', 'FIRMADOR:ERROR']);
});

test('sin pasos (resultado antiguo): se deduce de los numeros y del prefijo del error', () => {
  assert.deepEqual(resumen(operacionesDeFila({ ok: false, error: 'SSD: no respondió' })), ['RRHH:EXITOSO', 'SSD:ERROR']);
  assert.deepEqual(resumen(operacionesDeFila({ ok: false, error: 'algo raro' })), ['RRHH:ERROR']);
  assert.deepEqual(
    resumen(operacionesDeFila({ ok: false, numeroProceso: '1', numeroCometido: '2', error: 'x' })),
    ['RRHH:EXITOSO', 'SSD:EXITOSO', 'RRHH:EXITOSO', 'FIRMADOR:ERROR'],
  );
});

test('un error largo se corta a 300 caracteres', () => {
  const ops = operacionesDeFila({ ok: false, error: 'x'.repeat(1000), pasos: [] });
  assert.equal(ops[0].detalle.length, 300);
});

test('procesarResultado agrega las operaciones a cada fila y el dia de Chile del reporte', () => {
  const r = procesarResultado({
    ok: true, duracionMs: 60000,
    resultado: { filas: [{ ok: true, rut: '1-9', numeroProceso: '1', numeroCometido: '2', numeroExpediente: '3' }] },
  }, new Date('2026-11-19T02:30:00Z')); // 23:30 del 18 en Chile
  assert.equal(r.fechaReporte, '2026-11-18');
  assert.equal(r.filas[0].operaciones.length, 4);
});
