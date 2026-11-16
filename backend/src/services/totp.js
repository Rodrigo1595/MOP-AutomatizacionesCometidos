// TOTP (RFC 6238) con `crypto`, sin librerias: HMAC-SHA1, 6 digitos, pasos de 30 s.
// Es lo que entienden todas las apps autenticadoras (Google/Microsoft Authenticator,
// Authy, 1Password...). Tambien base32 (RFC 4648), el formato del secreto en el QR.
const crypto = require('crypto');

const PASO_S = 30;
const DIGITOS = 6;
// Pasos de tolerancia hacia cada lado, por desfase de reloj entre el telefono y el servidor.
const VENTANA = 1;
const BYTES_SECRETO = 20; // 160 bits, lo que recomienda el RFC 4226 para SHA-1
const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32(buf) {
  let bits = 0; let valor = 0; let salida = '';
  for (const byte of buf) {
    valor = (valor << 8) | byte; bits += 8;
    while (bits >= 5) { salida += ALFABETO[(valor >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) salida += ALFABETO[(valor << (5 - bits)) & 31];
  return salida;
}

// Acepta minusculas, espacios y el relleno "=". Devuelve null si trae otro caracter.
function desdeBase32(texto) {
  const limpio = String(texto).toUpperCase().replace(/[\s=]/g, '');
  let bits = 0; let valor = 0; const bytes = [];
  for (const c of limpio) {
    const i = ALFABETO.indexOf(c);
    if (i === -1) return null;
    valor = (valor << 5) | i; bits += 5;
    if (bits >= 8) { bytes.push((valor >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(bytes);
}

function generarSecreto() {
  return crypto.randomBytes(BYTES_SECRETO);
}

const pasoActual = (ahoraMs = Date.now()) => Math.floor(ahoraMs / 1000 / PASO_S);

// Codigo de `digitos` para un paso (contador) dado: HOTP del RFC 4226.
function codigo(secreto, paso, digitos = DIGITOS) {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(paso));
  const hmac = crypto.createHmac('sha1', secreto).update(contador).digest();
  const off = hmac[hmac.length - 1] & 0x0f;
  const binario = hmac.readUInt32BE(off) & 0x7fffffff;
  return String(binario % 10 ** digitos).padStart(digitos, '0');
}

// Devuelve el paso que calza (para impedir reutilizarlo) o null. Compara en tiempo
// constante y revisa toda la ventana aunque ya haya encontrado el codigo.
function verificar(secreto, entrada, ahoraMs = Date.now()) {
  const c = String(entrada ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const actual = pasoActual(ahoraMs);
  let encontrado = null;
  for (let d = -VENTANA; d <= VENTANA; d++) {
    const esperado = Buffer.from(codigo(secreto, actual + d));
    if (crypto.timingSafeEqual(esperado, Buffer.from(c)) && encontrado === null) encontrado = actual + d;
  }
  return encontrado;
}

// URI que va en el QR (formato de Google Authenticator, que entienden todas las apps).
function uriOtpauth(cuenta, secreto, emisor = 'Simple Cometidos') {
  const etiqueta = encodeURIComponent(`${emisor}:${cuenta}`);
  const params = new URLSearchParams({ secret: base32(secreto), issuer: emisor, algorithm: 'SHA1', digits: String(DIGITOS), period: String(PASO_S) });
  return `otpauth://totp/${etiqueta}?${params}`;
}

module.exports = { PASO_S, base32, desdeBase32, generarSecreto, pasoActual, codigo, verificar, uriOtpauth };
