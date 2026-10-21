// Politica de contrasenas (OWASP ASVS / NIST 800-63B). Es la validacion que
// manda: el frontend repite solo el largo para avisar antes de enviar.
//
// - Largo: 12 a 64 caracteres (se cuentan caracteres Unicode, no bytes).
//   Se acepta cualquier caracter imprimible, espacios y tildes incluidos, y no
//   se exigen mayusculas/numeros/simbolos: una frase larga es mas segura.
// - bcrypt solo usa los primeros 72 bytes: una clave con muchos caracteres
//   multibyte (emoji, etc.) que pase de eso se rechaza en vez de truncarse.
// - Lista de bloqueo: contrasenas filtradas reales de 12+ caracteres
//   (data/claves-comunes.txt, de SecLists: xato-net top 1M + NCSC top 100k).
// - Tampoco puede contener el nombre, el correo o el RUT del usuario, ni el
//   nombre de la plataforma, ni ser un patron repetido ("abcabcabcabc").
// - Sin rotacion obligatoria: solo se cambia ante sospecha de filtracion.
const fs = require('fs');
const path = require('path');

const MIN = 12;
const MAX = 64;
const MAX_BYTES_BCRYPT = 72;
const MIN_DISTINTOS = 5;
// Mensaje generico para las reglas que solo se revisan en el servidor (lista de
// filtradas y palabras del sistema): no se le dice a quien la escribe cual fallo.
const NO_SEGURA = 'Esta contraseña no es segura. Elige otra (una frase de varias palabras funciona bien).';
const PALABRAS_PLATAFORMA = ['mop', 'cometido', 'simplecometidos', 'duoc', 'obraspublicas', 'ministerio', 'viatico'];

const COMUNES = new Set(
  fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'claves-comunes.txt'), 'utf8').split(/\r?\n/).filter(Boolean)
);

// Misma forma Unicode al guardar y al comparar en el login: "é" escrito como
// un caracter o como "e" + tilde combinada produce el mismo hash.
function normalizar(clave) {
  return String(clave ?? '').normalize('NFKC');
}

// Minusculas, sin tildes y solo letras/digitos, para comparar "contiene a".
function simplificar(texto) {
  return String(texto ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

// Palabras del propio usuario que no pueden aparecer en su clave.
function palabrasDelUsuario({ nombre, email, rut } = {}) {
  const local = String(email || '').split('@')[0];
  const partes = [...String(nombre || '').split(/\s+/), ...local.split(/[._+-]/), local];
  const rutCuerpo = String(rut || '').replace(/[^\dkK]/g, '').slice(0, -1);
  return [...partes.map(simplificar).filter((p) => p.length >= 4), ...(rutCuerpo.length >= 7 ? [rutCuerpo] : [])];
}

// Devuelve un mensaje de error para el usuario, o null si la clave cumple.
// `usuario` = { nombre, email, rut } (opcional; el script de hash no lo tiene).
function validarClave(clave, usuario) {
  const c = normalizar(clave);
  const largo = [...c].length;
  if (largo < MIN || largo > MAX) return `La contraseña debe tener entre ${MIN} y ${MAX} caracteres.`;
  if (Buffer.byteLength(c, 'utf8') > MAX_BYTES_BCRYPT) {
    return 'La contraseña usa demasiados caracteres especiales (emoji, etc.); acórtala o usa letras comunes.';
  }
  if (/\p{Cc}/u.test(c)) return 'La contraseña tiene caracteres no permitidos.';
  if (new Set(c.toLowerCase()).size < MIN_DISTINTOS) return 'La contraseña es demasiado repetitiva.';

  const minus = c.toLowerCase();
  if (COMUNES.has(minus) || COMUNES.has(minus.replace(/\s+/g, ''))) {
    return NO_SEGURA;
  }
  const simple = simplificar(c);
  if (PALABRAS_PLATAFORMA.some((p) => simple.includes(p))) {
    return NO_SEGURA;
  }
  if (palabrasDelUsuario(usuario).some((p) => simple.includes(p))) {
    return 'La contraseña no puede incluir datos del usuario.';
  }
  return null;
}

module.exports = { MIN, MAX, normalizar, validarClave };
