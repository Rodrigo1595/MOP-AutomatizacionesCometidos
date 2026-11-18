// Pruebas del maestro de parametros (node:test, sin BD): el modelo se reemplaza
// por un arbol en memoria antes de cargar el controlador.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Readable } = require('node:stream');

let filas;
beforeEach(() => {
  filas = [
    { id: 1, padre_id: null, nombre: 'Reporte semanal', valor: 'x', clave: 'reporte_semanal' },
    { id: 2, padre_id: 1, nombre: 'Destinatarios', valor: null, clave: 'reporte_semanal.destinatarios' },
    { id: 3, padre_id: null, nombre: 'Viáticos', valor: null, clave: null },
    { id: 4, padre_id: 3, nombre: 'Tope diario', valor: '50000', clave: null },
  ];
});
const conHijos = (p) => p && { ...p, hijos: filas.filter((h) => h.padre_id === p.id).length };

function stub(rel, exportsObj) {
  const archivo = require.resolve(path.join('..', 'src', rel));
  require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportsObj };
}
stub('models/parametro.model', {
  obtener: async (id) => conHijos(filas.find((p) => p.id === id)),
  deNivel: async (padre) => filas.filter((p) => p.padre_id === padre).map(conHijos),
  ruta: async (id) => {
    const camino = [];
    for (let p = filas.find((x) => x.id === id); p; p = filas.find((x) => x.id === p.padre_id)) camino.unshift({ id: p.id, nombre: p.nombre });
    return camino;
  },
  hermanoConNombre: async (padre, nombre, excluir = null) =>
    filas.find((p) => p.padre_id === padre && p.nombre.toLowerCase() === nombre.toLowerCase() && p.id !== excluir) || null,
  crear: async (data, usuario) => { const p = { id: filas.length + 1, clave: null, ...data, actualizado_por: usuario }; filas.push(p); return conHijos(p); },
  actualizar: async (id, campos) => conHijos(Object.assign(filas.find((p) => p.id === id), campos)),
  eliminar: async (id) => { filas = filas.filter((p) => p.id !== id); },
});

const ctrl = require('../src/controllers/parametros.controller');
const { validar, validarDestinatarios } = require('../src/services/parametros.service');

const sesion = { id: 7, rol: 'Administrador' };
function respuesta() {
  return { status: 0, body: null, writeHead(s) { this.status = s; }, end(t) { this.body = JSON.parse(t); } };
}
const cuerpo = (obj) => Readable.from([Buffer.from(JSON.stringify(obj))]);
const url = (q = '') => new URL(`http://x/api/parametros${q}`);

test('lista la raiz y un subnivel con su ruta', async () => {
  let res = respuesta();
  await ctrl.listar({}, res, { url: url() });
  assert.equal(res.status, 200);
  assert.equal(res.body.nivel, null);
  assert.deepEqual(res.body.parametros.map((p) => [p.nombre, p.hijos]), [['Reporte semanal', 1], ['Viáticos', 1]]);

  res = respuesta();
  await ctrl.listar({}, res, { url: url('?padre=2') });
  assert.deepEqual(res.body.ruta.map((r) => r.nombre), ['Reporte semanal', 'Destinatarios']);
  assert.equal(res.body.nivel.id, 2);

  res = respuesta();
  await ctrl.listar({}, res, { url: url('?padre=99') });
  assert.equal(res.status, 404);
  res = respuesta();
  await ctrl.listar({}, res, { url: url('?padre=abc') });
  assert.equal(res.status, 400);
});

test('crea en la raiz y en un subnivel; el nombre no se repite entre hermanos', async () => {
  let res = respuesta();
  await ctrl.crear(cuerpo({ padre_id: null, nombre: '  Correo  ', valor: '' }), res, { sesion });
  assert.equal(res.status, 201);
  assert.equal(res.body.nombre, 'Correo');
  assert.equal(res.body.valor, null);
  assert.equal(res.body.actualizado_por, 7);

  res = respuesta();
  await ctrl.crear(cuerpo({ padre_id: 3, nombre: 'tope DIARIO', valor: '1' }), res, { sesion });
  assert.equal(res.status, 409);

  // El mismo nombre en otro nivel si se puede.
  res = respuesta();
  await ctrl.crear(cuerpo({ padre_id: 1, nombre: 'Tope diario', valor: '1' }), res, { sesion });
  assert.equal(res.status, 201);

  res = respuesta();
  await ctrl.crear(cuerpo({ padre_id: 99, nombre: 'X' }), res, { sesion });
  assert.equal(res.status, 404);
});

test('valida nombre y valor', () => {
  assert.match(validar({ nombre: '' }).error, /obligatorio/);
  assert.match(validar({ nombre: 'x'.repeat(101) }).error, /100/);
  assert.match(validar({ nombre: 'a', valor: 'x'.repeat(1001) }).error, /1000/);
  assert.match(validar({ nombre: 'a\nb' }).error, /saltos de línea/);
  assert.match(validar({ nombre: 'a', valor: { x: 1 } }).error, /inválido/);
  assert.deepEqual(validar({ nombre: 'Tope', valor: 50000 }).campos, { nombre: 'Tope', valor: '50000' });
});

test('maximo 10 niveles', async () => {
  // "Tope diario" (id 4) esta en el nivel 2: se puede bajar hasta el nivel 10.
  for (let nivel = 3; nivel <= 11; nivel++) {
    const res = respuesta();
    await ctrl.crear(cuerpo({ padre_id: nivel === 3 ? 4 : filas.length, nombre: `N${nivel}` }), res, { sesion });
    assert.equal(res.status, nivel <= 10 ? 201 : 400, `nivel ${nivel}`);
  }
});

test('un parametro del sistema (con clave) no se renombra ni se elimina, pero si se edita su valor', async () => {
  let res = respuesta();
  await ctrl.actualizar(cuerpo({ nombre: 'Otro' }), res, { sesion, params: ['2'] });
  assert.equal(res.status, 400);

  res = respuesta();
  await ctrl.actualizar(cuerpo({ nombre: 'Destinatarios', valor: 'A@x.cl; b@y.cl, a@x.cl' }), res, { sesion, params: ['2'] });
  assert.equal(res.status, 200);
  assert.equal(res.body.valor, 'a@x.cl, b@y.cl');

  res = respuesta();
  await ctrl.actualizar(cuerpo({ valor: 'no-es-correo' }), res, { sesion, params: ['2'] });
  assert.equal(res.status, 400);

  res = respuesta();
  await ctrl.eliminar({}, res, { params: ['2'] });
  assert.equal(res.status, 400);
});

test('editar: renombrar a un nombre de un hermano da 409; cambiar solo el valor no', async () => {
  filas.push({ id: 5, padre_id: 3, nombre: 'Tope mensual', valor: null, clave: null });
  let res = respuesta();
  await ctrl.actualizar(cuerpo({ nombre: 'Tope Diario' }), res, { sesion, params: ['5'] });
  assert.equal(res.status, 409);
  res = respuesta();
  await ctrl.actualizar(cuerpo({ nombre: 'Tope diario', valor: '60000' }), res, { sesion, params: ['4'] });
  assert.equal(res.status, 200);
  assert.equal(res.body.valor, '60000');
});

test('eliminar: bloqueado si tiene subniveles; sin subniveles se elimina', async () => {
  let res = respuesta();
  await ctrl.eliminar({}, res, { params: ['3'] });
  assert.equal(res.status, 409);
  assert.match(res.body.error, /1 subnivel/);

  res = respuesta();
  await ctrl.eliminar({}, res, { params: ['4'] });
  assert.equal(res.status, 200);
  res = respuesta();
  await ctrl.eliminar({}, res, { params: ['3'] });
  assert.equal(res.status, 200);
  assert.deepEqual(filas.map((p) => p.id), [1, 2]);

  res = respuesta();
  await ctrl.eliminar({}, res, { params: ['3'] });
  assert.equal(res.status, 404);
});

test('destinatarios: vacio = null; maximo 20', () => {
  assert.deepEqual(validarDestinatarios(null), { valor: null });
  assert.deepEqual(validarDestinatarios(' , '), { valor: null });
  const muchos = Array.from({ length: 21 }, (_, i) => `p${i}@x.cl`).join(',');
  assert.match(validarDestinatarios(muchos).error, /20/);
});
