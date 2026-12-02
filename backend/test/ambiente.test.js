// El ambiente QA solo lo puede pedir un Administrador (header X-Ambiente: qa).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ambienteDe } = require('../src/middleware/ambiente');
const { webhookDe } = require('../src/services/n8n.service');

const req = (valor) => ({ headers: valor === undefined ? {} : { 'x-ambiente': valor } });

test('Administrador con X-Ambiente: qa trabaja en QA', () => {
  assert.equal(ambienteDe(req('qa'), { rol: 'Administrador' }), 'qa');
  assert.equal(ambienteDe(req(' QA '), { rol: 'Administrador' }), 'qa');
});

test('sin header, con otro valor o sin sesion es produccion', () => {
  assert.equal(ambienteDe(req(), { rol: 'Administrador' }), 'produccion');
  assert.equal(ambienteDe(req('staging'), { rol: 'Administrador' }), 'produccion');
  assert.equal(ambienteDe(req('qa'), null), 'produccion');
});

test('ningun otro rol puede pedir QA', () => {
  for (const rol of ['Supervisor', 'Analista RRHH', 'Consulta']) {
    assert.equal(ambienteDe(req('qa'), { rol }), 'produccion', rol);
  }
});

test('cada ambiente va a su propio workflow de n8n', () => {
  assert.match(webhookDe('qa'), /subir-cometidos-qa$/);
  assert.doesNotMatch(webhookDe('produccion'), /-qa$/);
});
