// Interpreta el resultado que n8n informa al terminar una ejecucion.

// data = { ok, duracionMs, error?, resultado: <stdout JSON de cometido-completo.js> }
// Devuelve lo que se guarda: filas, minutos por fila, estado final, el error de la
// ejecucion y `errorGeneral` (el que no es de una fila: va a las filas sin resultado).
function procesarResultado(data) {
  const r = data.resultado || {};
  const filas = Array.isArray(r.filas) ? r.filas : [];
  const duracionMs = Number(data.duracionMs) || null;
  const minPorFila = duracionMs && filas.length ? duracionMs / 60000 / filas.length : null;
  const exitoso = data.ok !== false && filas.length > 0 && filas.every((f) => f.ok);
  const errorGeneral = data.error || r.error || null;
  const errorGlobal = exitoso ? null : (errorGeneral || (filas.find((f) => !f.ok) || {}).error || 'La automatización terminó con errores.');
  return {
    filas,
    minPorFila,
    duracionMs,
    estado: exitoso ? 'terminada' : 'con_errores',
    error: errorGlobal && errorGlobal.slice(0, 500),
    errorGeneral: errorGeneral && String(errorGeneral).slice(0, 500),
  };
}

module.exports = { procesarResultado };
