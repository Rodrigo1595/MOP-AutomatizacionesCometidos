// Reportes diarios y semanales de los cometidos procesados (EP-07).
// No se guardan: se calculan desde `cometidos` al pedirlos. Los dias y las
// semanas (lunes a domingo) son los de Chile, no los de UTC.
// Si la BD falla, el error sube y el router responde 500.
const cometidos = require('../models/cometido.model');
const { diaChile: diaLocal, sumarDias, lunesDe } = require('./dia-chile');

// Ventana de la lista: 31 dias o 12 semanas hacia atras.
const PERIODOS = {
  diario: { cuantos: 31, dias: 1 },
  semanal: { cuantos: 12, dias: 7 },
};

// Clave del periodo: el dia, o el lunes de su semana.
const claveDe = (dia, periodo) => (periodo === 'semanal' ? lunesDe(dia) : dia);

// "aaaa-mm-dd" que exista en el calendario (rechaza 2026-02-30).
function esDiaValido(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return sumarDias(s, 0) === s;
}

const EXITOSOS = ['en_firma', 'firmado'];
const CON_PROBLEMAS = ['excepcion', 'rechazado', 'en_revision'];

// Totales de un grupo de cometidos.
function resumir(lista) {
  const conTiempo = lista.filter((c) => c.min_total != null);
  const conMonto = lista.filter((c) => c.monto_clp != null);
  return {
    total: lista.length,
    exitosos: lista.filter((c) => EXITOSOS.includes(c.estado)).length,
    en_proceso: lista.filter((c) => c.estado === 'en_proceso').length,
    con_problemas: lista.filter((c) => CON_PROBLEMAS.includes(c.estado)).length,
    min_promedio: conTiempo.length ? conTiempo.reduce((s, c) => s + c.min_total, 0) / conTiempo.length : null,
    monto_total: conMonto.reduce((s, c) => s + c.monto_clp, 0),
  };
}

// Agrupa cometidos ({ creado_en: Date, estado, min_total, monto_clp }) por dia o
// semana. Solo aparecen los periodos con cometidos, el mas reciente primero.
// `desde` ("aaaa-mm-dd", ya como clave) descarta los periodos anteriores.
function agrupar(lista, periodo, desde) {
  const grupos = new Map();
  for (const c of lista) {
    const clave = claveDe(diaLocal(c.creado_en), periodo);
    if (desde && clave < desde) continue;
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push(c);
  }
  return [...grupos.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([clave, grupo]) => ({
      clave,
      desde: clave,
      hasta: sumarDias(clave, PERIODOS[periodo].dias - 1),
      ...resumir(grupo),
    }));
}

async function listar(periodo, ahora = new Date(), ambiente = 'produccion') {
  const { cuantos, dias } = PERIODOS[periodo];
  const desde = sumarDias(claveDe(diaLocal(ahora), periodo), -(cuantos - 1) * dias);
  // Un dia de margen: el dia de Chile empieza hasta 4 h despues que el de UTC.
  const filas = await cometidos.ultimosDias(cuantos * dias + 1, ambiente);
  return { periodo, ambiente, desde, filas: agrupar(filas, periodo, desde) };
}

// Cometidos de un dia o semana, con su historial de etapas y operaciones.
// `clave` es un dia valido; en semanal se lleva al lunes de su semana.
async function detalle(periodo, clave, ambiente = 'produccion') {
  const inicio = claveDe(clave, periodo);
  return { periodo, ...(await entre(inicio, sumarDias(inicio, PERIODOS[periodo].dias - 1), ambiente)) };
}

// Lo mismo para los dias [desde, hasta] que cumplan `incluirDia` (p. ej. solo
// habiles): lo usa el correo del reporte, que no calza con una semana lunes-domingo.
async function entre(inicio, fin, ambiente = 'produccion', incluirDia = () => true) {
  // Se trae con un dia de margen a cada lado (diferencia con UTC) y se filtra por el dia de Chile.
  const filas = await cometidos.conHistorialEntre(
    new Date(`${sumarDias(inicio, -1)}T00:00:00Z`),
    new Date(`${sumarDias(fin, 2)}T00:00:00Z`),
    ambiente,
  );
  const delPeriodo = filas.filter((c) => {
    const dia = diaLocal(c.creado_en);
    return dia >= inicio && dia <= fin && incluirDia(dia);
  });
  return {
    ambiente,
    clave: inicio,
    desde: inicio,
    hasta: fin,
    resumen: resumir(delPeriodo),
    cometidos: delPeriodo.map((c) => ({
      ...c,
      creado_en: c.creado_en.toISOString(),
      estados_proceso: c.estados_proceso.map((e) => ({ ...e, creado_en: e.creado_en.toISOString() })),
      operaciones: c.operaciones.map((o) => ({ ...o, creado_en: o.creado_en.toISOString() })),
    })),
  };
}

module.exports = { PERIODOS, esDiaValido, agrupar, listar, detalle, entre, _internos: { diaLocal, lunesDe, sumarDias } };
