// Pruebas de las reglas del mantenedor de usuarios relacionadas con la
// verificacion de correo (node:test, sin BD: el modelo de roles es un stub).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const archivo = require.resolve(path.join('..', 'src', 'models', 'rol.model'));
require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: { idPorNombre: async () => 4 } };

const { validarUsuario } = require('../src/services/usuarios.service');

const NUEVO = { nombre: 'Ana Pérez', email: 'Ana@Ejemplo.cl', rut: '11.111.111-1', rol: 'Consulta' };

test('crear: ya no recibe clave (la define la persona con el enlace)', async () => {
  const { campos, error } = await validarUsuario(NUEVO, true);
  assert.equal(error, undefined);
  assert.equal(campos.password_hash, undefined);
  assert.equal(campos.email, 'ana@ejemplo.cl');
  assert.equal(campos.email_verificado_en, null);
  assert.equal(campos.sesiones_desde, undefined, 'una cuenta nueva no tiene sesiones que cerrar');

  const conClave = await validarUsuario({ ...NUEVO, clave: 'tres gatos azules cruzan el puente' }, true);
  assert.match(conClave.error, /enlace/);
});

test('editar: cambiar el correo lo deja sin verificar; el mismo correo no', async () => {
  const actual = { nombre: 'Ana Pérez', email: 'ana@ejemplo.cl', rut: '11111111-1' };
  const cambio = (await validarUsuario({ email: 'nueva@ejemplo.cl' }, false, actual)).campos;
  assert.equal(cambio.email_verificado_en, null);
  assert.ok(cambio.sesiones_desde instanceof Date, 'cierra las sesiones abiertas');
  const igual = await validarUsuario({ email: 'ANA@ejemplo.cl' }, false, actual);
  assert.ok(!('email_verificado_en' in igual.campos));
  assert.ok(!('email_verificado_en' in (await validarUsuario({ nombre: 'Ana P.' }, false, actual)).campos));
  assert.match((await validarUsuario({ clave: 'otra clave muy larga' }, false, actual)).error, /enlace/);
});

test('desactivar cierra las sesiones; activar no', async () => {
  assert.ok((await validarUsuario({ activo: false }, false, {})).campos.sesiones_desde instanceof Date);
  assert.ok(!('sesiones_desde' in (await validarUsuario({ activo: true }, false, {})).campos));
});
