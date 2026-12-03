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
  deSemana: async (desde, hasta, ambiente) => { pedidas.push([desde, hasta, ambiente]); return dias; },
  marcar: async (ids, data) => marcas.push({ ids, data }),
});
let hijos = [];
stub('models/parametro.model', { valorPorClave: async () => destinatarios, hijosConValor: async () => hijos });
stub('services/correo.service', {
  enviar: async (m) => { if (falla) throw new Error(falla); enviados.push(m); return 'msg-123'; },
});
const historial = { estados_proceso: [], operaciones: [] };
stub('models/cometido.model', {
  ultimosDias: async () => [],
  conHistorialEntre: async () => [
    { id: 1, creado_en: new Date('2026-11-09T15:00:00Z'), estado: 'en_firma', numero_cometido_rrhh: '9001', nombre: 'ANA', rut: '1-9', monto_clp: 50000, min_total: 4, excepcion: null, ...historial },
    { id: 2, creado_en: new Date('2026-11-12T15:00:00Z'), estado: 'excepcion', numero_cometido_rrhh: null, nombre: null, rut: '2-7', monto_clp: null, min_total: 2, excepcion: 'Selector <b> no encontrado', ...historial },
    // Sabado: no entra en el correo (solo dias habiles).
    { id: 3, creado_en: new Date('2026-11-07T15:00:00Z'), estado: 'en_firma', numero_cometido_rrhh: '9003', nombre: 'SABADO', rut: '3-5', monto_clp: 1, min_total: 1, excepcion: null, ...historial },
  ],
});

const semanal = require('../src/services/reporte-semanal.service');

// 2026-11-13 es viernes. Chile en noviembre: UTC-3.
const chile = (dia, hora) => new Date(Date.parse(`${dia}T00:00:00Z`) + (hora + 3) * 3600000);

test('la semana a enviar: desde el viernes 19:00 es sabado a viernes; antes, la previa', () => {
  assert.deepEqual(semanal.semanaAEnviar(chile('2026-11-13', 18)), { desde: '2026-10-31', hasta: '2026-11-06', esDiaDeEnvio: false });
  assert.deepEqual(semanal.semanaAEnviar(chile('2026-11-13', 19)), { desde: '2026-11-07', hasta: '2026-11-13', esDiaDeEnvio: true });
  // Sabado, lunes y jueves siguientes: todavia la del viernes 13.
  assert.deepEqual(semanal.semanaAEnviar(chile('2026-11-14', 10)), { desde: '2026-11-07', hasta: '2026-11-13', esDiaDeEnvio: false });
  assert.equal(semanal.semanaAEnviar(chile('2026-11-16', 9)).hasta, '2026-11-13');
  assert.equal(semanal.semanaAEnviar(chile('2026-11-19', 23)).hasta, '2026-11-13');
});

test('el viernes 19:00 envia lunes a viernes (sin el sabado) y marca los dias ENVIADO', async () => {
  dias.push({ id: 12, fecha: '2026-11-07', estado: 'PENDIENTE', total_exitosas: 4, total_errores: 0 });
  const r = await semanal.enviarSiCorresponde(chile('2026-11-13', 19));
  assert.equal(r.estado, 'enviado');
  assert.deepEqual(pedidas.at(-1), ['2026-11-07', '2026-11-13', 'produccion']);
  assert.equal(enviados.length, 1);
  assert.deepEqual(enviados[0].para, ['jefa@ejemplo.cl', 'analista@ejemplo.cl']);
  assert.match(enviados[0].asunto, /^Reporte semanal de cometidos: 07-11 al 13-11-2026$/);
  assert.match(enviados[0].texto, /lunes a viernes/);
  assert.match(enviados[0].texto, /Cometidos procesados: 2/);
  assert.doesNotMatch(enviados[0].texto, /SABADO|sáb/);
  assert.match(enviados[0].texto, /8 exitosas, 1 con error/);
  assert.match(enviados[0].texto, /Requieren revisión:\n {2}N° sin número - Nombre pendiente \(2-7\): Selector <b> no encontrado/);
  assert.match(enviados[0].texto, /detalle\.html\?periodo=semanal&fecha=2026-11-13/);
  assert.doesNotMatch(enviados[0].texto, /QA/);
  // En el HTML el texto del RPA va escapado.
  assert.match(enviados[0].html, /Selector &lt;b&gt; no encontrado/);
  assert.deepEqual(marcas[0].ids, [10, 11], 'el sabado queda PENDIENTE');
  assert.equal(marcas[0].data.estado, 'ENVIADO');
  assert.equal(marcas[0].data.id_mensaje_proveedor, 'msg-123');
});

test('ya enviada, sin reportes, solo fin de semana o sin destinatarios: no envia', async () => {
  dias = dias.map((d) => ({ ...d, estado: 'ENVIADO' }));
  assert.equal((await semanal.enviarSiCorresponde(chile('2026-11-13', 20))).estado, 'nada');
  dias = [];
  assert.equal((await semanal.enviarSiCorresponde(chile('2026-11-13', 20))).estado, 'nada');
  dias = [{ id: 12, fecha: '2026-11-08', estado: 'PENDIENTE', total_exitosas: 1, total_errores: 0 }];
  assert.equal((await semanal.enviarSiCorresponde(chile('2026-11-13', 20))).estado, 'nada');
  dias = [{ id: 10, fecha: '2026-11-09', estado: 'PENDIENTE', total_exitosas: 1, total_errores: 0 }];
  destinatarios = null;
  assert.equal((await semanal.enviarSiCorresponde(chile('2026-11-13', 20))).estado, 'sin_destinatarios');
  assert.equal(enviados.length, 0);
  assert.equal(marcas.length, 0);
});

test('si Resend falla queda FALLIDO; se reintenta solo el mismo viernes', async () => {
  falla = 'Resend respondio 500';
  const r = await semanal.enviarSiCorresponde(chile('2026-11-13', 19));
  assert.equal(r.estado, 'fallido');
  assert.equal(marcas[0].data.estado, 'FALLIDO');
  assert.match(marcas[0].data.error_envio, /500/);

  dias = dias.map((d) => ({ ...d, estado: 'FALLIDO' }));
  falla = null;
  assert.equal((await semanal.enviarSiCorresponde(chile('2026-11-14', 9))).estado, 'nada');
  assert.equal((await semanal.enviarSiCorresponde(chile('2026-11-13', 22))).estado, 'enviado');
});

// --- Envio manual (boton) ------------------------------------------------------

test('el boton envia de hoy a 7 dias atras, solo habiles, sin marcar los reportes; luego espera 1 minuto', async () => {
  const jueves = chile('2026-11-12', 10);
  const r = await semanal.enviarAhora('produccion', jueves);
  assert.equal(r.estado, 'enviado');
  assert.deepEqual([r.desde, r.hasta, r.cometidos], ['2026-11-06', '2026-11-12', 2]);
  assert.deepEqual(pedidas.at(-1), ['2026-11-06', '2026-11-12', 'produccion']);
  assert.match(enviados[0].asunto, /^Reporte semanal de cometidos: 06-11 al 12-11-2026 \(envío manual\)$/);
  assert.equal(marcas.length, 0);

  const otra = await semanal.enviarAhora('produccion', new Date(jueves.getTime() + 30000));
  assert.equal(otra.estado, 'espera');
  assert.equal(otra.segundos, 30);
  assert.equal(enviados.length, 1);
});

test('el boton en QA lo dice en el asunto y en el correo', async () => {
  const r = await semanal.enviarAhora('qa', chile('2026-11-13', 10));
  assert.equal(r.estado, 'enviado');
  assert.equal(pedidas.at(-1)[2], 'qa');
  assert.match(enviados[0].asunto, /^\[QA\] Reporte semanal/);
  assert.match(enviados[0].texto, /AMBIENTE QA/);
  assert.match(enviados[0].html, /AMBIENTE QA/);
});

test('el boton sin destinatarios no envia (ni gasta la espera)', async () => {
  destinatarios = '';
  assert.equal((await semanal.enviarAhora('produccion', chile('2026-11-20', 10))).estado, 'sin_destinatarios');
  destinatarios = 'jefa@ejemplo.cl';
  assert.equal((await semanal.enviarAhora('produccion', chile('2026-11-20', 10))).estado, 'enviado');
});

test('destinatarios: subniveles (correo en el valor) y valor propio, sin repetir ni basura', async () => {
  destinatarios = 'jefa@ejemplo.cl';
  hijos = [
    { nombre: 'Rodrigo', valor: 'rodrigo@ejemplo.cl' },
    { nombre: 'Jefa otra vez', valor: 'JEFA@ejemplo.cl' },
    { nombre: 'sin@valor.cl', valor: null },
    { nombre: 'Malo', valor: 'no es correo' },
  ];
  assert.deepEqual(await semanal._internos.destinatarios(), ['jefa@ejemplo.cl', 'rodrigo@ejemplo.cl', 'sin@valor.cl']);
  destinatarios = null;
  hijos = [{ nombre: 'Rodrigo', valor: 'rodrigo@ejemplo.cl' }];
  assert.deepEqual(await semanal._internos.destinatarios(), ['rodrigo@ejemplo.cl']);
  hijos = [];
});
