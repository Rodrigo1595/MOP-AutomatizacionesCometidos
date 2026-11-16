// Pruebas de los enlaces enviados por correo (node:test, sin BD, sin red y sin
// dependencias: la CI corre `npm test` sin `npm install`). Los modelos, el envio
// de correos y auth.service (bcryptjs, limite por IP) se reemplazan por stubs
// antes de cargar el servicio; el limite real y bcrypt se prueban en integracion.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');

function stub(rel, exportsObj) {
  const archivo = require.resolve(path.join('..', 'src', rel));
  require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportsObj };
}

// Estado falso de la BD y del correo, reiniciado en cada prueba.
let creados; let guardados; let enviados; let consumidos; let vigentes; let consumirResponde; let correoFalla;
let cuentas; let mfaConsultas; let anulados;
beforeEach(() => {
  creados = 0; guardados = []; enviados = []; consumidos = []; vigentes = new Map();
  consumirResponde = true; correoFalla = false; cuentas = new Map(); mfaConsultas = []; anulados = [];
});

// tokens.js firma el permiso de recuperacion con JWT_SECRET (lo lee al cargarse).
process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(40);

// Cuentas por correo para "¿Olvidaste tu contraseña?".
stub('models/usuario.model', { paraEnlace: async ({ email }) => cuentas.get(email) });
stub('models/token-correo.model', {
  creadosDesde: async () => creados,
  reemplazar: async (datos) => { guardados.push(datos); },
  vigentePorHash: async (hash) => vigentes.get(hash) || null,
  consumir: async (id, usuarioId, cambios, opciones) => { consumidos.push({ id, usuarioId, cambios, opciones }); return consumirResponde; },
  sumarIntento: async (id) => {
    const t = [...vigentes.values()].find((v) => v.id === id);
    t.intentos += 1;
    return t.intentos;
  },
  anular: async (id) => { anulados.push(id); },
});

// MFA falso: '123456' es el codigo de la app y 'AAAAA-BBBBB' uno de recuperacion.
stub('services/mfa.service', {
  probarParaRecuperacion: async (id, codigo, { totp = true } = {}) => {
    mfaConsultas.push({ id, codigo, totp });
    if (totp && codigo === '123456') return { tipo: 'totp' };
    if (codigo === 'AAAAA-BBBBB') return { tipo: 'recuperacion' };
    return { tipo: null };
  },
});
stub('services/correo.service', {
  configurado: () => true,
  enviar: async (c) => { if (correoFalla) throw new Error('caido'); enviados.push(c); },
});

// Limite por IP falso con la misma regla (10 fallos bloquean) y hash reconocible.
const fallosIp = new Map();
stub('services/auth.service', {
  ipDe: (req) => req.headers['cf-connecting-ip'],
  ipBloqueada: (ip) => (fallosIp.get(ip) || 0) >= 10,
  registrarFalloIp: (ip) => fallosIp.set(ip, (fallosIp.get(ip) || 0) + 1),
  RESPUESTA_BLOQUEO: { status: 429, body: { error: 'Demasiados intentos fallidos.' } },
  hashClave: async (clave) => `hash:${clave}`,
});

const enlaces = require('../src/services/enlaces.service');

const USUARIO = { id: 7, nombre: 'Ana Pérez <b>', email: 'ana@ejemplo.cl', activo: true, tiene_clave: false, verificado: false };
const CLAVE_BUENA = 'tres gatos azules cruzan el puente';

// Cada prueba usa otra IP: el limite por IP es memoria del proceso y se comparte.
let ipN = 0;
const req = () => ({ headers: { 'cf-connecting-ip': `10.0.0.${++ipN}` }, socket: {} });

const tokenDelCorreo = (c) => /#t=([A-Za-z0-9_-]+)/.exec(c.texto)[1];

// Deja un enlace vigente en la "BD" y devuelve su token en claro.
function enlaceVigente(tipo, usuario = {}, enlace = {}) {
  const token = crypto.randomBytes(32).toString('base64url');
  const u = { id: 7, nombre: 'Ana Pérez', email: 'ana@ejemplo.cl', rut: '11111111-1', activo: true, totp_activo_desde: null, ...usuario };
  vigentes.set(enlaces.hashToken(token), { id: 99, tipo, email: 'ana@ejemplo.cl', intentos: 0, ...enlace, usuario: u });
  return token;
}

test('invitacion: guarda solo el hash del token y lo manda en el fragmento del enlace', async () => {
  const r = await enlaces.enviarEnlace(USUARIO, 1);
  assert.equal(r.status, 200);
  assert.equal(r.body.tipo, 'invitacion');
  assert.equal(enviados.length, 1);
  const c = enviados[0];
  assert.equal(c.para, 'ana@ejemplo.cl');
  assert.match(c.texto, /\/features\/auth\/definir-clave\.html#t=[A-Za-z0-9_-]{43}\n/);

  const token = tokenDelCorreo(c);
  const g = guardados[0];
  assert.equal(g.hash, crypto.createHash('sha256').update(token).digest('hex'));
  assert.ok(!JSON.stringify(g).includes(token), 'el token en claro no se guarda');
  assert.equal(g.email, 'ana@ejemplo.cl');
  assert.equal(g.creado_por, 1);
  const horas = (g.expira_en - Date.now()) / 3600e3;
  assert.ok(horas > 47.9 && horas <= 48, `vence en ${horas} h`);
});

test('el nombre se escapa en el HTML del correo', async () => {
  await enlaces.enviarEnlace(USUARIO, 1);
  assert.ok(!enviados[0].html.includes('<b>'));
  assert.ok(enviados[0].html.includes('Ana Pérez &lt;b&gt;'));
});

test('el tipo depende del estado de la cuenta', async () => {
  assert.equal((await enlaces.enviarEnlace({ ...USUARIO, tiene_clave: true, verificado: false }, 1)).body.tipo, 'verificacion');
  assert.equal((await enlaces.enviarEnlace({ ...USUARIO, tiene_clave: true, verificado: true }, 1)).body.tipo, 'clave');
});

test('no envia: tope por hora alcanzado, usuario desactivado o correo caido', async () => {
  creados = 20;
  assert.equal((await enlaces.enviarEnlace(USUARIO, 1)).status, 429);
  creados = 0;
  assert.equal((await enlaces.enviarEnlace({ ...USUARIO, activo: false }, 1)).status, 400);
  assert.equal(enviados.length, 0);
  assert.equal(guardados.length, 0);

  correoFalla = true;
  assert.equal((await enlaces.enviarEnlace(USUARIO, 1)).status, 502);
});

test('consultar: token mal formado, desconocido, de otro correo o de usuario inactivo -> 400', async () => {
  for (const token of [undefined, '', 'corto', 'x'.repeat(43) + '!', crypto.randomBytes(32).toString('base64url')]) {
    assert.equal((await enlaces.consultar(req(), token)).status, 400, String(token));
  }
  assert.equal((await enlaces.consultar(req(), enlaceVigente('invitacion', { email: 'otro@ejemplo.cl' }))).status, 400);
  assert.equal((await enlaces.consultar(req(), enlaceVigente('invitacion', { activo: false }))).status, 400);
});

test('consultar: enlace vigente entrega tipo, nombre y correo (sin RUT ni hash)', async () => {
  const r = await enlaces.consultar(req(), enlaceVigente('invitacion'));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { tipo: 'invitacion', nombre: 'Ana Pérez', email: 'ana@ejemplo.cl' });
});

test('usar: aplica la politica de contraseñas (con los datos del usuario) antes de consumir el enlace', async () => {
  const token = enlaceVigente('invitacion');
  assert.equal((await enlaces.usar(req(), token, 'corta')).status, 400);
  const r = await enlaces.usar(req(), token, 'ana perez y su clave larga');
  assert.equal(r.status, 400);
  assert.match(r.body.error, /datos del usuario/);
  assert.equal(consumidos.length, 0);
});

test('usar: define la clave, verifica el correo y libera el bloqueo', async () => {
  const r = await enlaces.usar(req(), enlaceVigente('invitacion'), CLAVE_BUENA);
  assert.equal(r.status, 200);
  const { id, usuarioId, cambios } = consumidos[0];
  assert.equal(id, 99);
  assert.equal(usuarioId, 7);
  assert.ok(cambios.email_verificado_en instanceof Date);
  assert.equal(cambios.intentos_fallidos, 0);
  assert.equal(cambios.bloqueado_hasta, null);
  assert.equal(cambios.password_hash, `hash:${CLAVE_BUENA}`);
  assert.equal(cambios.sesiones_desde, undefined, 'una invitacion no tiene sesiones que cerrar');
});

test('usar: nueva contraseña cierra las sesiones abiertas con la anterior', async () => {
  assert.equal((await enlaces.usar(req(), enlaceVigente('clave'), CLAVE_BUENA)).status, 200);
  assert.ok(consumidos[0].cambios.sesiones_desde instanceof Date);
});

test('usar: verificacion de correo no pide ni cambia la clave', async () => {
  const r = await enlaces.usar(req(), enlaceVigente('verificacion'), undefined);
  assert.equal(r.status, 200);
  assert.equal(consumidos[0].cambios.password_hash, undefined);
  assert.equal(consumidos[0].cambios.sesiones_desde, undefined);
});

test('usar: si otra request consumio el enlace primero -> 400', async () => {
  consumirResponde = false;
  assert.equal((await enlaces.usar(req(), enlaceVigente('invitacion'), CLAVE_BUENA)).status, 400);
});

test('10 enlaces invalidos desde una IP la bloquean (429), aunque luego traiga uno valido', async () => {
  const r = { headers: { 'cf-connecting-ip': '10.9.9.9' }, socket: {} };
  for (let i = 0; i < 10; i++) assert.equal((await enlaces.consultar(r, 'invalido')).status, 400);
  assert.equal((await enlaces.consultar(r, enlaceVigente('invitacion'))).status, 429);
});

// --- Recuperar contraseña -----------------------------------------------------

const CON_MFA = { totp_activo_desde: new Date('2026-11-16') };
let cuentaN = 0;
// Cuenta nueva por prueba (la espera de 2 min por cuenta es memoria del proceso).
function cuenta(datos = {}) {
  const email = `persona${++cuentaN}@ejemplo.cl`;
  const u = { id: 100 + cuentaN, nombre: 'Ana', email, activo: true, tiene_clave: true, verificado: true, ...datos };
  cuentas.set(email, u);
  return u;
}

test('recuperar: responde igual exista o no la cuenta, y solo envia a cuentas activas y verificadas', async () => {
  const buena = cuenta();
  const otras = [cuenta({ activo: false }), cuenta({ verificado: false }), cuenta({ tiene_clave: false })];
  const respuestas = [];
  for (const email of [buena.email, ...otras.map((u) => u.email), 'nadie@ejemplo.cl']) {
    const r = await enlaces.solicitarRecuperacion(req(), `  ${email.toUpperCase()} `);
    await r.envio;
    respuestas.push({ status: r.status, body: r.body });
  }
  for (const r of respuestas) assert.deepEqual(r, { status: 200, body: { ok: true } });
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].para, buena.email);
  assert.equal(guardados[0].tipo, 'recuperacion');
  assert.equal(guardados[0].creado_por, null);
  const minutos = (guardados[0].expira_en - Date.now()) / 60e3;
  assert.ok(minutos > 29.9 && minutos <= 30, `vence en ${minutos} min`);
  assert.match(enviados[0].texto, /vence en 30 minutos/);
});

test('recuperar: correo mal escrito -> 400; un correo cada 2 min por cuenta; 6 pedidos desde una IP -> 429', async () => {
  assert.equal((await enlaces.solicitarRecuperacion(req(), 'sin-arroba')).status, 400);

  const u = cuenta();
  await (await enlaces.solicitarRecuperacion(req(), u.email)).envio;
  const r2 = await enlaces.solicitarRecuperacion(req(), u.email);
  assert.equal(r2.status, 200);
  assert.equal(r2.envio, undefined);
  assert.equal(enviados.length, 1);

  const ip = req();
  for (let i = 0; i < 5; i++) assert.equal((await enlaces.solicitarRecuperacion(ip, 'nadie@ejemplo.cl')).status, 200);
  assert.equal((await enlaces.solicitarRecuperacion(ip, 'nadie@ejemplo.cl')).status, 429);
});

test('recuperar: si el correo falla la respuesta es la misma', async () => {
  correoFalla = true;
  const r = await enlaces.solicitarRecuperacion(req(), cuenta().email);
  await r.envio;
  assert.deepEqual(r.body, { ok: true });
});

test('consultar recuperacion: indica si pide MFA y si ya solo acepta codigo de recuperacion', async () => {
  assert.deepEqual((await enlaces.consultar(req(), enlaceVigente('recuperacion', CON_MFA))).body,
    { tipo: 'recuperacion', nombre: 'Ana Pérez', email: 'ana@ejemplo.cl', mfa: true, solo_recuperacion: false });
  const r = await enlaces.consultar(req(), enlaceVigente('recuperacion', CON_MFA, { intentos: 3 }));
  assert.equal(r.body.solo_recuperacion, true);
  assert.equal((await enlaces.consultar(req(), enlaceVigente('recuperacion'))).body.mfa, false);
});

test('recuperacion con MFA: sin el permiso del segundo factor no se cambia la clave', async () => {
  const token = enlaceVigente('recuperacion', CON_MFA);
  for (const permiso of [undefined, 'basura', 'a.b.c']) {
    assert.equal((await enlaces.usar(req(), token, CLAVE_BUENA, permiso)).status, 403);
  }
  assert.equal(consumidos.length, 0);
});

test('recuperacion con el codigo de la app: cambia la clave, cierra sesiones y conserva el MFA', async () => {
  const token = enlaceVigente('recuperacion', CON_MFA);
  const v = await enlaces.verificarFactor(req(), token, '123456');
  assert.equal(v.status, 200);
  assert.equal(v.body.factor, 'totp');
  const r = await enlaces.usar(req(), token, CLAVE_BUENA, v.body.permiso);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { email: 'ana@ejemplo.cl', configurar_mfa: false });
  const c = consumidos[0];
  assert.equal(c.cambios.password_hash, `hash:${CLAVE_BUENA}`);
  assert.ok(c.cambios.sesiones_desde instanceof Date);
  assert.deepEqual(c.opciones, { quitarMfa: false });
});

test('recuperacion: 3 codigos de la app malos -> solo acepta uno de recuperacion, que borra el MFA', async () => {
  const token = enlaceVigente('recuperacion', CON_MFA);
  for (let i = 1; i <= 3; i++) {
    const r = await enlaces.verificarFactor(req(), token, '000000');
    assert.equal(r.status, 400);
    assert.equal(r.body.solo_recuperacion, i >= 3);
  }
  // Ya no sirve ni el codigo correcto de la app.
  assert.equal((await enlaces.verificarFactor(req(), token, '123456')).status, 400);
  assert.equal(mfaConsultas.at(-1).totp, false);

  const v = await enlaces.verificarFactor(req(), token, 'AAAAA-BBBBB');
  assert.equal(v.status, 200);
  assert.equal(v.body.factor, 'recuperacion');
  const r = await enlaces.usar(req(), token, CLAVE_BUENA, v.body.permiso);
  assert.equal(r.status, 200);
  assert.equal(r.body.configurar_mfa, true);
  assert.deepEqual(consumidos[0].opciones, { quitarMfa: true });
});

test('recuperacion: "Perdí mi teléfono" -> el codigo de recuperacion sirve desde el primer intento', async () => {
  const token = enlaceVigente('recuperacion', CON_MFA);
  const v = await enlaces.verificarFactor(req(), token, 'AAAAA-BBBBB');
  assert.equal(v.status, 200);
  assert.equal(v.body.factor, 'recuperacion');
  assert.equal(mfaConsultas[0].totp, true);
  const r = await enlaces.usar(req(), token, CLAVE_BUENA, v.body.permiso);
  assert.equal(r.body.configurar_mfa, true);
});

test('recuperacion: 6 codigos malos anulan el enlace', async () => {
  const token = enlaceVigente('recuperacion', CON_MFA);
  let r;
  for (let i = 0; i < 6; i++) r = await enlaces.verificarFactor(req(), token, '000000');
  assert.equal(r.body.anulado, true);
  assert.deepEqual(anulados, [99]);
});

test('recuperacion: el permiso de otro enlace no sirve', async () => {
  const otro = enlaceVigente('recuperacion', CON_MFA, { id: 55 });
  const { permiso } = (await enlaces.verificarFactor(req(), otro, '123456')).body;
  const token = enlaceVigente('recuperacion', CON_MFA, { id: 56 });
  assert.equal((await enlaces.usar(req(), token, CLAVE_BUENA, permiso)).status, 403);
});

test('recuperacion sin MFA (aun no enrolado): basta el enlace y al entrar se configura', async () => {
  const token = enlaceVigente('recuperacion');
  assert.equal((await enlaces.verificarFactor(req(), token, '123456')).status, 400);
  const r = await enlaces.usar(req(), token, CLAVE_BUENA);
  assert.equal(r.status, 200);
  assert.equal(r.body.configurar_mfa, true);
  assert.deepEqual(consumidos[0].opciones, { quitarMfa: false });
});

test('verificar: solo para enlaces de recuperacion', async () => {
  assert.equal((await enlaces.verificarFactor(req(), enlaceVigente('clave', CON_MFA), '123456')).status, 400);
});
