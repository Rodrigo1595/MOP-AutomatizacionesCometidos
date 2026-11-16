/**
 * Requisitos de contraseña que se muestran mientras se escribe (página para
 * definir la clave con el enlace del correo). Mismas reglas que
 * backend/src/services/password-policy.js (largo, datos del usuario, repetición).
 * El backend vuelve a validar todo; esto solo avisa antes de enviar. La lista de
 * contraseñas filtradas y las palabras del sistema se revisan SOLO en el servidor:
 * no se publican en este archivo.
 */
const CLAVE_MIN = 12;
const CLAVE_MAX = 64;
const CLAVE_MIN_DISTINTOS = 5;

// Minúsculas, sin tildes y solo letras/dígitos (igual que password-policy.js).
function simplificarTexto(texto) {
  return String(texto ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

// Partes del nombre, correo y RUT que la contraseña no puede contener.
function palabrasDelUsuario({ nombre, email, rut }) {
  const local = String(email || "").split("@")[0];
  const partes = [...String(nombre || "").split(/\s+/), ...local.split(/[._+-]/), local];
  const rutCuerpo = String(rut || "").replace(/[^\dkK]/g, "").slice(0, -1);
  return [...partes.map(simplificarTexto).filter((p) => p.length >= 4), ...(rutCuerpo.length >= 7 ? [rutCuerpo] : [])];
}

// [{ texto, ok }] para el checklist (textos genéricos a propósito).
function reglasDeClave(clave, usuario) {
  const c = String(clave).normalize("NFKC");
  const largo = [...c].length;
  const simple = simplificarTexto(c);
  return [
    { texto: `Entre ${CLAVE_MIN} y ${CLAVE_MAX} caracteres`, ok: largo >= CLAVE_MIN && largo <= CLAVE_MAX },
    { texto: "No es repetitiva", ok: new Set(c.toLowerCase()).size >= CLAVE_MIN_DISTINTOS },
    { texto: "No incluye tu nombre ni tu correo", ok: !palabrasDelUsuario(usuario).some((p) => simple.includes(p)) },
  ];
}
