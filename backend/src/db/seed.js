// Historial de ejemplo para que el dashboard tenga contexto: las ejecuciones
// reales de n8n se suman a esto y se distinguen por la columna `origen`.
const prisma = require('./prisma');

// RNG determinista (mulberry32): el historial de ejemplo es el mismo en cada
// base nueva, y asi los KPIs de ejemplo son reproducibles.
function seededRandom(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TIPOS_EXCEPCION = [
  'Datos del funcionario no coinciden (RRHH)',
  'Centro de costo inválido (SSD)',
  'Monto excede tope de viático',
  'Error de firma digital (Firmador)',
  'Fechas de comisión inconsistentes',
];

async function sembrarEjemplo() {
  if ((await prisma.cometido.count({ where: { origen: 'ejemplo' } })) > 0) return;

  const rnd = seededRandom(20261013);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const unidades = ['Vialidad', 'Obras Hidráulicas', 'Arquitectura', 'Gabinete Ministro', 'Aeropuertos', 'Finanzas'];
  const nombres = ['Juan Pérez', 'María González', 'Pedro Soto', 'Valentina Muñoz', 'Diego Contreras', 'Francisca Núñez', 'Camila Rojas', 'Andrés Vidal'];
  const now = Date.now();
  const filas = [];

  for (let i = 0; i < 320; i++) {
    // Mas actividad reciente: rnd^1.4 sesga hacia 0 dias de antiguedad.
    const dias = Math.floor(Math.pow(rnd(), 1.4) * 180);
    const r = rnd();
    let estado = 'firmado';
    if (dias < 4 && r < 0.6) estado = 'en_proceso';
    else if (r > 0.97) estado = 'rechazado';
    else if (r > 0.88) estado = 'excepcion';
    else if (r > 0.82) estado = 'en_revision';

    const rrhh = 2 + rnd() * 4, ssd = 3 + rnd() * 6, firma = 1 + rnd() * 3;
    // Mismo orden de llamadas a rnd() que siempre: cambiarlo cambia todo el historial.
    filas.push({
      origen: 'ejemplo',
      fecha: new Date(now - dias * 86400000 - rnd() * 86400000),
      solicitante: pick(nombres), unidad: pick(unidades), numero_cometido: String(1000 + i), estado,
      monto: Math.round(40 + rnd() * 460) * 1000,
      min_rrhh: rrhh, min_ssd: ssd, min_firma: firma, min_total: rrhh + ssd + firma,
      excepcion: estado === 'excepcion' || estado === 'rechazado' ? pick(TIPOS_EXCEPCION) : null,
    });
  }
  await prisma.cometido.createMany({ data: filas });
  console.log('BD: historial de ejemplo sembrado (320 cometidos).');
}

module.exports = { sembrarEjemplo };
