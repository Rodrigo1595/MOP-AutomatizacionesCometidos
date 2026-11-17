// Pruebas de la validacion de carga (node:test, sin dependencias).
// Correr: node --test backend/test/
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validarCarga, COLUMNAS } = require('../src/services/validar-cometidos');

const ENCABEZADOS = COLUMNAS.map((c) => c.titulo);
const VALIDA = {
  rut: '11111111-1', fechaInicio: '06-11-2030', fechaTermino: '07-11-2030', dias: '2',
  origen: 'Valparaíso', destino: 'PETORCA/SAN FELIPE-LOS ANDES', region: 'Valparaíso', motivo: 'Traslado de personal',
  considerando: 'SIGLA AB 1234_DIA 6 J.PEREZ, 7 M.SOTO/A.ROJAS_POR RAZONES DE SERVICIO',
  fecha1: '06-11-2030', porc1: '100', fecha2: '07-11-2030', porc2: '40%', movilizacion: 'Fiscal',
  // Texto completo real (catalogos.json): el numero de decreto solo no es clave
  // unica (se repite entre resoluciones distintas), por eso se valida por
  // descripcion completa, no por "2947" a secas.
  atribucion: 'LA RESOLUCION D.V. N° 2947 DEL 16-09-2025 Y LA RESOLUCION D.R.V. N° 1897 DEL 23-09-2025',
  td5: '5018026',
};
const fila = (cambios = {}) => COLUMNAS.map((c) => ({ ...VALIDA, ...cambios })[c.clave]);
const cargar = (...filas) => validarCarga({ encabezados: ENCABEZADOS, filas });
// Cometido de 1 dia: solo Porc. Cometido 1, Fecha Inicio = Fecha Termino.
const UN_DIA = { fechaInicio: '10-11-2030', fechaTermino: '10-11-2030', considerando: 'S_DIA 10 J.PEREZ_R', dias: '1', fecha1: '', porc1: '70', fecha2: '', porc2: '' };

test('fila valida: un porcentaje por dia, sin monto', () => {
  const r = cargar(fila());
  assert.equal(r.ok, true, r.errores.join('\n'));
  assert.deepEqual(r.filas[0].diasActividad, ['06-11-2030', '07-11-2030']);
  assert.deepEqual(r.filas[0].porDia, [{ fecha: '06-11-2030', porcentaje: 100 }, { fecha: '07-11-2030', porcentaje: 40 }]);
  assert.equal('monto' in r.filas[0], false);
  assert.equal(r.filas[0].origen.rrhhPrincipal, 'DE VALPARAISO');
  assert.equal(r.filas[0].movilizacion.rrhh, 'FISCAL');
});

test('rango que cruza de mes y catalogos sin tildes ni mayusculas', () => {
  const r = cargar(fila({
    fechaInicio: '30-11-2030', fechaTermino: '02-12-2030', considerando: 'SIGLA X_DIA 30 J.PEREZ, 1 M.SOTO_RAZON',
    fecha1: '30-11-2030', fecha2: '01-12-2030',
    origen: 'valparaiso', region: 'BIOBIO', movilizacion: 'fiscal',
  }));
  assert.equal(r.ok, true, r.errores.join('\n'));
  assert.deepEqual(r.filas[0].diasActividad, ['30-11-2030', '01-12-2030']);
});

test('fechas elegidas en desorden: se ordenan con su porcentaje', () => {
  const r = cargar(fila({ fecha1: '07-11-2030', porc1: '40', fecha2: '06-11-2030', porc2: '100' }));
  assert.equal(r.ok, true, r.errores.join('\n'));
  assert.deepEqual(r.filas[0].porDia, [{ fecha: '06-11-2030', porcentaje: 100 }, { fecha: '07-11-2030', porcentaje: 40 }]);
});

test('1 dia: solo porcentaje, la fecha es Fecha Inicio; acepta el encabezado sin numero', () => {
  const encabezados = ENCABEZADOS.map((t) => (t === 'Porc. Cometido 1' ? 'Porc. Cometido' : t));
  const r = validarCarga({ encabezados, filas: [fila(UN_DIA)] });
  assert.equal(r.ok, true, r.errores.join('\n'));
  assert.deepEqual(r.filas[0].porDia, [{ fecha: '10-11-2030', porcentaje: 70 }]);
});

test('el Considerando ya no se cruza con los dias (mandan las columnas)', () => {
  const r = cargar(fila({ considerando: 'S_DIA 20 J.PEREZ_R' }));
  assert.equal(r.ok, true, r.errores.join('\n'));
});

const rechazos = {
  'formula =': { motivo: '=1+1' },
  'formula @': { motivo: '@SUM(A1)' },
  'formula +': { destino: '+56 9 1234' },
  'formula -': { motivo: '-2+3' },
  'inyeccion SQL': { motivo: "x'; DROP TABLE cometidos;--" },
  'salto de linea': { motivo: 'linea1\nlinea2' },
  'separador de linea unicode': { motivo: `a${String.fromCharCode(0x2028)}b` },
  'HTML': { motivo: '<script>alert(1)</script>' },
  'RUT con DV malo': { rut: '11111111-K' },
  'fecha inexistente': { fechaInicio: '31-02-2030' },
  'fechas invertidas': { fechaTermino: '01-11-2030' },
  'Considerando sin 3 partes': { considerando: 'SIGLA_DIA 6 J.PEREZ' },
  'Considerando sin DIA': { considerando: 'S_6 J.PEREZ_R' },
  'mas dias que los del rango': { dias: '3', fecha3: '08-11-2030', porc3: '100' },
  'falta un par': { dias: '3' },
  'par de mas lleno': { fecha3: '08-11-2030', porc3: '100' },
  'fecha fuera del rango': { fecha2: '09-11-2030' },
  'fecha repetida': { fecha2: '06-11-2030' },
  'falta el porcentaje de un dia': { porc2: '' },
  'porcentaje fuera de la lista': { porc1: '45' },
  '1 dia con Fecha Inicio distinta de Fecha Termino': { ...UN_DIA, fechaTermino: '11-11-2030' },
  '1 dia con Fecha Cometido 1 llena': { ...UN_DIA, fecha1: '10-11-2030' },
  // "Avión" solo ya no sirve de ejemplo invalido: el catalogo real (2026-11-02)
  // SI tiene una opcion "AVION" entre las 78 reales.
  'movilizacion fuera de la lista': { movilizacion: 'Teletransporte' },
  'atribucion fuera de la lista': { atribucion: 'Resolución inventada que no existe' },
  'TD5 fuera de la lista': { td5: '1234567' },
  'celda que no es texto ni numero': { motivo: { a: 1 } },
};
for (const [nombre, cambios] of Object.entries(rechazos)) {
  test(`rechaza: ${nombre}`, () => {
    const r = cargar(fila(cambios));
    assert.equal(r.ok, false);
    assert.equal(r.filas.length, 0);
  });
}

test('rechaza RUT repetido con fechas que se traslapan, acepta si no se traslapan', () => {
  assert.equal(cargar(fila(), fila()).ok, false);
  const otra = fila(UN_DIA);
  assert.equal(cargar(fila(), otra).ok, true);
});

test('rechaza encabezados distintos, columnas extra, mas de 200 filas y cargas mal formadas', () => {
  assert.equal(validarCarga({ encabezados: ['RUT', 'Nombre'], filas: [fila()] }).ok, false);
  assert.equal(cargar([...fila(), 'extra']).ok, false);
  assert.equal(cargar(...Array(201).fill(fila())).ok, false);
  assert.equal(cargar().ok, false);
  assert.equal(validarCarga('hola').ok, false);
  assert.equal(validarCarga(JSON.parse('{"__proto__":{"x":1},"encabezados":[],"filas":[]}')).ok, false);
  assert.equal({}.x, undefined);
});
