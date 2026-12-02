// Personas del Firmador desde Parametros (node:test, sin BD).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const hijos = {
  'firmador.qa.aprobador': ['ANA MARÍA SOTO VERA'],
  'firmador.qa.firmante': ['JORGE PÉREZ LAGOS', '  ', 'CLAUDIA ROJAS MUÑOZ'],
};
const archivo = require.resolve(path.join('..', 'src', 'models', 'parametro.model'));
require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: { hijosDeClave: async (c) => hijos[c] || [] } };
const { firmantesDe } = require('../src/services/firmantes.service');

test('aprobadores y luego firmantes, en orden, sin tildes (la ñ se deja) y sin vacios', async () => {
  assert.deepEqual(await firmantesDe('qa'), [
    { responsable: 'ANA MARIA SOTO VERA', rol: 'APROBADOR' },
    { responsable: 'JORGE PEREZ LAGOS', rol: 'FIRMANTE' },
    { responsable: 'CLAUDIA ROJAS MUÑOZ', rol: 'FIRMANTE' },
  ]);
});

test('sin personas en el ambiente: lista vacia (el script usa FIRMADOR_PERSONAS)', async () => {
  assert.deepEqual(await firmantesDe('produccion'), []);
});
