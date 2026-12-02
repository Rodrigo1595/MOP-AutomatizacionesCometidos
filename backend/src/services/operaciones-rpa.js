// Traduce el resultado de una fila del RPA (cometido-completo.js) a operaciones
// por sistema para log_operaciones: las que se completaron (EXITOSO) y, si la
// fila fallo, la que fallo (ERROR). Las que no se alcanzaron no se registran.
//
// El RPA recorre cuatro fases en orden: RRHH (ingresar datos) -> SSD (grabar el
// documento) -> RRHH (grabar el cometido con el N° de proceso e imprimir el PDF)
// -> Firmador (crear el flujo). Una fila que falla informa lo que alcanzo a crear
// (numeroProceso, numeroCometido) y `pasos` ("SSD: login", "Firmador: ...").
// Con `pasos` se sabe exacto en que fase se corto; sin ellos (resultados de antes
// de 2026-11-18) se deduce de los numeros y del prefijo del error.

const DETALLE_MAX = 300;

function operacionesDeFila(r) {
  const pasos = Array.isArray(r.pasos) ? r.pasos.map(String) : null;
  const error = String(r.error || 'Error no especificado');
  const llego = (prefijo) => (pasos ? pasos.some((p) => p.startsWith(prefijo)) : error.startsWith(prefijo));
  const monto = Number.isSafeInteger(r.monto) && r.monto > 0 ? `; monto calculado $${r.monto.toLocaleString('es-CL')}` : '';

  const fases = [
    {
      sistema: 'RRHH',
      hecha: r.ok || !!r.numeroProceso || llego('SSD:'),
      detalle: `Datos del cometido ingresados${monto}.`,
    },
    {
      sistema: 'SSD',
      hecha: r.ok || !!r.numeroProceso,
      detalle: `Documento grabado, N° de proceso ${r.numeroProceso}.`,
    },
    {
      sistema: 'RRHH',
      hecha: r.ok || llego('Firmador:') || (!pasos && !!r.numeroCometido),
      detalle: `Cometido grabado, N° ${r.numeroCometido}.`,
    },
    {
      sistema: 'FIRMADOR',
      hecha: !!r.ok,
      detalle: r.numeroExpediente ? `Flujo de firma creado, expediente N° ${r.numeroExpediente}.` : 'Flujo de firma creado.',
    },
  ];

  const ops = [];
  for (const f of fases) {
    if (f.hecha) {
      ops.push({ sistema: f.sistema, resultado: 'EXITOSO', detalle: f.detalle });
    } else {
      ops.push({ sistema: f.sistema, resultado: 'ERROR', detalle: error.slice(0, DETALLE_MAX) });
      break;
    }
  }
  return ops;
}

module.exports = { operacionesDeFila };
