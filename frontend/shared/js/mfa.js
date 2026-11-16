/**
 * Ayudas del segundo factor (MFA TOTP) compartidas por el login y "Mi cuenta".
 * El QR se dibuja aquí, en el navegador (shared/vendor/qrcode-generator.js): el
 * secreto nunca se manda a un servicio externo. Se usa una imagen (data: URL en
 * un <img>), no HTML insertado.
 */
const MFA_APPS = "Google Authenticator, Microsoft Authenticator o Authy";

// Imagen del QR para la URI otpauth:// que entrega el backend.
function mfaQr(uri) {
  const qr = qrcode(0, "M");
  qr.addData(uri);
  qr.make();
  return qr.createDataURL(5, 4);
}

// "JBSWY3DPEHPK3PXP" -> "JBSW Y3DP EHPK 3PXP" (más fácil de escribir a mano).
function mfaClaveLegible(secreto) {
  return (String(secreto).match(/.{1,4}/g) || []).join(" ");
}

function mfaTextoCodigos(codigos, email) {
  return [
    "Simple Cometidos - códigos de recuperación del segundo factor",
    `Cuenta: ${email}`,
    `Generados: ${new Date().toLocaleString("es-CL")}`,
    "",
    "Cada código sirve UNA sola vez, si no tienes tu teléfono a mano.",
    "Guárdalos en un lugar seguro (no en el mismo teléfono). Al generar nuevos, estos dejan de servir.",
    "",
    ...codigos,
    "",
  ].join("\r\n");
}

function mfaDescargarCodigos(codigos, email) {
  const url = URL.createObjectURL(new Blob([mfaTextoCodigos(codigos, email)], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "codigos-recuperacion-simple-cometidos.txt";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Devuelve true si se copió (el portapapeles puede estar bloqueado).
async function mfaCopiarCodigos(codigos, email) {
  try {
    await navigator.clipboard.writeText(mfaTextoCodigos(codigos, email));
    return true;
  } catch {
    return false;
  }
}

// Solo dígitos, máximo 6 (el input numérico del código TOTP).
function mfaSoloDigitos(valor) {
  return String(valor || "").replace(/\D/g, "").slice(0, 6);
}
