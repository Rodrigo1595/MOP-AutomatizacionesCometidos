// Cifrado del secreto TOTP y HMAC de los codigos de recuperacion, con claves
// derivadas (HKDF) de MFA_ENC_KEY (32 bytes en hex, solo en el .env del servidor).
// Asi un pg_dump (backups en R2) no sirve para generar codigos ni para usar un
// codigo de recuperacion. Sin MFA_ENC_KEY valida el MFA queda deshabilitado y,
// si es obligatorio, el login falla cerrado (ver auth.service).
const crypto = require('crypto');

const CLAVE_RE = /^[0-9a-fA-F]{64}$/;
const CLAVE = CLAVE_RE.test(process.env.MFA_ENC_KEY || '') ? Buffer.from(process.env.MFA_ENC_KEY, 'hex') : null;
const derivar = (uso) => CLAVE && Buffer.from(crypto.hkdfSync('sha256', CLAVE, Buffer.alloc(0), `simple-cometidos:${uso}`, 32));
const CLAVE_CIFRADO = derivar('totp-secreto');
const CLAVE_HMAC = derivar('codigos-recuperacion');

const VERSION = 'v1';
// Sin 0/O ni 1/I/L: se leen y se escriben a mano sin confundirlos.
const ALFABETO_CODIGOS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CANTIDAD_CODIGOS = 10;

function configurado() {
  return CLAVE !== null;
}

// El id del usuario va como dato autenticado (AAD): un secreto copiado a la fila
// de otro usuario no se descifra.
function cifrar(buf, usuarioId) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', CLAVE_CIFRADO, iv);
  c.setAAD(Buffer.from(`usuario:${usuarioId}`));
  const cifrado = Buffer.concat([c.update(buf), c.final()]);
  return [VERSION, iv, c.getAuthTag(), cifrado].map((x) => (Buffer.isBuffer(x) ? x.toString('base64url') : x)).join('.');
}

// Devuelve el Buffer, o null si el texto esta alterado, es de otro usuario o de otra clave.
function descifrar(texto, usuarioId) {
  try {
    const [version, iv, tag, cifrado] = String(texto).split('.');
    if (version !== VERSION) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', CLAVE_CIFRADO, Buffer.from(iv, 'base64url'));
    d.setAAD(Buffer.from(`usuario:${usuarioId}`));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(cifrado, 'base64url')), d.final()]);
  } catch {
    return null;
  }
}

// Mayusculas, sin guiones ni espacios: "abcde-fghjk" y "ABCDEFGHJK" son el mismo codigo.
const normalizarCodigo = (c) => String(c ?? '').toUpperCase().replace(/[\s-]/g, '');

function hashCodigo(codigo) {
  return crypto.createHmac('sha256', CLAVE_HMAC).update(normalizarCodigo(codigo)).digest('hex');
}

// 10 codigos "XXXXX-XXXXX" (~49 bits cada uno). Sin sesgo: el alfabeto tiene 31
// caracteres y se descartan los bytes que no caben en un multiplo de 31.
function generarCodigos() {
  const codigos = [];
  while (codigos.length < CANTIDAD_CODIGOS) {
    let c = '';
    while (c.length < 10) {
      const b = crypto.randomBytes(1)[0];
      if (b < 248) c += ALFABETO_CODIGOS[b % 31];
    }
    codigos.push(`${c.slice(0, 5)}-${c.slice(5)}`);
  }
  return codigos;
}

const pareceCodigoRecuperacion = (c) => /^[A-Z0-9]{10}$/.test(normalizarCodigo(c));

module.exports = { configurado, cifrar, descifrar, hashCodigo, generarCodigos, pareceCodigoRecuperacion };
