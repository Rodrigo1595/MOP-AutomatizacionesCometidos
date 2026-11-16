// Pruebas de dos reglas de la migracion A (node:test, sin BD): Prisma se
// reemplaza por un cliente falso en memoria antes de cargar los modelos.
//  - Cambiar el RUT de un usuario al de una persona existente no la renombra.
//  - Una ejecucion con filas sin resultado no queda `terminada`.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// --- BD falsa ----------------------------------------------------------------
let personas; let usuarios; let cometidos; let ejecuciones; let logs;
beforeEach(() => {
  personas = [
    { id: 1, rut: '11111111-1', nombre: 'ANA PEREZ' },
    { id: 2, rut: '22222222-2', nombre: 'BENITO SOTO (nombre oficial de RRHH)' },
  ];
  usuarios = [{ id: 10, persona_id: 1, email: 'ana@ejemplo.cl' }];
  cometidos = [];
  ejecuciones = [{ id: 5 }];
  logs = [];
});

const conPersona = (u) => u && { ...u, persona: personas.find((p) => p.id === u.persona_id) || null };
const tx = {
  usuario: {
    findUnique: async ({ where }) => conPersona(usuarios.find((u) => u.id === where.id)),
    update: async ({ where, data }) => Object.assign(usuarios.find((u) => u.id === where.id), data),
  },
  persona: {
    upsert: async ({ where, create, update }) => {
      let p = personas.find((x) => x.rut === where.rut);
      if (p) Object.assign(p, update);
      else personas.push((p = { id: personas.length + 1, ...create }));
      return { id: p.id };
    },
    update: async ({ where, data }) => Object.assign(personas.find((p) => p.id === where.id), data),
  },
  cometido: {
    findMany: async ({ where }) => cometidos.filter((c) => c.ejecucion_id === where.ejecucion_id)
      .map((c) => ({ id: c.id, persona: personas.find((p) => p.id === c.persona_id) })),
    update: async ({ where, data }) => { const { estados_proceso, ...d } = data; Object.assign(cometidos.find((c) => c.id === where.id), d); },
  },
  ejecucion: {
    findUnique: async ({ where }) => ejecuciones.find((e) => e.id === where.id) || null,
    update: async ({ where, data }) => Object.assign(ejecuciones.find((e) => e.id === where.id), data),
  },
  logOperacion: { create: async ({ data }) => logs.push(data) },
};
const archivo = require.resolve(path.join('..', 'src', 'db', 'prisma'));
require.cache[archivo] = {
  id: archivo, filename: archivo, loaded: true, exports: { $transaction: async (fn) => fn(tx) },
};

const usuarioModel = require('../src/models/usuario.model');
const ejecucionModel = require('../src/models/ejecucion.model');

// --- Cambio de RUT -----------------------------------------------------------

test('cambiar el RUT al de una persona existente no la renombra (el mantenedor manda el nombre actual)', async () => {
  // Lo que manda el formulario: todos los campos, con el nombre sin tocar.
  await usuarioModel.actualizar(10, { rut: '22222222-2', nombre: 'ANA PEREZ' });
  assert.equal(usuarios[0].persona_id, 2);
  assert.equal(personas[1].nombre, 'BENITO SOTO (nombre oficial de RRHH)');
  assert.equal(personas[0].nombre, 'ANA PEREZ', 'la persona anterior tampoco cambia');
});

test('cambiar el RUT sin mandar nombre tampoco renombra a la persona destino', async () => {
  await usuarioModel.actualizar(10, { rut: '22222222-2' });
  assert.equal(personas[1].nombre, 'BENITO SOTO (nombre oficial de RRHH)');
});

test('cambiar RUT y nombre a la vez si renombra (el admin lo cambio a proposito)', async () => {
  await usuarioModel.actualizar(10, { rut: '22222222-2', nombre: 'Benito Soto' });
  assert.equal(usuarios[0].persona_id, 2);
  assert.equal(personas[1].nombre, 'Benito Soto');
});

test('RUT nuevo sin persona: la crea con el nombre del usuario', async () => {
  await usuarioModel.actualizar(10, { rut: '33333333-3', nombre: 'ANA PEREZ' });
  const nueva = personas.find((p) => p.rut === '33333333-3');
  assert.equal(nueva.nombre, 'ANA PEREZ');
  assert.equal(usuarios[0].persona_id, nueva.id);
});

test('solo cambiar el nombre renombra su propia persona', async () => {
  await usuarioModel.actualizar(10, { nombre: 'Ana María Pérez' });
  assert.equal(personas[0].nombre, 'Ana María Pérez');
  assert.equal(personas[1].nombre, 'BENITO SOTO (nombre oficial de RRHH)');
});

// --- Resultado de una ejecucion ---------------------------------------------

function cargaDeTres() {
  personas.push({ id: 3, rut: '33333333-3', nombre: 'CARLA DIAZ' });
  cometidos = [1, 2, 3].map((n) => ({ id: n, ejecucion_id: 5, persona_id: n, estado: 'en_proceso' }));
}
const ok = (rut) => ({ ok: true, rut, numeroProceso: `P${rut[0]}`, numeroCometido: `C${rut[0]}` });

test('una carga de 3 filas con un solo resultado no queda terminada', async () => {
  cargaDeTres();
  await ejecucionModel.guardarResultado(5, {
    filas: [ok('11111111-1')], minPorFila: 1, estado: 'terminada', duracionMs: 60000, error: null, errorGeneral: null,
  });
  assert.deepEqual(cometidos.map((c) => c.estado), ['en_firma', 'excepcion', 'excepcion']);
  assert.equal(ejecuciones[0].estado, 'con_errores');
  assert.match(ejecuciones[0].error, /^2 fila\(s\)/);
});

test('un resultado con el RUT de otra fila tampoco deja la ejecucion terminada', async () => {
  cargaDeTres();
  await ejecucionModel.guardarResultado(5, {
    filas: [ok('11111111-1'), ok('33333333-3'), ok('22222222-2')], minPorFila: 1, estado: 'terminada',
    duracionMs: 60000, error: null, errorGeneral: null,
  });
  assert.deepEqual(cometidos.map((c) => c.estado), ['en_firma', 'excepcion', 'excepcion']);
  assert.equal(ejecuciones[0].estado, 'con_errores');
});

test('todas las filas con su resultado: terminada y sin error', async () => {
  cargaDeTres();
  await ejecucionModel.guardarResultado(5, {
    filas: [ok('11111111-1'), ok('22222222-2'), ok('33333333-3')], minPorFila: 1, estado: 'terminada',
    duracionMs: 60000, error: null, errorGeneral: null,
  });
  assert.equal(ejecuciones[0].estado, 'terminada');
  assert.equal(ejecuciones[0].error, null);
});

test('si n8n ya informo errores, se conserva su estado y su mensaje', async () => {
  cargaDeTres();
  await ejecucionModel.guardarResultado(5, {
    filas: [{ ok: false, rut: '11111111-1', error: 'Selector no encontrado' }], minPorFila: 1, estado: 'con_errores',
    duracionMs: 60000, error: 'Selector no encontrado', errorGeneral: null,
  });
  assert.equal(ejecuciones[0].estado, 'con_errores');
  assert.equal(ejecuciones[0].error, 'Selector no encontrado');
});
