// Interpreta el resultado que n8n informa al terminar una ejecucion.
const { operacionesDeFila } = require('./operaciones-rpa');
const { diaChile } = require('./dia-chile');

// data = { ok, duracionMs, error?, resultado: <stdout JSON de cometido-completo.js> }
// `duracionMs` de n8n no se usa: la duracion la mide el backend al guardar
// (ejecucion.model.guardarResultado), porque la del workflow llegaba en 0-2 ms.
// Devuelve lo que se guarda: filas (cada una con sus `operaciones` por sistema),
// estado final, el error de la ejecucion, `errorGeneral` (el que
// no es de una fila: va a las filas sin resultado) y `fechaReporte`, el dia de
// Chile del reporte diario al que van las operaciones.
function procesarResultado(data, ahora = new Date()) {
  const r = data.resultado || {};
  // Sin filtrar: el modelo empareja cada resultado con su fila por posicion.
  const filas = (Array.isArray(r.filas) ? r.filas : [])
    .map((f) => (f && typeof f === 'object' ? { ...f, operaciones: operacionesDeFila(f) } : f));
  const exitoso = data.ok !== false && filas.length > 0 && filas.every((f) => f.ok);
  const errorGeneral = data.error || r.error || null;
  const errorGlobal = exitoso ? null : (errorGeneral || (filas.find((f) => !f.ok) || {}).error || 'La automatización terminó con errores.');
  return {
    filas,
    estado: exitoso ? 'terminada' : 'con_errores',
    error: errorGlobal && errorGlobal.slice(0, 500),
    errorGeneral: errorGeneral && String(errorGeneral).slice(0, 500),
    fechaReporte: diaChile(ahora),
  };
}

module.exports = { procesarResultado };
