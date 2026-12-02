// Fechas de calendario en hora de Chile ("aaaa-mm-dd"). Los reportes cuentan los
// dias de Chile, no los de UTC: algo procesado a las 23:00 cae ese dia.
const ZONA = 'America/Santiago';
const DIA_MS = 86400000;

const formatoDia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' });

// Instante -> "aaaa-mm-dd" del dia en Chile.
const diaChile = (fecha = new Date()) => formatoDia.format(fecha);

// Aritmetica sobre "aaaa-mm-dd" (sin zona: solo fechas de calendario).
function sumarDias(dia, n) {
  const [a, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d) + n * DIA_MS).toISOString().slice(0, 10);
}

function lunesDe(dia) {
  const [a, m, d] = dia.split('-').map(Number);
  const dow = (new Date(Date.UTC(a, m - 1, d)).getUTCDay() + 6) % 7; // 0 = lunes
  return sumarDias(dia, -dow);
}

// Lunes a viernes (los reportes que se envian por correo cuentan solo dias habiles).
function esHabil(dia) {
  const [a, m, d] = dia.split('-').map(Number);
  const dow = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return dow >= 1 && dow <= 5;
}

module.exports = { diaChile, sumarDias, lunesDe, esHabil };
