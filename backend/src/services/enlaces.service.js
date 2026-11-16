// Enlaces de un solo uso enviados por correo (EP-04, verificacion de correo).
// El administrador ya no escribe la clave de nadie: crea la cuenta y el sistema
// manda un enlace al correo; quien lo abre define su clave, y eso prueba que el
// correo es suyo (email_verificado_en). Cuatro tipos, segun el estado de la cuenta:
//   invitacion   -> cuenta nueva, sin clave: define su clave.
//   verificacion -> el admin le cambio el correo: solo confirma el correo nuevo.
//   clave        -> cuenta ya verificada: define una clave nueva (la anterior
//                   sigue sirviendo hasta que use el enlace).
//   recuperacion -> la persona pidio "¿Olvidaste tu contraseña?" en el login. Vence a
//                   los 30 min y, si la cuenta tiene MFA, antes de la clave nueva pide
//                   el codigo de la app; tras 3 fallos, uno de recuperacion (y entonces
//                   la app se borra y se vuelve a configurar en el login). Sin MFA
//                   (aun no enrolado) basta el enlace y se enrola al entrar.
//
// El token (32 bytes al azar) solo viaja en el correo, en el fragmento (#) del
// enlace: el navegador no lo manda al servidor ni a Cloudflare al abrir la pagina,
// ni aparece en el Referer. En la BD se guarda su SHA-256.
const crypto = require('crypto');
const tokens = require('../models/token-correo.model');
const usuarios = require('../models/usuario.model');
const correo = require('./correo.service');
const auth = require('./auth.service');
const mfa = require('./mfa.service');
const firmados = require('./tokens');
const { validarClave } = require('./password-policy');
const {
  APP_URL, ENLACE_VIGENCIA_HORAS, MAX_ENLACES_POR_HORA, RECUPERACION, MFA_OBLIGATORIO,
} = require('../config');

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const RUTA_PAGINA = '/features/auth/definir-clave.html';

const ENLACE_INVALIDO = {
  status: 400,
  body: { error: 'El enlace no es válido, ya se usó o venció. Pide uno nuevo al administrador o con "¿Olvidaste tu contraseña?" al iniciar sesión.' },
};
const LIMITE = { status: 429, body: { error: `Se alcanzó el máximo de ${MAX_ENLACES_POR_HORA} correos por hora. Intenta más tarde.` } };

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

function tipoPara(usuario) {
  if (!usuario.tiene_clave) return 'invitacion';
  return usuario.verificado ? 'clave' : 'verificacion';
}

// --- Correos -----------------------------------------------------------------

const PIE = 'Simple Cometidos es un proyecto académico de título (Duoc UC). No es un sitio oficial del '
  + 'Ministerio de Obras Públicas y nunca te pediremos tu clave institucional.';

const TEXTOS = {
  invitacion: {
    asunto: 'Activa tu cuenta en Simple Cometidos',
    cuerpo: 'Un administrador te creó una cuenta en Simple Cometidos. Para activarla, define tu contraseña en este enlace:',
    boton: 'Definir mi contraseña',
    ignorar: 'Si no esperabas este correo, ignóralo: sin usar el enlace, la cuenta no se puede usar.',
  },
  verificacion: {
    asunto: 'Confirma tu nuevo correo en Simple Cometidos',
    cuerpo: 'Un administrador cambió el correo de tu cuenta a esta dirección. Para seguir entrando, confírmalo en este enlace:',
    boton: 'Confirmar mi correo',
    ignorar: 'Si no reconoces este cambio, no uses el enlace y avisa al administrador.',
  },
  clave: {
    asunto: 'Define una nueva contraseña en Simple Cometidos',
    cuerpo: 'Un administrador pidió que definas una nueva contraseña. Hazlo en este enlace:',
    boton: 'Definir nueva contraseña',
    ignorar: 'Si no lo pediste, ignora este correo: tu contraseña actual sigue funcionando.',
  },
  recuperacion: {
    asunto: 'Restablece tu contraseña en Simple Cometidos',
    cuerpo: 'Pediste restablecer la contraseña de tu cuenta. Hazlo en este enlace (si tienes la app autenticadora configurada, te pediremos su código):',
    boton: 'Restablecer contraseña',
    ignorar: 'Si no lo pediste, ignora este correo: tu contraseña actual sigue funcionando.',
  },
};

const vigenciaMs = (tipo) => (tipo === 'recuperacion'
  ? RECUPERACION.vigenciaMin * 60 * 1000
  : ENLACE_VIGENCIA_HORAS * 60 * 60 * 1000);
const vigenciaTexto = (tipo) => (tipo === 'recuperacion' ? `${RECUPERACION.vigenciaMin} minutos` : `${ENLACE_VIGENCIA_HORAS} horas`);

function escaparHtml(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function armarCorreo(tipo, nombre, enlace) {
  const t = TEXTOS[tipo];
  const vigencia = `El enlace sirve una sola vez y vence en ${vigenciaTexto(tipo)}.`;
  const texto = [`Hola ${nombre}:`, '', t.cuerpo, '', enlace, '', vigencia, t.ignorar, '', '--', PIE].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1f2933;max-width:560px">
<p>Hola ${escaparHtml(nombre)}:</p>
<p>${escaparHtml(t.cuerpo)}</p>
<p><a href="${escaparHtml(enlace)}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${escaparHtml(t.boton)}</a></p>
<p style="font-size:13px;color:#52606d">${escaparHtml(vigencia)} ${escaparHtml(t.ignorar)}</p>
<p style="font-size:12px;color:#7b8794;border-top:1px solid #e4e7eb;padding-top:10px">${escaparHtml(PIE)}</p>
</div>`;
  return { asunto: t.asunto, texto, html };
}

// --- Envio (lo usa el mantenedor de usuarios) -------------------------------

async function limiteAlcanzado() {
  return (await tokens.creadosDesde(new Date(Date.now() - 60 * 60 * 1000))) >= MAX_ENLACES_POR_HORA;
}

// Crea el enlace (anula los anteriores del usuario) y lo envia. Lanza si el correo falla.
async function crearYEnviar(usuario, tipo, creadoPor) {
  const token = crypto.randomBytes(32).toString('base64url');
  await tokens.reemplazar({
    usuario_id: usuario.id, tipo, hash: hashToken(token), email: usuario.email, creado_por: creadoPor ?? null,
    expira_en: new Date(Date.now() + vigenciaMs(tipo)),
  });
  const { asunto, texto, html } = armarCorreo(tipo, usuario.nombre, `${APP_URL}${RUTA_PAGINA}#t=${token}`);
  await correo.enviar({ para: usuario.email, asunto, texto, html });
}

// `usuario` = { id, nombre, email, activo, tiene_clave, verificado } (usuarios.paraEnlace).
// Devuelve { status, body } listo para responder.
async function enviarEnlace(usuario, creadoPor) {
  if (!usuario.activo) return { status: 400, body: { error: 'El usuario está desactivado: actívalo antes de enviarle un enlace.' } };
  if (!correo.configurado()) return { status: 503, body: { error: 'El envío de correos no está configurado en el servidor.' } };
  if (await limiteAlcanzado()) return LIMITE;

  const tipo = tipoPara(usuario);
  try {
    await crearYEnviar(usuario, tipo, creadoPor);
  } catch (err) {
    console.error(`Correo: no se pudo enviar el enlace (${tipo}) al usuario ${usuario.id}: ${err.message}`);
    return { status: 502, body: { error: 'No se pudo enviar el correo. Intenta de nuevo con "Enviar enlace".' } };
  }
  return { status: 200, body: { enviado: true, tipo } };
}

// --- "¿Olvidaste tu contraseña?" (ruta publica) ----------------------------------
// La respuesta es siempre la misma, exista o no el correo: no sirve para averiguar
// que cuentas existen. El envio va en segundo plano, asi el tiempo de respuesta
// tampoco lo revela.

const SOLICITUDES_POR_IP = 5; // cada 15 min
const VENTANA_SOLICITUDES_MS = 15 * 60 * 1000;
const ESPERA_POR_USUARIO_MS = 2 * 60 * 1000; // un correo cada 2 min por cuenta
const solicitudesIp = new Map(); // ip -> { n, desde }
const ultimoEnvio = new Map(); // usuario_id -> ms

function demasiadasSolicitudes(ip) {
  if (solicitudesIp.size > 10000) solicitudesIp.clear(); // tope de memoria ante muchas IPs
  const f = solicitudesIp.get(ip);
  if (!f || Date.now() - f.desde > VENTANA_SOLICITUDES_MS) {
    solicitudesIp.set(ip, { n: 1, desde: Date.now() });
    return false;
  }
  f.n++;
  return f.n > SOLICITUDES_POR_IP;
}

const SOLICITUD_RECIBIDA = { status: 200, body: { ok: true } };

// POST /api/recuperar {email}. Devuelve { status, body } y, para las pruebas, la
// promesa del envio en segundo plano en `envio` (el controlador no la espera).
async function solicitarRecuperacion(req, email) {
  const ip = auth.ipDe(req);
  if (auth.ipBloqueada(ip) || demasiadasSolicitudes(ip)) {
    return { status: 429, body: { error: 'Demasiadas solicitudes. Espera 15 minutos e intenta de nuevo.' } };
  }
  const limpio = String(email ?? '').trim().toLowerCase().slice(0, 254);
  if (!/^[^\s@]+@[^\s@]+$/.test(limpio)) return { status: 400, body: { error: 'Escribe tu correo.' } };

  const u = await usuarios.paraEnlace({ email: limpio });
  // Solo cuentas activas que ya definieron su clave y verificaron el correo: una
  // invitacion pendiente se reenvia desde el mantenedor de usuarios.
  if (!u || !u.activo || !u.tiene_clave || !u.verificado) return SOLICITUD_RECIBIDA;
  if (Date.now() - (ultimoEnvio.get(u.id) || 0) < ESPERA_POR_USUARIO_MS) return SOLICITUD_RECIBIDA;
  if (ultimoEnvio.size > 10000) ultimoEnvio.clear();
  ultimoEnvio.set(u.id, Date.now());

  const envio = (async () => {
    if (!correo.configurado() || (await limiteAlcanzado())) {
      console.warn(`Recuperacion: no se envio el enlace al usuario ${u.id} (correo sin configurar o tope por hora).`);
      return;
    }
    await crearYEnviar(u, 'recuperacion', null);
    console.log(`Recuperacion: enlace enviado al usuario ${u.id} (pedido desde ${ip}).`);
  })().catch((err) => console.error(`Recuperacion: no se pudo enviar el enlace al usuario ${u.id}: ${err.message}`));
  return { ...SOLICITUD_RECIBIDA, envio };
}

// --- Uso del enlace (rutas publicas, sin sesion) ----------------------------

// Enlace vigente para un usuario activo y para el mismo correo al que se envio.
async function buscar(req, token) {
  const ip = auth.ipDe(req);
  if (auth.ipBloqueada(ip)) return { error: auth.RESPUESTA_BLOQUEO };
  const t = typeof token === 'string' && TOKEN_RE.test(token) ? await tokens.vigentePorHash(hashToken(token)) : null;
  if (!t || !t.usuario.activo || t.usuario.email !== t.email) {
    auth.registrarFalloIp(ip);
    return { error: ENLACE_INVALIDO };
  }
  return { t };
}

const tieneMfa = (t) => Boolean(t.usuario.totp_activo_desde);

// POST /api/enlace/consultar {token} -> { tipo, nombre, email }: la pagina muestra
// para quien es el enlace y si debe pedir una clave.
async function consultar(req, token) {
  const { t, error } = await buscar(req, token);
  if (error) return error;
  const body = { tipo: t.tipo, nombre: t.usuario.nombre, email: t.usuario.email };
  if (t.tipo === 'recuperacion') {
    // `mfa`: antes de la clave hay que pasar el segundo factor; `solo_recuperacion`:
    // ya fallo 3 veces el codigo de la app en este enlace.
    body.mfa = tieneMfa(t);
    body.solo_recuperacion = t.intentos >= RECUPERACION.intentosTotp;
  }
  return { status: 200, body };
}

const PERMISO_TTL_S = 10 * 60; // tiempo para escribir la clave nueva tras el codigo

// POST /api/enlace/verificar {token, codigo} (solo recuperacion con MFA) ->
// { permiso, factor }: el permiso (10 min, ligado a este enlace) autoriza
// /api/enlace/usar. Los fallos cuentan en el enlace y en la IP, no en la cuenta:
// tras 3 fallos de la app la persona tiene que poder pasar al codigo de recuperacion.
async function verificarFactor(req, token, codigo) {
  const { t, error } = await buscar(req, token);
  if (error) return error;
  if (t.tipo !== 'recuperacion' || !tieneMfa(t)) return { status: 400, body: { error: 'Este enlace no pide código.' } };

  const yaSoloRecuperacion = t.intentos >= RECUPERACION.intentosTotp;
  const r = await mfa.probarParaRecuperacion(t.usuario.id, codigo, { totp: !yaSoloRecuperacion });
  if (r.error) return r.error;
  if (r.tipo) {
    const permiso = firmados.emitirDesafio(t.usuario, {
      uso: 'recuperacion', ttl: PERMISO_TTL_S, extra: { enlace: t.id, factor: r.tipo },
    });
    console.log(`Recuperacion: el usuario ${t.usuario.id} paso el segundo factor (${r.tipo}).`);
    return { status: 200, body: { permiso, factor: r.tipo } };
  }

  auth.registrarFalloIp(auth.ipDe(req));
  const n = await tokens.sumarIntento(t.id);
  console.warn(`Recuperacion: codigo incorrecto para el usuario ${t.usuario.id} (${n} en este enlace).`);
  if (n >= RECUPERACION.intentosMax) {
    await tokens.anular(t.id);
    return {
      status: 400,
      body: { error: 'Demasiados códigos equivocados: el enlace se anuló. Pide uno nuevo con "¿Olvidaste tu contraseña?".', anulado: true },
    };
  }
  const soloRecuperacion = n >= RECUPERACION.intentosTotp;
  let mensaje = 'Código incorrecto. Revisa que la hora de tu teléfono esté bien.';
  if (soloRecuperacion) {
    mensaje = yaSoloRecuperacion ? 'Código de recuperación incorrecto.' : 'Código incorrecto. Ahora usa uno de tus códigos de recuperación.';
  }
  return { status: 400, body: { error: mensaje, solo_recuperacion: soloRecuperacion } };
}

// POST /api/enlace/usar {token, clave, permiso?} -> define la clave (salvo en
// `verificacion`) y marca el correo como verificado. Tambien libera un bloqueo por
// intentos. En `recuperacion` con MFA exige el permiso de /api/enlace/verificar; si
// se paso con un codigo de recuperacion, borra la app autenticadora.
async function usar(req, token, clave, permiso) {
  const { t, error } = await buscar(req, token);
  if (error) return error;
  const u = t.usuario;

  let quitarMfa = false;
  if (t.tipo === 'recuperacion' && tieneMfa(t)) {
    const p = firmados.verificarDesafio(permiso, 'recuperacion');
    if (!p || p.sub !== u.id || p.enlace !== t.id) {
      return { status: 403, body: { error: 'Primero verifica tu identidad con el código de tu app o uno de recuperación.', factor: true } };
    }
    quitarMfa = p.factor === 'recuperacion';
  }

  const cambios = { email_verificado_en: new Date(), intentos_fallidos: 0, bloqueado_hasta: null };
  if (t.tipo !== 'verificacion') {
    const errorClave = validarClave(clave, { nombre: u.nombre, email: u.email, rut: u.rut });
    if (errorClave) return { status: 400, body: { error: errorClave } };
    cambios.password_hash = await auth.hashClave(clave);
    // Reemplaza una clave existente: cierra las sesiones abiertas con la anterior.
    // (Una invitacion no tiene sesiones previas, y asi el primer login no choca con el corte.)
    if (t.tipo === 'clave' || t.tipo === 'recuperacion') cambios.sesiones_desde = new Date();
  }
  if (!(await tokens.consumir(t.id, u.id, cambios, { quitarMfa }))) return ENLACE_INVALIDO;
  console.log(`Enlace (${t.tipo}) usado por el usuario ${u.id}${quitarMfa ? ' (MFA borrado: paso con un codigo de recuperacion)' : ''}.`);
  const body = { email: u.email };
  // Al entrar tendra que configurar la app: la perdio (codigo de recuperacion) o aun no la tenia.
  if (t.tipo === 'recuperacion') body.configurar_mfa = quitarMfa || (!tieneMfa(t) && MFA_OBLIGATORIO);
  return { status: 200, body };
}

module.exports = {
  limiteAlcanzado, enviarEnlace, solicitarRecuperacion, consultar, verificarFactor, usar, hashToken,
};
