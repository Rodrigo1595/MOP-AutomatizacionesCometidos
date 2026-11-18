// Interpreta el resultado que n8n informa al terminar una ejecucion.
const { operacionesDeFila } = require('./operaciones-rpa');
const { diaChile } = require('./dia-chile');

// data = { ok, duracionMs, error?, resultado: <stdout JSON de cometido-completo.js> }
// Devuelve lo que se guarda: filas (cada una con sus `operaciones` por sistema),
// minutos por fila, estado final, el error de la ejecucion, `errorGeneral` (el que
// no es de una fila: va a las filas sin resultado) y `fechaReporte`, el dia de
// Chile del reporte diario al que van las operaciones.
function procesarResultado(data, ahora = new Date()) {
  const r = data.resultado || {};
  // Sin filtrar: el modelo empareja cada resultado con su fila por posicion.
  const filas = (Array.isArray(r.filas) ? r.filas : [])
    .map((f) => (f && typeof f === 'object' ? { ...f, operaciones: operacionesDeFila(f) } : f));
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
    fechaReporte: diaChile(ahora),
  };
}

module.exports = { procesarResultado };
