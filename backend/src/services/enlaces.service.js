// Enlaces de un solo uso enviados por correo (EP-04, verificacion de correo).
// El administrador ya no escribe la clave de nadie: crea la cuenta y el sistema
// manda un enlace al correo; quien lo abre define su clave, y eso prueba que el
// correo es suyo (email_verificado_en). Tres tipos, segun el estado de la cuenta:
//   invitacion   -> cuenta nueva, sin clave: define su clave.
//   verificacion -> el admin le cambio el correo: solo confirma el correo nuevo.
//   clave        -> cuenta ya verificada: define una clave nueva (la anterior
//                   sigue sirviendo hasta que use el enlace).
//
// El token (32 bytes al azar) solo viaja en el correo, en el fragmento (#) del
// enlace: el navegador no lo manda al servidor ni a Cloudflare al abrir la pagina,
// ni aparece en el Referer. En la BD se guarda su SHA-256.
const crypto = require('crypto');
const tokens = require('../models/token-correo.model');
const correo = require('./correo.service');
const auth = require('./auth.service');
const { validarClave } = require('./password-policy');
const { APP_URL, ENLACE_VIGENCIA_HORAS, MAX_ENLACES_POR_HORA } = require('../config');

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const RUTA_PAGINA = '/features/auth/definir-clave.html';

const ENLACE_INVALIDO = { status: 400, body: { error: 'El enlace no es válido, ya se usó o venció. Pide uno nuevo al administrador.' } };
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
};

function escaparHtml(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function armarCorreo(tipo, nombre, enlace) {
  const t = TEXTOS[tipo];
  const vigencia = `El enlace sirve una sola vez y vence en ${ENLACE_VIGENCIA_HORAS} horas.`;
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

// `usuario` = { id, nombre, email, activo, tiene_clave, verificado } (usuarios.paraEnlace).
// Devuelve { status, body } listo para responder.
async function enviarEnlace(usuario, creadoPor) {
  if (!usuario.activo) return { status: 400, body: { error: 'El usuario está desactivado: actívalo antes de enviarle un enlace.' } };
  if (!correo.configurado()) return { status: 503, body: { error: 'El envío de correos no está configurado en el servidor.' } };
  if (await limiteAlcanzado()) return LIMITE;

  const tipo = tipoPara(usuario);
  const token = crypto.randomBytes(32).toString('base64url');
  await tokens.reemplazar({
    usuario_id: usuario.id, tipo, hash: hashToken(token), email: usuario.email, creado_por: creadoPor ?? null,
    expira_en: new Date(Date.now() + ENLACE_VIGENCIA_HORAS * 60 * 60 * 1000),
  });

  const { asunto, texto, html } = armarCorreo(tipo, usuario.nombre, `${APP_URL}${RUTA_PAGINA}#t=${token}`);
  try {
    await correo.enviar({ para: usuario.email, asunto, texto, html });
  } catch (err) {
    console.error(`Correo: no se pudo enviar el enlace (${tipo}) al usuario ${usuario.id}: ${err.message}`);
    return { status: 502, body: { error: 'No se pudo enviar el correo. Intenta de nuevo con "Enviar enlace".' } };
  }
  return { status: 200, body: { enviado: true, tipo } };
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

// POST /api/enlace/consultar {token} -> { tipo, nombre, email }: la pagina muestra
// para quien es el enlace y si debe pedir una clave.
async function consultar(req, token) {
  const { t, error } = await buscar(req, token);
  if (error) return error;
  return { status: 200, body: { tipo: t.tipo, nombre: t.usuario.nombre, email: t.usuario.email } };
}

// POST /api/enlace/usar {token, clave} -> define la clave (salvo en `verificacion`)
// y marca el correo como verificado. Tambien libera un bloqueo por intentos.
async function usar(req, token, clave) {
  const { t, error } = await buscar(req, token);
  if (error) return error;
  const u = t.usuario;

  const cambios = { email_verificado_en: new Date(), intentos_fallidos: 0, bloqueado_hasta: null };
  if (t.tipo !== 'verificacion') {
    const errorClave = validarClave(clave, { nombre: u.nombre, email: u.email, rut: u.rut });
    if (errorClave) return { status: 400, body: { error: errorClave } };
    cambios.password_hash = await auth.hashClave(clave);
    // Reemplaza una clave existente: cierra las sesiones abiertas con la anterior.
    // (Una invitacion no tiene sesiones previas, y asi el primer login no choca con el corte.)
    if (t.tipo === 'clave') cambios.sesiones_desde = new Date();
  }
  if (!(await tokens.consumir(t.id, u.id, cambios))) return ENLACE_INVALIDO;
  console.log(`Enlace (${t.tipo}) usado por el usuario ${u.id}.`);
  return { status: 200, body: { email: u.email } };
}

module.exports = { limiteAlcanzado, enviarEnlace, consultar, usar, hashToken };
