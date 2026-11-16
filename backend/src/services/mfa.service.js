// MFA TOTP (EP-04). Obligatorio para todos los roles si MFA_OBLIGATORIO (produccion);
// en local es opcional y cada persona lo activa en "Mi cuenta".
//
// Login (rutas publicas, con el `desafio` que entrega /api/login tras la clave):
//   POST /api/mfa/verificar {desafio, codigo}  -> sesion   (codigo TOTP o de recuperacion)
//   POST /api/mfa/enrolar   {desafio}          -> { secreto, uri }   (quien aun no tiene MFA)
//   POST /api/mfa/activar   {desafio, codigo}  -> { codigos, ...sesion }
// Mi cuenta (con sesion):
//   GET  /api/cuenta                       -> estado
//   POST /api/cuenta/mfa/enrolar {codigo}  -> { secreto, uri }   (cambiar de telefono: pide un codigo actual)
//   POST /api/cuenta/mfa/activar {codigo}  -> { codigos, ...sesion nueva }  (cierra las demas sesiones)
//   POST /api/cuenta/mfa/codigos {codigo}  -> { codigos }   (regenerar; solo con codigo TOTP)
//   POST /api/cuenta/mfa/desactivar {codigo}  (solo si no es obligatorio)
// Admin: restablecer(id) borra el MFA y cierra sus sesiones; se vuelve a enrolar al entrar.
//
// Cada codigo equivocado cuenta para el bloqueo de la cuenta (3 -> 15 min) y de la IP.
const totp = require('./totp');
const cripto = require('./mfa-cripto');
const auth = require('./auth.service');
const mfaModel = require('../models/mfa.model');
const { MFA_OBLIGATORIO } = require('../config');

const NO_CONFIGURADO = { status: 503, body: { error: 'El segundo factor (MFA) no está configurado en el servidor.' } };
// `reinicio`: el login vuelve al paso de la clave.
const DESAFIO_INVALIDO = { status: 401, body: { error: 'El ingreso venció o ya no es válido. Vuelve a escribir tu correo y contraseña.', reinicio: true } };
// 400 y no 401: en el frontend un 401 significa "sesion vencida" y cierra la sesion
// (authFetch); equivocarse al escribir el codigo en "Mi cuenta" no debe sacarte.
const CODIGO_INVALIDO = { status: 400, body: { error: 'Código incorrecto. Revisa que la hora de tu teléfono esté bien.' } };
const YA_ACTIVO = { status: 409, body: { error: 'Tu cuenta ya tiene el segundo factor activo.' } };
const SIN_PENDIENTE = { status: 400, body: { error: 'Primero genera el código QR.' } };

// Fin del segundo anterior: corta los tokens ya emitidos, pero no el que se emite
// en esta misma respuesta (la revision de `iat` rechaza "hasta este segundo").
const corteDeSesiones = () => new Date(Math.floor(Date.now() / 1000) * 1000 - 1);

// Usuario de un desafio valido (cuenta activa, verificada, no bloqueada y sin
// cambios de clave/correo/MFA despues del login). Devuelve { u } o { error }.
async function deDesafio(req, desafio) {
  if (!cripto.configurado()) return { error: NO_CONFIGURADO };
  if (auth.ipBloqueada(auth.ipDe(req))) return { error: auth.RESPUESTA_BLOQUEO };
  const d = auth.verificarDesafio(desafio);
  const u = d && (await mfaModel.estado(d.sub));
  if (!u || !u.activo || !u.verificado || auth.emitidoAntesDe(d.iat, u.sesiones_desde)) return { error: DESAFIO_INVALIDO };
  if (u.bloqueado) return { error: auth.RESPUESTA_BLOQUEO };
  return { u };
}

async function deSesion(sesion) {
  if (!cripto.configurado()) return { error: NO_CONFIGURADO };
  const u = await mfaModel.estado(sesion.id);
  return u ? { u } : { error: { status: 404, body: { error: 'Usuario no encontrado.' } } };
}

// Prueba un codigo contra el MFA activo: TOTP de 6 digitos (no reutilizable) o
// uno de recuperacion (de un solo uso), segun lo permitido. Devuelve 'totp',
// 'recuperacion' o null. No registra el fallo: eso lo decide quien llama.
async function probarCodigo(u, entrada, { totp: conTotp = true, recuperacion = true } = {}) {
  if (/^\s*\d{3}\s?\d{3}\s*$/.test(String(entrada ?? ''))) {
    if (!conTotp) return null;
    const secreto = u.secreto && cripto.descifrar(u.secreto, u.id);
    if (u.secreto && !secreto) console.error(`MFA: no se pudo descifrar el secreto del usuario ${u.id} (¿cambio MFA_ENC_KEY?).`);
    const paso = secreto ? totp.verificar(secreto, entrada) : null;
    if (paso !== null && (await mfaModel.marcarPaso(u.id, paso))) return 'totp';
  } else if (recuperacion && cripto.pareceCodigoRecuperacion(entrada)) {
    if (await mfaModel.usarCodigo(u.id, cripto.hashCodigo(entrada))) return 'recuperacion';
  }
  return null;
}

// Como probarCodigo, pero cada fallo cuenta para el bloqueo de la cuenta y de la IP.
async function comprobarCodigo(req, u, entrada, { recuperacion = true } = {}) {
  const tipo = await probarCodigo(u, entrada, { recuperacion });
  if (!tipo) {
    await auth.registrarFalloCodigo(req, u.id);
    console.warn(`MFA: codigo incorrecto para el usuario ${u.id} desde ${auth.ipDe(req)}`);
  }
  return tipo;
}

// Nuevo secreto pendiente (el activo, si hay, sigue sirviendo hasta confirmar).
async function nuevoPendiente(u) {
  const secreto = totp.generarSecreto();
  await mfaModel.guardarPendiente(u.id, cripto.cifrar(secreto, u.id));
  return { status: 200, body: { secreto: totp.base32(secreto), uri: totp.uriOtpauth(u.email, secreto) } };
}

// Confirma el pendiente con un codigo de la app nueva. Devuelve { paso, codigos } o { error }.
async function confirmarPendiente(req, u, codigo, { cerrarSesiones }) {
  if (!u.pendiente) return { error: SIN_PENDIENTE };
  const secreto = cripto.descifrar(u.pendiente, u.id);
  const paso = secreto ? totp.verificar(secreto, codigo) : null;
  if (paso === null) {
    await auth.registrarFalloCodigo(req, u.id);
    return { error: CODIGO_INVALIDO };
  }
  const codigos = cripto.generarCodigos();
  await mfaModel.activar(u.id, {
    secreto: u.pendiente, paso, hashes: codigos.map(cripto.hashCodigo), cerrarSesiones: cerrarSesiones && corteDeSesiones(),
  });
  return { codigos };
}

// --- Login -------------------------------------------------------------------

async function verificar(req, desafio, codigo) {
  const { u, error } = await deDesafio(req, desafio);
  if (error) return error;
  if (!u.activo_desde) return { status: 400, body: { error: 'Tu cuenta todavía no tiene el segundo factor configurado.' } };
  const tipo = await comprobarCodigo(req, u, codigo);
  if (!tipo) return CODIGO_INVALIDO;
  const body = await auth.sesionPara(req, u);
  if (tipo === 'recuperacion') {
    const restantes = u.codigos_restantes - 1;
    console.log(`MFA: el usuario ${u.id} entro con un codigo de recuperacion (le quedan ${restantes}).`);
    body.codigos_restantes = restantes;
  }
  return { status: 200, body };
}

async function enrolar(req, desafio) {
  const { u, error } = await deDesafio(req, desafio);
  if (error) return error;
  if (u.activo_desde) return YA_ACTIVO; // con un desafio solo se enrola quien no tiene MFA
  return nuevoPendiente(u);
}

async function activar(req, desafio, codigo) {
  const { u, error } = await deDesafio(req, desafio);
  if (error) return error;
  if (u.activo_desde) return YA_ACTIVO;
  const r = await confirmarPendiente(req, u, codigo, { cerrarSesiones: true });
  if (r.error) return r.error;
  console.log(`MFA: el usuario ${u.id} activo el segundo factor.`);
  return { status: 200, body: { codigos: r.codigos, ...(await auth.sesionPara(req, u)) } };
}

// --- Mi cuenta ---------------------------------------------------------------

async function estadoCuenta(sesion) {
  const u = await mfaModel.estado(sesion.id);
  if (!u) return { status: 404, body: { error: 'Usuario no encontrado.' } };
  return {
    status: 200,
    body: {
      email: u.email, nombre: u.nombre, rol: u.rol,
      mfa: {
        activo: Boolean(u.activo_desde), desde: u.activo_desde, codigos_restantes: u.codigos_restantes,
        obligatorio: MFA_OBLIGATORIO, configurado: cripto.configurado(),
      },
    },
  };
}

// Activar (si no tiene) o cambiar de telefono (si tiene: pide un codigo actual,
// TOTP o de recuperacion, por si perdio el telefono anterior).
async function enrolarCuenta(req, sesion, codigo) {
  const { u, error } = await deSesion(sesion);
  if (error) return error;
  if (u.bloqueado) return auth.RESPUESTA_BLOQUEO;
  if (u.activo_desde && !(await comprobarCodigo(req, u, codigo))) return CODIGO_INVALIDO;
  return nuevoPendiente(u);
}

// Confirma el secreto nuevo: cierra las demas sesiones y entrega una nueva.
async function activarCuenta(req, sesion, codigo) {
  const { u, error } = await deSesion(sesion);
  if (error) return error;
  if (u.bloqueado) return auth.RESPUESTA_BLOQUEO;
  const r = await confirmarPendiente(req, u, codigo, { cerrarSesiones: true });
  if (r.error) return r.error;
  console.log(`MFA: el usuario ${u.id} ${u.activo_desde ? 'cambio de telefono' : 'activo el segundo factor'}.`);
  return { status: 200, body: { codigos: r.codigos, ...(await auth.sesionPara(req, u)) } };
}

// Codigos de recuperacion nuevos. Solo con un codigo TOTP: un codigo de
// recuperacion robado no sirve para generar otros.
async function regenerarCodigos(req, sesion, codigo) {
  const { u, error } = await deSesion(sesion);
  if (error) return error;
  if (!u.activo_desde) return { status: 400, body: { error: 'Tu cuenta no tiene el segundo factor activo.' } };
  if (u.bloqueado) return auth.RESPUESTA_BLOQUEO;
  if (!(await comprobarCodigo(req, u, codigo, { recuperacion: false }))) return CODIGO_INVALIDO;
  const codigos = cripto.generarCodigos();
  await mfaModel.reemplazarCodigos(u.id, codigos.map(cripto.hashCodigo));
  return { status: 200, body: { codigos } };
}

async function desactivarCuenta(req, sesion, codigo) {
  if (MFA_OBLIGATORIO) return { status: 403, body: { error: 'El segundo factor es obligatorio y no se puede desactivar.' } };
  const { u, error } = await deSesion(sesion);
  if (error) return error;
  if (!u.activo_desde) return { status: 400, body: { error: 'Tu cuenta no tiene el segundo factor activo.' } };
  if (u.bloqueado) return auth.RESPUESTA_BLOQUEO;
  if (!(await comprobarCodigo(req, u, codigo))) return CODIGO_INVALIDO;
  await mfaModel.quitar(u.id, { cerrarSesiones: false });
  return { status: 200, body: { ok: true } };
}

// --- Administrador -------------------------------------------------------------

// --- Recuperar contraseña (enlaces.service) ---------------------------------------

// Segundo factor en la pagina del enlace de recuperacion. Devuelve
// { tipo: 'totp'|'recuperacion'|null } o { error } si el MFA no esta disponible.
// Los fallos los cuenta el enlace (no bloquean la cuenta: la persona tiene que
// poder pasar al codigo de recuperacion tras 3 fallos de la app).
async function probarParaRecuperacion(usuarioId, codigo, opciones) {
  if (!cripto.configurado()) return { error: NO_CONFIGURADO };
  const u = await mfaModel.estado(usuarioId);
  if (!u || !u.activo_desde) return { tipo: null };
  return { tipo: await probarCodigo(u, codigo, opciones) };
}

async function restablecer(id) {
  await mfaModel.quitar(id, { cerrarSesiones: true });
  console.log(`MFA: restablecido para el usuario ${id} (se vuelve a enrolar al entrar).`);
}

module.exports = {
  verificar, enrolar, activar, estadoCuenta, enrolarCuenta, activarCuenta, regenerarCodigos, desactivarCuenta, restablecer,
  probarParaRecuperacion,
};
