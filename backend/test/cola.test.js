// Cola de cargas (node:test, sin BD): despachador y respuesta de GET /api/cola.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

let cola; let enviadas; let errores; let fallaN8n; let enCurso;
beforeEach(() => {
  cola = [{ id: 1, ambiente: 'produccion', carga: [{ rut: '1-9' }] }, { id: 2, ambiente: 'qa', carga: [{ rut: '2-7' }] }];
  enviadas = []; errores = []; fallaN8n = new Set(); enCurso = false;
});

function stub(rel, exportsObj) {
  const archivo = require.resolve(path.join('..', 'src', rel));
  require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportsObj };
}
const listadoCola = { activas: [], recientes: [] };
stub('models/ejecucion.model', {
  // Como la BD: solo sale una si no hay otra en curso.
  tomarSiguiente: async () => {
    if (enCurso || !cola.length) return null;
    enCurso = true;
    return cola.shift();
  },
  marcarError: async (id, msg) => { errores.push([id, msg]); enCurso = false; },
  cola: async () => listadoCola,
});
stub('models/cometido.model', {});
stub('services/n8n.service', {
  enviarCarga: async (id, carga, ambiente, firmantes) => {
    if (fallaN8n.has(id)) throw new Error('n8n respondió 500');
    enviadas.push({ id, carga, ambiente, firmantes });
  },
});
stub('services/firmantes.service', { firmantesDe: async (amb) => [{ responsable: `P ${amb}`, rol: 'FIRMANTE' }] });

const { despachar } = require('../src/services/cola.service');
const ctrl = require('../src/controllers/ejecuciones.controller');

test('sale una carga a la vez, con las personas del Firmador de su ambiente', async () => {
  await despachar();
  assert.deepEqual(enviadas.map((e) => [e.id, e.ambiente, e.firmantes[0].responsable]), [[1, 'produccion', 'P produccion']]);
  // Termina la 1 (n8n informa): sale la 2.
  enCurso = false;
  await despachar();
  assert.deepEqual(enviadas.map((e) => e.id), [1, 2]);
  assert.equal(enviadas[1].ambiente, 'qa');
});

test('si n8n no acepta una carga, queda en error y sale la siguiente', async () => {
  fallaN8n.add(1);
  await despachar();
  assert.deepEqual(errores.map((e) => e[0]), [1]);
  assert.deepEqual(enviadas.map((e) => e.id), [2]);
});

test('dos llamadas a la vez comparten la misma vuelta', async () => {
  const [a, b] = [despachar(), despachar()];
  assert.equal(a, b);
  await a;
  assert.equal(enviadas.length, 1);
});

function respuesta() {
  return { status: 0, body: null, writeHead(s) { this.status = s; }, end(t) { this.body = JSON.parse(t); } };
}
const ej = (o) => ({ archivo: 'x.xlsm', total_filas: 3, creada: new Date(), iniciada: null, terminada: null, error: null, usuario_id: 7, usuario: { email: 'a@x.cl' }, ...o });

test('GET /api/cola: posiciones, la del otro ambiente sin datos, y quien puede quitar', async () => {
  listadoCola.activas = [
    ej({ id: 10, estado: 'en_proceso', ambiente: 'qa' }),
    ej({ id: 11, estado: 'en_cola', ambiente: 'produccion' }),
    ej({ id: 12, estado: 'en_cola', ambiente: 'produccion', usuario_id: 8, usuario: { email: 'b@x.cl' } }),
  ];
  const res = respuesta();
  await ctrl.cola({}, res, { sesion: { id: 7, rol: 'Analista RRHH' }, ambiente: 'produccion' });
  const [a, b, c] = res.body.activas;
  assert.deepEqual([a.estado, a.otroAmbiente, a.id, a.archivo, a.subidaPor], ['en_proceso', true, null, null, null]);
  assert.deepEqual([b.posicion, b.puedeQuitar, c.posicion, c.puedeQuitar], [1, true, 2, false]);

  const admin = respuesta();
  await ctrl.cola({}, admin, { sesion: { id: 1, rol: 'Administrador' }, ambiente: 'produccion' });
  assert.equal(admin.body.activas[2].puedeQuitar, true);
});
