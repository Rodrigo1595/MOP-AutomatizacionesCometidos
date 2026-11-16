// Pruebas del MFA TOTP (node:test, sin BD ni dependencias: la CI corre `npm test`
// sin `npm install`). El modelo y la parte de auth.service con BD/bcrypt se
// reemplazan por stubs; totp.js, mfa-cripto.js y tokens.js son los reales.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

process.env.JWT_SECRET = 'prueba-'.repeat(8);
process.env.MFA_ENC_KEY = '01'.repeat(32);
delete process.env.MFA_OBLIGATORIO; // por defecto: obligatorio

function stub(rel, exportsObj) {
  const archivo = require.resolve(path.join('..', 'src', rel));
  require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportsObj };
}

const totp = require('../src/services/totp');
const cripto = require('../src/services/mfa-cripto');
const tokens = require('../src/services/tokens');

// --- Modelo y auth falsos ----------------------------------------------------
let filas; let fallosCodigo; let sesiones;
beforeEach(() => { filas = new Map(); fallosCodigo = []; sesiones = []; });

const nuevoUsuario = (id, extra = {}) => {
  const u = {
    id, email: `u${id}@ejemplo.cl`, rol: 'Consulta', nombre: `Usuario ${id}`, activo: true, verificado: true,
    sesiones_desde: null, bloqueado: false, secreto: null, pendiente: null, activo_desde: null, ultimo_paso: null, codigos: [], ...extra,
  };
  filas.set(id, u);
  return u;
};

stub('models/mfa.model', {
  estado: async (id) => {
    const u = filas.get(id);
    return u && { ...u, codigos_restantes: u.codigos.filter((c) => !c.usado).length };
  },
  guardarPendiente: async (id, cifrado) => { filas.get(id).pendiente = cifrado; },
  marcarPaso: async (id, paso) => {
    const u = filas.get(id);
    if (u.ultimo_paso !== null && u.ultimo_paso >= paso) return false;
    u.ultimo_paso = paso;
    return true;
  },
  usarCodigo: async (id, hash) => {
    const c = filas.get(id).codigos.find((x) => x.hash === hash && !x.usado);
    if (!c) return false;
    c.usado = true;
    return true;
  },
  activar: async (id, { secreto, paso, hashes, cerrarSesiones }) => {
    const u = filas.get(id);
    Object.assign(u, { secreto, pendiente: null, ultimo_paso: paso, activo_desde: u.activo_desde || new Date(), codigos: hashes.map((hash) => ({ hash })) });
    if (cerrarSesiones) u.sesiones_desde = cerrarSesiones;
  },
  reemplazarCodigos: async (id, hashes) => { filas.get(id).codigos = hashes.map((hash) => ({ hash })); },
  quitar: async (id, { cerrarSesiones }) => {
    Object.assign(filas.get(id), { secreto: null, pendiente: null, activo_desde: null, ultimo_paso: null, codigos: [] });
    if (cerrarSesiones) filas.get(id).sesiones_desde = new Date();
  },
});
stub('services/auth.service', {
  ...tokens,
  ipDe: () => '10.0.0.1',
  ipBloqueada: () => false,
  RESPUESTA_BLOQUEO: { status: 429, body: { error: 'bloqueado' } },
  registrarFalloCodigo: async (req, id) => { fallosCodigo.push(id); },
  sesionPara: async (req, u) => { sesiones.push(u.id); return { usuario: u.email, rol: u.rol, ...tokens.emitirToken(u) }; },
});

const mfa = require('../src/services/mfa.service');
const req = {};

// Usuario con MFA activo y su secreto en claro (para generar codigos como el telefono).
function conMfa(id, extra = {}) {
  const secreto = totp.generarSecreto();
  const codigos = cripto.generarCodigos();
  nuevoUsuario(id, { secreto: cripto.cifrar(secreto, id), activo_desde: new Date(), codigos: codigos.map((c) => ({ hash: cripto.hashCodigo(c) })), ...extra });
  return { secreto, codigos };
}
const codigoEn = (secreto, delta = 0) => totp.codigo(secreto, totp.pasoActual() + delta);
const desafioDe = (id) => tokens.emitirDesafio({ id });

// --- TOTP (RFC 6238) ---------------------------------------------------------

test('TOTP: vectores del RFC 6238 (SHA-1, 8 digitos) y base32 del RFC 4648', () => {
  const s = Buffer.from('12345678901234567890');
  for (const [t, esperado] of [[59, '94287082'], [1111111109, '07081804'], [1234567890, '89005924'], [20000000000, '65353130']]) {
    assert.equal(totp.codigo(s, Math.floor(t / 30), 8), esperado, `T=${t}`);
  }
  assert.equal(totp.base32(Buffer.from('foobar')), 'MZXW6YTBOI');
  assert.ok(totp.desdeBase32('mzxw 6ytb oi==').equals(Buffer.from('foobar')));
  assert.equal(totp.desdeBase32('MZXW1'), null);
});

test('TOTP: acepta un paso de desfase hacia cada lado, no dos; rechaza formatos raros', () => {
  const s = totp.generarSecreto();
  const ahora = totp.pasoActual();
  for (const d of [-1, 0, 1]) assert.equal(totp.verificar(s, totp.codigo(s, ahora + d)), ahora + d);
  for (const d of [-2, 2]) assert.equal(totp.verificar(s, totp.codigo(s, ahora + d)), null);
  for (const malo of ['', '12345', '1234567', 'abcdef', null, undefined]) assert.equal(totp.verificar(s, malo), null);
  assert.match(totp.uriOtpauth('ana@x.cl', s), /^otpauth:\/\/totp\/Simple%20Cometidos%3Aana%40x\.cl\?secret=[A-Z2-7]+&issuer=Simple\+Cometidos/);
});

// --- Cifrado y codigos de recuperacion -----------------------------------------

test('cifrado del secreto: ida y vuelta; alterado o de otro usuario -> null', () => {
  const s = totp.generarSecreto();
  const c = cripto.cifrar(s, 7);
  assert.ok(cripto.descifrar(c, 7).equals(s));
  assert.notEqual(cripto.cifrar(s, 7), c, 'IV distinto en cada cifrado');
  assert.equal(cripto.descifrar(c, 8), null, 'copiado a la fila de otro usuario');
  const partes = c.split('.');
  partes[3] = Buffer.from('x'.repeat(20)).toString('base64url');
  assert.equal(cripto.descifrar(partes.join('.'), 7), null, 'cifrado alterado');
  assert.equal(cripto.descifrar('basura', 7), null);
});

test('codigos de recuperacion: 10 distintos, legibles; el hash ignora guiones y mayusculas', () => {
  const codigos = cripto.generarCodigos();
  assert.equal(new Set(codigos).size, 10);
  for (const c of codigos) assert.match(c, /^[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}$/);
  assert.equal(cripto.hashCodigo(codigos[0]), cripto.hashCodigo(codigos[0].toLowerCase().replace('-', ' ')));
  assert.ok(!cripto.hashCodigo(codigos[0]).includes(codigos[0].replace('-', '')));
});

// --- Tokens: un desafio nunca es una sesion ----------------------------------

test('el desafio del MFA no sirve como sesion, ni la sesion como desafio', () => {
  const desafio = tokens.emitirDesafio({ id: 5 });
  const { token } = tokens.emitirToken({ id: 5, email: 'a@x.cl', rol: 'Administrador' });
  assert.equal(tokens.verificarToken(desafio), null);
  assert.equal(tokens.verificarDesafio(token), null);
  assert.equal(tokens.verificarDesafio(desafio).sub, 5);
  assert.equal(tokens.verificarToken(token).sub, 5);
  // Mismo payload firmado con la clave de sesion tampoco pasa (claves derivadas distintas).
  const [h, p] = desafio.split('.');
  const forjado = `${h}.${p}.${token.split('.')[2]}`;
  assert.equal(tokens.verificarDesafio(forjado), null);
});

// --- Login: segundo paso -------------------------------------------------------

test('verificar: codigo correcto entrega la sesion; reutilizarlo no sirve', async () => {
  const { secreto } = conMfa(1);
  const codigo = codigoEn(secreto);
  const r = await mfa.verificar(req, desafioDe(1), codigo);
  assert.equal(r.status, 200);
  assert.ok(r.body.token);
  assert.deepEqual(sesiones, [1]);
  assert.equal((await mfa.verificar(req, desafioDe(1), codigo)).status, 400, 'mismo codigo otra vez');
  assert.deepEqual(fallosCodigo, [1]);
});

test('verificar: codigo equivocado -> 400 y cuenta para el bloqueo', async () => {
  const { secreto } = conMfa(1);
  const malo = String((Number(codigoEn(secreto)) + 1) % 1e6).padStart(6, '0');
  assert.equal((await mfa.verificar(req, desafioDe(1), malo)).status, 400);
  assert.equal((await mfa.verificar(req, desafioDe(1), 'XXXXX-XXXXX')).status, 400);
  assert.deepEqual(fallosCodigo, [1, 1]);
  assert.equal(sesiones.length, 0);
});

test('verificar: codigo de recuperacion sirve una sola vez y avisa cuantos quedan', async () => {
  const { codigos } = conMfa(1);
  const r = await mfa.verificar(req, desafioDe(1), codigos[3].toLowerCase());
  assert.equal(r.status, 200);
  assert.equal(r.body.codigos_restantes, 9);
  assert.equal((await mfa.verificar(req, desafioDe(1), codigos[3])).status, 400);
});

test('desafio invalido, vencido por un cambio posterior o de cuenta bloqueada', async () => {
  const { secreto } = conMfa(1);
  const r = await mfa.verificar(req, 'basura', codigoEn(secreto));
  assert.equal(r.status, 401);
  assert.equal(r.body.reinicio, true, 'el login vuelve al paso de la clave');
  const desafio = desafioDe(1);
  filas.get(1).sesiones_desde = new Date(Date.now() + 1000); // p. ej. cambio de clave despues del login
  assert.equal((await mfa.verificar(req, desafio, codigoEn(secreto))).status, 401);
  filas.get(1).sesiones_desde = null;
  filas.get(1).bloqueado = true;
  assert.equal((await mfa.verificar(req, desafioDe(1), codigoEn(secreto))).status, 429);
  assert.equal(sesiones.length, 0);
});

test('con la clave (desafio) NO se puede reemplazar un MFA ya activo', async () => {
  conMfa(1);
  assert.equal((await mfa.enrolar(req, desafioDe(1))).status, 409);
  assert.equal((await mfa.activar(req, desafioDe(1), '123456')).status, 409);
  assert.equal(filas.get(1).pendiente, null);
});

test('enrolamiento en el login: QR, codigo de la app nueva, 10 codigos y sesion', async () => {
  nuevoUsuario(2);
  assert.equal((await mfa.activar(req, desafioDe(2), '123456')).status, 400, 'sin QR generado');
  const e = await mfa.enrolar(req, desafioDe(2));
  assert.equal(e.status, 200);
  assert.ok(e.body.uri.startsWith('otpauth://totp/'));
  const secreto = totp.desdeBase32(e.body.secreto);
  const malo = String((Number(codigoEn(secreto)) + 1) % 1e6).padStart(6, '0');
  assert.equal((await mfa.activar(req, desafioDe(2), malo)).status, 400);
  const a = await mfa.activar(req, desafioDe(2), codigoEn(secreto));
  assert.equal(a.status, 200);
  assert.equal(a.body.codigos.length, 10);
  assert.ok(a.body.token);
  assert.ok(filas.get(2).activo_desde);
  assert.ok(cripto.descifrar(filas.get(2).secreto, 2).equals(secreto), 'se guarda cifrado');
});

// --- Mi cuenta ---------------------------------------------------------------

test('cambiar de telefono: pide un codigo actual; el anterior sirve hasta confirmar', async () => {
  const { secreto: viejo } = conMfa(3);
  assert.equal((await mfa.enrolarCuenta(req, { id: 3 }, '000000')).status, 400);
  const e = await mfa.enrolarCuenta(req, { id: 3 }, codigoEn(viejo, -1));
  assert.equal(e.status, 200);
  const nuevo = totp.desdeBase32(e.body.secreto);
  assert.ok(cripto.descifrar(filas.get(3).secreto, 3).equals(viejo), 'el activo sigue siendo el viejo');

  const a = await mfa.activarCuenta(req, { id: 3 }, codigoEn(nuevo));
  assert.equal(a.status, 200);
  assert.ok(cripto.descifrar(filas.get(3).secreto, 3).equals(nuevo));
  // Cierra las demas sesiones, pero la nueva (mismo segundo) sirve.
  const corte = filas.get(3).sesiones_desde;
  assert.ok(corte instanceof Date);
  assert.equal(tokens.emitidoAntesDe(tokens.verificarToken(a.body.token).iat, corte), false);
  assert.equal(tokens.emitidoAntesDe(Math.floor(Date.now() / 1000) - 5, corte), true);
  // El telefono viejo ya no sirve.
  assert.equal((await mfa.verificar(req, desafioDe(3), codigoEn(viejo, 1))).status, 400);
});

test('regenerar codigos: solo con un codigo TOTP (no con uno de recuperacion)', async () => {
  const { secreto, codigos } = conMfa(4);
  assert.equal((await mfa.regenerarCodigos(req, { id: 4 }, codigos[0])).status, 400);
  const r = await mfa.regenerarCodigos(req, { id: 4 }, codigoEn(secreto));
  assert.equal(r.status, 200);
  assert.equal(r.body.codigos.length, 10);
  assert.equal((await mfa.verificar(req, desafioDe(4), codigos[1])).status, 400, 'los viejos ya no sirven');
  assert.equal((await mfa.verificar(req, desafioDe(4), r.body.codigos[0])).status, 200);
});

test('desactivar: no se puede si el MFA es obligatorio', async () => {
  const { secreto } = conMfa(5);
  assert.equal((await mfa.desactivarCuenta(req, { id: 5 }, codigoEn(secreto))).status, 403);
  assert.ok(filas.get(5).activo_desde);
});

test('estado de "Mi cuenta" y restablecimiento por el administrador', async () => {
  conMfa(6);
  const desafioPrevio = desafioDe(6);
  const e = await mfa.estadoCuenta({ id: 6 });
  assert.equal(e.body.mfa.activo, true);
  assert.equal(e.body.mfa.codigos_restantes, 10);
  assert.equal(e.body.mfa.obligatorio, true);
  await mfa.restablecer(6);
  assert.equal(filas.get(6).activo_desde, null);
  assert.ok(filas.get(6).sesiones_desde instanceof Date, 'cierra sus sesiones');
  assert.equal((await mfa.enrolar(req, desafioPrevio)).status, 401, 'el desafio previo al restablecimiento ya no sirve');
  // Un login nuevo (otro segundo) puede enrolarse de nuevo.
  filas.get(6).sesiones_desde = new Date(Date.now() - 2000);
  assert.equal((await mfa.enrolar(req, desafioDe(6))).status, 200);
});
