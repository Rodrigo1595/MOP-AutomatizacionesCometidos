// RUT chileno: se guarda como "12345678-K" (sin puntos) y se valida el digito
// verificador (modulo 11). Lo usan el mantenedor de usuarios y la carga de cometidos.
function normalizarRut(valor) {
  const limpio = String(valor).replace(/[.\s-]/g, '').toUpperCase();
  if (!/^\d{7,8}[\dK]$/.test(limpio)) return null;
  const cuerpo = limpio.slice(0, -1);
  let suma = 0, factor = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const dv = 11 - (suma % 11);
  const esperado = dv === 11 ? '0' : dv === 10 ? 'K' : String(dv);
  return limpio.slice(-1) === esperado ? `${cuerpo}-${esperado}` : null;
}

module.exports = { normalizarRut };
