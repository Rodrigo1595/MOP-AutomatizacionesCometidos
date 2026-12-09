// Pruebas de reglas de la migracion A (node:test, sin BD): Prisma se reemplaza
// por un cliente falso en memoria antes de cargar los modelos.
//  - Cambiar el RUT de un usuario al de una persona existente no la renombra.
//  - Una ejecucion con filas sin resultado no queda `terminada`.
//  - La planilla trae solo el RUT: el nombre de una persona nueva lo pone RRHH.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// --- BD falsa ----------------------------------------------------------------
let personas; let usuarios; let cometidos; let ejecuciones; let logs; let reportes;
beforeEach(() => {
  reportes = [];
  personas = [
    { id: 1, rut: '11111111-1', nombre: 'ANA PEREZ' },
    { id: 2, rut: '22222222-2', nombre: 'BENITO SOTO (nombre oficial de RRHH)' },
  ];
  usuarios = [{ id: 10, persona_id: 1, email: 'ana@ejemplo.cl' }];
  cometidos = [];
  ejecuciones = [{ id: 5, creada: new Date('2026-11-18T12:00:00Z') }];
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
    updateMany: async ({ where, data }) => {
      const lista = personas.filter((p) => p.id === where.id && (!('nombre' in where) || p.nombre === where.nombre));
      lista.forEach((p) => Object.assign(p, data));
      return { count: lista.length };
    },
    create: async ({ data }) => { const p = { id: personas.length + 1, nombre: null, ...data }; personas.push(p); return p; },
  },
  cometido: {
    create: async ({ data }) => { const { estados_proceso, ...d } = data; cometidos.push({ id: cometidos.length + 1, ...d }); },
    count: async ({ where }) => cometidos.filter((c) => c.ejecucion_id === where.ejecucion_id).length,
    findMany: async ({ where }) => cometidos.filter((c) => c.ejecucion_id === where.ejecucion_id)
      // Copia, como Prisma: no cambia si luego se actualiza la persona.
      .map((c) => ({ id: c.id, persona: { ...personas.find((p) => p.id === c.persona_id) } })),
    update: async ({ where, data }) => { const { estados_proceso, ...d } = data; Object.assign(cometidos.find((c) => c.id === where.id), d); },
  },
  ejecucion: {
    findUnique: async ({ where }) => ejecuciones.find((e) => e.id === where.id) || null,
    update: async ({ where, data }) => Object.assign(ejecuciones.find((e) => e.id === where.id), data),
  },
  logOperacion: {
    create: async ({ data }) => logs.push(data),
    count: async ({ where }) => logs.filter((l) => l.reporte_id === where.reporte_id && l.resultado === where.resultado).length,
  },
  reporteDiario: {
    upsert: async ({ where, create }) => {
      const { fecha, ambiente } = where.fecha_ambiente;
      let r = reportes.find((x) => x.fecha.getTime() === fecha.getTime() && x.ambiente === ambiente);
      if (!r) reportes.push((r = { id: reportes.length + 1, ...create }));
      return { id: r.id, estado: r.estado };
    },
    update: async ({ where, data }) => Object.assign(reportes.find((r) => r.id === where.id), data),
  },
};
const archivo = require.resolve(path.join('..', 'src', 'db', 'prisma'));
require.cache[archivo] = {
  id: archivo, filename: archivo, loaded: true, exports: { $transaction: async (fn) => fn(tx) },
};

const usuarioModel = require('../src/models/usuario.model');
const cometidoModel = require('../src/models/cometido.model');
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
  // Cada fila sin resultado deja su operacion de error (de ella cuelgan las alertas).
  const sinResultado = logs.filter((l) => l.sistema === 'AUTOMATIZACION');
  assert.deepEqual(sinResultado.map((l) => [l.cometido_id, l.resultado]), [[2, 'ERROR'], [3, 'ERROR']]);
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

// --- Nombre desde RRHH -------------------------------------------------------

const FILA = { rut: '44444444-4', fila: 2, destino: 'X', fechaInicio: '06-11-2030', fechaTermino: '06-11-2030', dias: 1,
  considerando: 'S_DIA 6 A_R', porDia: [{ fecha: '06-11-2030', porcentaje: 100 }], td5: { numero: 1 } };

test('la carga crea la persona nueva solo con el RUT (sin nombre)', async () => {
  // El upsert falso crea con `create` tal cual: sin `nombre`.
  await cometidoModel.crearDeCarga(tx, 5, [FILA]);
  const p = personas.find((x) => x.rut === '44444444-4');
  assert.ok(p);
  assert.equal(p.nombre, undefined);
  assert.equal(cometidos[0].persona_id, p.id);
});

test('la carga guarda un porcentaje por dia y no inventa monto', async () => {
  await cometidoModel.crearDeCarga(tx, 5, [FILA]);
  assert.equal(cometidos[0].monto_clp, undefined);
  assert.deepEqual(cometidos[0].por_dia.create, [{ fecha: new Date(Date.UTC(2030, 10, 6)), porcentaje: 100 }]);
});

test('el resultado guarda el monto que calculo RRHH; un monto raro se ignora', async () => {
  personas.push({ id: 3, rut: '44444444-4', nombre: 'X' }, { id: 4, rut: '55555555-5', nombre: 'Y' });
  cometidos = [{ id: 1, ejecucion_id: 5, persona_id: 3, estado: 'en_proceso' }, { id: 2, ejecucion_id: 5, persona_id: 4, estado: 'en_proceso' }];
  await ejecucionModel.guardarResultado(5, {
    filas: [{ ...ok('44444444-4'), monto: 106777 }, { ...ok('55555555-5'), monto: '9e99' }],
    minPorFila: 1, estado: 'terminada', duracionMs: 1, error: null, errorGeneral: null,
  });
  assert.equal(cometidos[0].monto_clp, 106777);
  assert.equal(cometidos[1].monto_clp, undefined);
});

test('el resultado le pone el nombre de RRHH y lo registra en log_operaciones', async () => {
  personas.push({ id: 3, rut: '44444444-4', nombre: null });
  cometidos = [{ id: 1, ejecucion_id: 5, persona_id: 3, estado: 'en_proceso' }];
  await ejecucionModel.guardarResultado(5, {
    filas: [{ ...ok('44444444-4'), nombre: 'DIANA ROJAS' }], minPorFila: 1, estado: 'terminada', duracionMs: 1, error: null, errorGeneral: null,
  });
  assert.equal(personas[2].nombre, 'DIANA ROJAS');
  assert.match(logs[0].detalle, /tomado de RRHH/);
});

test('una fila que falla despues de RRHH igual guarda el nombre si el RPA lo informa', async () => {
  personas.push({ id: 3, rut: '44444444-4', nombre: null });
  cometidos = [{ id: 1, ejecucion_id: 5, persona_id: 3, estado: 'en_proceso' }];
  await ejecucionModel.guardarResultado(5, {
    filas: [{ ok: false, rut: '44444444-4', nombre: 'DIANA ROJAS', error: 'SSD no respondió' }], minPorFila: 1,
    estado: 'con_errores', duracionMs: 1, error: 'SSD no respondió', errorGeneral: null,
  });
  assert.equal(cometidos[0].estado, 'excepcion');
  assert.equal(personas[2].nombre, 'DIANA ROJAS');
});

test('usuario que pasa a una persona sin nombre (creada por una carga) le da el suyo', async () => {
  personas.push({ id: 3, rut: '44444444-4', nombre: null });
  await usuarioModel.actualizar(10, { rut: '44444444-4', nombre: 'ANA PEREZ' });
  assert.equal(usuarios[0].persona_id, 3);
  assert.equal(personas[2].nombre, 'ANA PEREZ');
});

// --- Operaciones por sistema y reporte diario --------------------------------

const { procesarResultado } = require('../src/services/ejecuciones.service');

test('el resultado guarda las operaciones por sistema enlazadas al reporte del dia, con sus totales', async () => {
  cargaDeTres();
  const r = procesarResultado({
    ok: false, duracionMs: 180000,
    resultado: { filas: [
      { ...ok('11111111-1'), numeroExpediente: '71', pasos: [] },
      { ok: false, rut: '22222222-2', error: 'Timeout', pasos: ['RRHH: login', 'SSD: login'] },
      { ok: false, rut: '33333333-3', error: 'Timeout', pasos: ['RRHH: login'] },
    ] },
  }, new Date('2026-11-18T15:00:00Z'));
  await ejecucionModel.guardarResultado(5, r);

  assert.equal(reportes.length, 1);
  assert.equal(reportes[0].fecha.toISOString(), '2026-11-18T00:00:00.000Z');
  assert.equal(reportes[0].estado, 'PENDIENTE');
  assert.deepEqual(
    logs.map((l) => `${l.cometido_id}:${l.sistema}:${l.resultado}`),
    ['1:RRHH:EXITOSO', '1:SSD:EXITOSO', '1:RRHH:EXITOSO', '1:FIRMADOR:EXITOSO', '2:RRHH:EXITOSO', '2:SSD:ERROR', '3:RRHH:ERROR'],
  );
  assert.ok(logs.every((l) => l.reporte_id === 1));
  assert.equal(reportes[0].total_exitosas, 5);
  assert.equal(reportes[0].total_errores, 2);
});

test('una segunda carga el mismo dia suma al mismo reporte', async () => {
  cargaDeTres();
  const r = procesarResultado({ ok: true, duracionMs: 1, resultado: { filas: [ok('11111111-1'), ok('22222222-2'), ok('33333333-3')] } },
    new Date('2026-11-18T15:00:00Z'));
  await ejecucionModel.guardarResultado(5, r);
  await ejecucionModel.guardarResultado(5, r);
  assert.equal(reportes.length, 1);
  assert.equal(reportes[0].total_exitosas, 24);
});

test('si el reporte del dia ya se envio, las operaciones quedan sin reporte (no informadas)', async () => {
  reportes.push({ id: 1, fecha: new Date('2026-11-18T00:00:00Z'), ambiente: 'produccion', estado: 'ENVIADO', total_exitosas: 9, total_errores: 0 });
  cargaDeTres();
  const r = procesarResultado({ ok: true, duracionMs: 1, resultado: { filas: [ok('11111111-1'), ok('22222222-2'), ok('33333333-3')] } },
    new Date('2026-11-18T15:00:00Z'));
  await ejecucionModel.guardarResultado(5, r);
  assert.equal(logs.length, 12);
  assert.ok(logs.every((l) => l.reporte_id === null));
  assert.equal(reportes[0].total_exitosas, 9);
});

// --- Duracion medida por el backend ------------------------------------------

test('la duracion es de la subida al resultado (no la de n8n) y se reparte entre los cometidos de la carga', async () => {
  cargaDeTres();
  // n8n manda 1 ms (lo que pasaba en produccion): se ignora.
  const r = procesarResultado({ ok: true, duracionMs: 1, resultado: { filas: [ok('11111111-1'), ok('22222222-2'), ok('33333333-3')] } });
  await ejecucionModel.guardarResultado(5, r, new Date('2026-11-18T12:06:00Z'));
  assert.equal(ejecuciones[0].duracion_ms, 360000);
  assert.deepEqual(cometidos.map((c) => c.min_total), [2, 2, 2]);
});

test('aunque el resultado traiga menos filas, el tiempo se divide por los cometidos de la carga', async () => {
  cargaDeTres();
  await ejecucionModel.guardarResultado(5, procesarResultado({ ok: true, resultado: { filas: [ok('11111111-1')] } }),
    new Date('2026-11-18T12:03:00Z'));
  assert.deepEqual(cometidos.map((c) => c.min_total), [1, 1, 1]);
});

test('guarda los minutos por sistema que mide el RPA; lo que no llego o es raro queda NULL', async () => {
  cargaDeTres();
  const r = procesarResultado({ ok: false, resultado: { filas: [
    { ...ok('11111111-1'), numeroExpediente: '7', tiempos: { rrhh: 90000, ssd: 30000, firmador: 60000 } },
    { ok: false, rut: '22222222-2', error: 'Timeout', pasos: ['RRHH: login', 'SSD: login'], tiempos: { rrhh: 45000, ssd: 12000, firmador: 0 } },
    { ...ok('33333333-3'), tiempos: { rrhh: 'x', ssd: -5, firmador: 1e12 } },
  ] } });
  await ejecucionModel.guardarResultado(5, r, new Date('2026-11-18T12:06:00Z'));
  assert.deepEqual(cometidos.map((c) => [c.min_rrhh, c.min_ssd, c.min_firma]), [
    [1.5, 0.5, 1],
    [0.75, 0.2, null],
    [null, null, null],
  ]);
});

test('un resultado sin `tiempos` (anterior al 2026-11-18) deja los minutos por sistema en NULL', async () => {
  cargaDeTres();
  await ejecucionModel.guardarResultado(5, procesarResultado({ ok: true, resultado: { filas: [ok('11111111-1')] } }));
  assert.equal(cometidos[0].min_rrhh, null);
});

// --- Ambiente QA -------------------------------------------------------------

test('en QA el nombre del RRHH simulado no pisa el nombre real de una persona', async () => {
  ejecuciones[0].ambiente = 'qa';
  personas.push({ id: 3, rut: '44444444-4', nombre: 'DIANA ROJAS' });
  cometidos = [{ id: 1, ejecucion_id: 5, persona_id: 3, estado: 'en_proceso' }];
  await ejecucionModel.guardarResultado(5, {
    filas: [{ ...ok('44444444-4'), nombre: 'FUNCIONARIO QA FICTICIO' }], minPorFila: 1, estado: 'terminada', duracionMs: 1, error: null, errorGeneral: null,
  });
  assert.equal(personas[2].nombre, 'DIANA ROJAS');
});

test('en QA una persona sin nombre si toma el del RRHH simulado', async () => {
  ejecuciones[0].ambiente = 'qa';
  personas.push({ id: 3, rut: '44444444-4', nombre: null });
  cometidos = [{ id: 1, ejecucion_id: 5, persona_id: 3, estado: 'en_proceso' }];
  await ejecucionModel.guardarResultado(5, {
    filas: [{ ...ok('44444444-4'), nombre: 'FUNCIONARIO QA' }], minPorFila: 1, estado: 'terminada', duracionMs: 1, error: null, errorGeneral: null,
  });
  assert.equal(personas[2].nombre, 'FUNCIONARIO QA');
});

test('una carga QA usa el reporte del dia de QA, no el de produccion', async () => {
  ejecuciones[0].ambiente = 'qa';
  reportes.push({ id: 1, fecha: new Date('2026-11-18T00:00:00Z'), ambiente: 'produccion', estado: 'ENVIADO', total_exitosas: 9, total_errores: 0 });
  cargaDeTres();
  const r = procesarResultado({ ok: true, duracionMs: 1, resultado: { filas: [ok('11111111-1'), ok('22222222-2'), ok('33333333-3')] } },
    new Date('2026-11-18T15:00:00Z'));
  await ejecucionModel.guardarResultado(5, r);
  assert.equal(reportes.length, 2);
  assert.equal(reportes[1].ambiente, 'qa');
  assert.ok(logs.every((l) => l.reporte_id === 2));
  assert.equal(reportes[0].total_exitosas, 9);
});

test('una carga que no llega a n8n: error, cometidos en excepcion y su operacion AUTOMATIZACION en el reporte del dia', async () => {
  ejecuciones[0].ambiente = 'qa';
  cargaDeTres();
  await ejecucionModel.marcarError(5, 'n8n respondió 500', new Date('2026-11-18T15:00:00Z'));
  assert.equal(ejecuciones[0].estado, 'error');
  assert.deepEqual(cometidos.map((c) => c.estado), ['excepcion', 'excepcion', 'excepcion']);
  assert.deepEqual(logs.map((l) => [l.cometido_id, l.sistema, l.resultado, l.detalle]), [
    [1, 'AUTOMATIZACION', 'ERROR', 'n8n respondió 500'],
    [2, 'AUTOMATIZACION', 'ERROR', 'n8n respondió 500'],
    [3, 'AUTOMATIZACION', 'ERROR', 'n8n respondió 500'],
  ]);
  assert.equal(reportes.length, 1);
  assert.equal(reportes[0].ambiente, 'qa');
  assert.ok(logs.every((l) => l.reporte_id === 1));
  assert.equal(reportes[0].total_errores, 3);
});
