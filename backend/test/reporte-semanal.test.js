// Pruebas del correo semanal del reporte (node:test, sin BD ni Resend): los
// modelos y el correo se reemplazan por stubs antes de cargar el servicio.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

let dias; let destinatarios; let enviados; let marcas; let falla;
beforeEach(() => {
  dias = [
    { id: 10, fecha: '2026-11-09', estado: 'PENDIENTE', total_exitosas: 4, total_errores: 1 },
    { id: 11, fecha: '2026-11-12', estado: 'PENDIENTE', total_exitosas: 4, total_errores: 0 },
  ];
  destinatarios = 'jefa@ejemplo.cl, analista@ejemplo.cl';
  enviados = []; marcas = []; falla = null;
});

function stub(rel, exportsObj) {
  const archivo = require.resolve(path.join('..', 'src', rel));
  require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportsObj };
}
const pedidas = [];
stub('models/reporte-diario.model', {
  deSemana: async (desde, hasta) => { pedidas.push([desde, hasta]); return dias; },
  marcar: async (ids, data) => marcas.push({ ids, data }),
});
stub('models/parametro.model', { valorPorClave: async () => destinatarios });
stub('services/correo.service', {
  enviar: async (m) => { if (falla) throw new Error(falla); enviados.push(m); return 'msg-123'; },
});
const historial = { estados_proceso: [], operaciones: [] };
stub('models/cometido.model', {
  ultimosDias: async () => [],
  conHistorialEntre: async () => [
    { id: 1, creado_en: new Date('2026-11-09T15:00:00Z'), estado: 'en_firma', numero_cometido_rrhh: '9001', nombre: 'ANA', rut: '1-9', monto_clp: 50000, min_total: 4, excepcion: null, ...historial },
    { id: 2, creado_en: new Date('2026-11-12T15:00:00Z'), estado: 'excepcion', numero_cometido_rrhh: null, nombre: null, rut: '2-7', monto_clp: null, min_total: 2, excepcion: 'Selector <b> no encontrado', ...historial },
  ],
});

const semanal = require('../src/services/reporte-semanal.service');

// 2026-11-16 es lunes. Chile en noviembre: UTC-3.
const chile = (dia, hora) => new Date(`${dia}T${String(hora + 3).padStart(2, '0')}:00:00Z`);

test('la semana a enviar: desde el lunes 08:00 es la anterior; antes, la previa', () => {
  assert.deepEqual(semanal.semanaAEnviar(chile('2026-11-16', 7)), { desde: '2026-11-02', hasta: '2026-11-08', esDiaDeEnvio: false });
  assert.deepEqual(semanal.semanaAEnviar(chile('2026-11-16', 8)), { desde: '2026-11-09', hasta: '2026-11-15', esDiaDeEnvio: true });
  assert.deepEqual(semanal.semanaAEnviar(chile('2026-11-18', 10)), { desde: '2026-11-09', hasta: '2026-11-15', esDiaDeEnvio: false });
  // Domingo en la noche: todavia la semana anterior a la actual.
  assert.equal(semanal.semanaAEnviar(chile('2026-11-15', 20)).desde, '2026-11-02');
});

test('envia la semana anterior a todos los destinatarios y marca los dias ENVIADO', async () => {
  const r = await semanal.enviarSiCorresponde(chile('2026-11-16', 9));
  assert.equal(r.estado, 'enviado');
  assert.deepEqual(pedidas.at(-1), ['2026-11-09', '2026-11-15']);
  assert.equal(enviados.length, 1);
  assert.deepEqual(enviados[0].para, ['jefa@ejemplo.cl', 'analista@ejemplo.cl']);
  assert.match(enviados[0].asunto, /09-11 al 15-11-2026/);
  assert.match(enviados[0].texto, /Cometidos procesados: 2/);
  assert.match(enviados[0].texto, /5 con error|8 exitosas, 1 con error/);
  assert.match(enviados[0].texto, /Requieren revisión:\n {2}N° sin número - Nombre pendiente \(2-7\): Selector <b> no encontrado/);
  assert.match(enviados[0].texto, /detalle\.html\?periodo=semanal&fecha=2026-11-09/);
  // En el HTML el texto del RPA va escapado.
  assert.match(enviados[0].html, /Selector &lt;b&gt; no encontrado/);
  assert.deepEqual(marcas[0].ids, [10, 11]);
  assert.equal(marcas[0].data.estado, 'ENVIADO');
  assert.equal(marcas[0].data.id_mensaje_proveedor, 'msg-123');
});

test('ya enviada, sin reportes o sin destinatarios: no envia', async () => {
  dias = dias.map((d) => ({ ...d, estado: 'ENVIADO' }));
  assert.equal((await semanal.enviarSiCorresponde(chile('2026-11-16', 9))).estado, 'nada');
  dias = [];
  assert.equal((await semanal.enviarSiCorresponde(chile('2026-11-16', 9))).estado, 'nada');
  dias = [{ id: 10, fecha: '2026-11-09', estado: 'PENDIENTE', total_exitosas: 1, total_errores: 0 }];
  destinatarios = null;
  assert.equal((await semanal.enviarSiCorresponde(chile('2026-11-16', 9))).estado, 'sin_destinatarios');
  assert.equal(enviados.length, 0);
  assert.equal(marcas.length, 0);
});

test('si Resend falla queda FALLIDO; se reintenta solo el mismo lunes', async () => {
  falla = 'Resend respondio 500';
  const r = await semanal.enviarSiCorresponde(chile('2026-11-16', 9));
  assert.equal(r.estado, 'fallido');
  assert.equal(marcas[0].data.estado, 'FALLIDO');
  assert.match(marcas[0].data.error_envio, /500/);

  dias = dias.map((d) => ({ ...d, estado: 'FALLIDO' }));
  falla = null;
  assert.equal((await semanal.enviarSiCorresponde(chile('2026-11-17', 9))).estado, 'nada');
  assert.equal((await semanal.enviarSiCorresponde(chile('2026-11-16', 10))).estado, 'enviado');
});
