// Validacion de la carga de cometidos (plantilla oficial, ver data/catalogos.json).
// Es la validacion que manda: el frontend solo lee el .xlsx y manda las celdas
// tal cual ({ encabezados, filas }); aqui se mapean columnas, se aplican listas
// permitidas y se arma el JSON limpio que recibe n8n/RPA.
//
// Defensas (OWASP): todo texto pasa por una lista permitida de caracteres,
// se rechazan formulas (= + - @ al inicio, CWE-1236), ';' y saltos de linea
// (el RPA tipea estos valores en RRHH/SSD), y los campos de catalogo se comparan
// contra valores conocidos. Nada de esto se concatena en SQL (siempre $1, $2...).
//
// Reglas confirmadas con el cliente (2026-10-21):
// - La sigla de la camioneta (segmento 1) va siempre, tambien con Particular y Bus.
// - Segmento 2: numero (dia del mes) y luego persona(s); '/' une personas del
//   mismo dia y ',' separa un dia del siguiente. Ej. "DIA 6 J.PEREZ, 7 M.SOTO/A.ROJAS".
// - "Dias cometido" = cantidad de dias listados en el segmento 2.
const catalogo = require('../../data/catalogos.json');
const { normalizarRut } = require('./rut');

const LIM = catalogo.limites;
const MAX_ERRORES = 100;
const DIA_MS = 24 * 60 * 60 * 1000;

// Minusculas, sin tildes ni espacios repetidos: para comparar encabezados y catalogos.
function simplificar(texto) {
  return String(texto ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const COLUMNAS = catalogo.columnas.map((c) => ({ ...c, simple: simplificar(c.titulo) }));
const indice = (lista, campo = 'nombre') => new Map(lista.map((x) => [simplificar(x[campo]), x]));
const MOVILIZACION = indice(catalogo.tiposMovilizacion);
const REGIONES = indice(catalogo.regiones);
const ORIGENES = indice([...catalogo.regiones, ...catalogo.origenesExtra]);
// 'descripcion' y no 'numero': con el catalogo real completo el numero de
// decreto se repite entre resoluciones distintas (ver catalogos.json), asi
// que no sirve como clave unica. La descripcion completa si es unica.
const ATRIBUCIONES = indice(catalogo.atribuciones, 'descripcion');
const TD5 = indice(catalogo.td5, 'numero');
const VALOR_DIARIO = catalogo.valorDiarioPorPorcentaje;

// Letras (con tildes/ñ), digitos, espacio y puntuacion basica. '_' solo en Considerando.
const PERMITIDOS = /^[\p{L}\p{N} .,\-\/()°º#:]*$/u;
const PERMITIDOS_CONSIDERANDO = /^[\p{L}\p{N} .,\-\/()°º#:_]*$/u;
const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}]/u;

class ErrorCampo extends Error {}

function texto(valor, { max, obligatorio = true, permitidos = PERMITIDOS }) {
  if (valor !== null && valor !== undefined && typeof valor !== 'string' && typeof valor !== 'number') {
    throw new ErrorCampo('tipo de dato no válido');
  }
  const s = String(valor ?? '').normalize('NFKC').trim();
  if (!s) {
    if (obligatorio) throw new ErrorCampo('es obligatorio');
    return '';
  }
  if (CONTROL.test(s)) throw new ErrorCampo('no puede tener saltos de línea ni caracteres de control');
  if (/^[=+\-@]/.test(s)) throw new ErrorCampo('no puede empezar con = + - @ (se interpreta como fórmula)');
  if (s.includes(';')) throw new ErrorCampo("no puede contener ';'");
  if (!permitidos.test(s)) throw new ErrorCampo('tiene caracteres no permitidos (usa letras, números y . , - / ( ) ° # :)');
  if (max && [...s].length > max) throw new ErrorCampo(`supera los ${max} caracteres`);
  return s;
}

// Numero entero; `quitar` son los adornos aceptados ($, puntos de miles, %).
function entero(valor, { quitar = /[\s]/g } = {}) {
  const s = texto(valor, { max: 20, permitidos: /^[\d\s$.,%]*$/ }).replace(quitar, '');
  if (!/^\d{1,12}$/.test(s)) throw new ErrorCampo(`"${String(valor).slice(0, 20)}" no es un número entero`);
  return Number(s);
}

// Fecha en UTC (sin hora). Acepta dd-mm-aaaa, dd/mm/aaaa y aaaa-mm-dd.
function fecha(valor) {
  const s = texto(valor, { max: 10 });
  let m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
  const [d, mes, a] = m ? [m[1], m[2], m[3]] : ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)) ? [m[3], m[2], m[1]] : []);
  if (!m) throw new ErrorCampo(`"${s}" no tiene formato dd-mm-aaaa`);
  const f = new Date(Date.UTC(Number(a), Number(mes) - 1, Number(d)));
  if (f.getUTCFullYear() !== Number(a) || f.getUTCMonth() !== Number(mes) - 1 || f.getUTCDate() !== Number(d)) {
    throw new ErrorCampo(`"${s}" no es una fecha válida`);
  }
  return f;
}

function formatoFecha(f) {
  const dd = String(f.getUTCDate()).padStart(2, '0');
  const mm = String(f.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${f.getUTCFullYear()}`;
}

function hoyChile() {
  const [a, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date()).split('-');
  return new Date(Date.UTC(Number(a), Number(m) - 1, Number(d)));
}

function deCatalogo(valor, mapa, nombre) {
  const s = texto(valor, { max: 100 });
  const item = mapa.get(simplificar(s));
  if (!item) throw new ErrorCampo(`"${s}" no está en la lista permitida de ${nombre}`);
  return item;
}

// Considerando: "sigla_DIA n persona[/persona], n persona..._razones DS[_razon aparte]".
// Devuelve las fechas de actividad resueltas dentro del rango del cometido.
function diasDelConsiderando(considerando, inicio, termino) {
  const segmentos = considerando.split('_').map((x) => x.trim());
  if (segmentos.length === 4 && !segmentos[3]) segmentos.pop();
  if (segmentos.length < 3 || segmentos.length > 4 || segmentos.slice(0, 3).some((x) => !x)) {
    throw new ErrorCampo("debe tener 3 o 4 partes separadas por '_': sigla_DIA días y personas_razones DS[_razón aparte]");
  }
  const m = /^D[IÍ]AS?\s+(.+)$/iu.exec(segmentos[1]);
  if (!m) throw new ErrorCampo("la 2ª parte debe empezar con 'DIA', ej. 'DIA 6 J.PEREZ, 7 M.SOTO'");

  // Dia del mes -> fechas del rango con ese numero (si hay dos, el dia es ambiguo).
  const porDia = new Map();
  for (let t = inicio.getTime(); t <= termino.getTime(); t += DIA_MS) {
    const f = new Date(t);
    porDia.set(f.getUTCDate(), [...(porDia.get(f.getUTCDate()) || []), f]);
  }

  const vistos = new Set();
  const fechas = [];
  for (const item of m[1].split(',').map((x) => x.trim()).filter(Boolean)) {
    const p = /^(\d{1,2})\s+(.+)$/.exec(item);
    if (!p) throw new ErrorCampo(`"${item}" debe ser 'día persona', ej. '6 J.PEREZ'`);
    const dia = Number(p[1]);
    if (p[2].split('/').some((persona) => !/^\p{L}[\p{L}. ]*$/u.test(persona.trim()))) {
      throw new ErrorCampo(`personas no válidas en "${item}" (solo letras y puntos; '/' entre personas del mismo día)`);
    }
    if (vistos.has(dia)) throw new ErrorCampo(`el día ${dia} aparece más de una vez`);
    vistos.add(dia);
    const candidatas = porDia.get(dia) || [];
    if (candidatas.length === 0) throw new ErrorCampo(`el día ${dia} no está entre Fecha Inicio y Fecha Término`);
    if (candidatas.length > 1) throw new ErrorCampo(`el día ${dia} es ambiguo: el rango incluye más de un mes con ese día`);
    fechas.push(candidatas[0]);
  }
  if (fechas.length === 0) throw new ErrorCampo('no indica ningún día en la 2ª parte');
  return fechas.sort((a, b) => a - b).map(formatoFecha);
}

function validarFila(celdas, nFila, hoy, advertencias) {
  const v = {};
  const errores = [];
  const campo = (clave, fn) => {
    try {
      return fn(v[clave]);
    } catch (err) {
      if (!(err instanceof ErrorCampo)) throw err;
      const titulo = COLUMNAS.find((c) => c.clave === clave).titulo;
      errores.push(`Fila ${nFila}, ${titulo}: ${err.message}.`);
      return undefined;
    }
  };
  COLUMNAS.forEach((c, i) => { v[c.clave] = celdas[i]; });

  const rut = campo('rut', (x) => {
    const r = normalizarRut(texto(x, { max: 12 }));
    if (!r) throw new ErrorCampo(`"${x}" no es un RUT válido (revisa el dígito verificador)`);
    return r;
  });
  const nombre = campo('nombre', (x) => texto(x, { max: LIM.nombre }));
  const inicio = campo('fechaInicio', fecha);
  const termino = campo('fechaTermino', (x) => {
    const f = fecha(x);
    if (inicio && f < inicio) throw new ErrorCampo('no puede ser anterior a Fecha Inicio');
    if (inicio && (f - inicio) / DIA_MS > 366) throw new ErrorCampo('el cometido no puede durar más de un año');
    return f;
  });
  const origen = campo('origen', (x) => deCatalogo(x, ORIGENES, 'orígenes'));
  const destino = campo('destino', (x) => texto(x, { max: LIM.destino }));
  const region = campo('region', (x) => deCatalogo(x, REGIONES, 'regiones'));
  const motivo = campo('motivo', (x) => texto(x, { max: LIM.motivo }));
  const considerando = campo('considerando', (x) =>
    texto(x, { max: LIM.considerando, permitidos: PERMITIDOS_CONSIDERANDO }));
  const diasActividad = considerando && inicio && termino
    ? campo('considerando', () => diasDelConsiderando(considerando, inicio, termino))
    : undefined;
  const dias = campo('dias', (x) => {
    const n = entero(x);
    if (n < 1 || n > LIM.diasMaximo) throw new ErrorCampo(`debe estar entre 1 y ${LIM.diasMaximo}`);
    if (diasActividad && n !== diasActividad.length) {
      throw new ErrorCampo(`dice ${n} pero el Considerando lista ${diasActividad.length} día(s)`);
    }
    return n;
  });
  const porcentaje = campo('porcentaje', (x) => {
    const n = entero(x, { quitar: /[\s%]/g });
    if (!VALOR_DIARIO[n]) throw new ErrorCampo(`${n} no es un porcentaje permitido (${Object.keys(VALOR_DIARIO).join(', ')})`);
    return n;
  });
  const monto = campo('monto', (x) => {
    const n = entero(x, { quitar: /[\s$.,]/g });
    if (dias && porcentaje) {
      const esperado = dias * VALOR_DIARIO[porcentaje];
      if (n !== esperado) {
        throw new ErrorCampo(`${n} no coincide con Días × valor diario al ${porcentaje}% (${dias} × ${VALOR_DIARIO[porcentaje]} = ${esperado})`);
      }
    }
    return n;
  });
  const movilizacion = campo('movilizacion', (x) => deCatalogo(x, MOVILIZACION, 'tipos de movilización'));
  const atribucion = campo('atribucion', (x) => deCatalogo(x, ATRIBUCIONES, 'atribuciones'));
  const td5 = campo('td5', (x) => deCatalogo(x, TD5, 'TD5'));

  if (inicio && inicio < hoy) {
    advertencias.push(`Fila ${nFila}: el cometido empezó antes de hoy (se tramita posterior a su realización).`);
  }
  if (termino && termino > new Date(hoy.getTime() + LIM.aniosFuturo * 366 * DIA_MS)) {
    advertencias.push(`Fila ${nFila}: la Fecha Término está a más de ${LIM.aniosFuturo} año(s).`);
  }
  if (errores.length) return { errores };
  return {
    fila: {
      fila: nFila, rut, nombre,
      fechaInicio: formatoFecha(inicio), fechaTermino: formatoFecha(termino),
      dias, diasActividad, origen, destino, region, motivo, considerando, monto, porcentaje,
      movilizacion, atribucion, td5,
    },
    errores,
  };
}

// data = { encabezados: [..], filas: [[..], ..] } (celdas de la hoja "Cometidos", como las lee SheetJS).
// Devuelve { ok, filas, errores, advertencias }; `filas` (normalizadas) solo si ok.
function validarCarga(data) {
  const errores = [];
  const advertencias = [];
  const resultado = () => ({
    ok: errores.length === 0,
    filas: errores.length === 0 ? filas : [],
    errores: errores.length > MAX_ERRORES ? [...errores.slice(0, MAX_ERRORES), `… y ${errores.length - MAX_ERRORES} error(es) más.`] : errores,
    advertencias: advertencias.slice(0, MAX_ERRORES),
  });
  const filas = [];

  if (!data || typeof data !== 'object' || !Array.isArray(data.encabezados) || !Array.isArray(data.filas)) {
    errores.push('Formato de carga inválido.');
    return resultado();
  }

  // Encabezados: exactamente las columnas de la plantilla, en su orden (se ignoran vacios al final).
  const encabezados = data.encabezados.map((e) => (typeof e === 'string' || typeof e === 'number' ? simplificar(e) : '?'));
  while (encabezados.length && encabezados[encabezados.length - 1] === '') encabezados.pop();
  if (encabezados.length !== COLUMNAS.length || COLUMNAS.some((c, i) => c.simple !== encabezados[i])) {
    errores.push(`Los encabezados no coinciden con la plantilla oficial (${COLUMNAS.map((c) => c.titulo).join(', ')}). Descarga la plantilla y no cambies la fila 1.`);
    return resultado();
  }

  const conDatos = data.filas
    .map((celdas, i) => ({ celdas, nFila: i + 2 }))
    .filter(({ celdas }) => !Array.isArray(celdas) || celdas.some((c) => String(c ?? '').trim() !== ''));
  if (conDatos.length === 0) errores.push('El archivo no tiene filas de datos.');
  if (conDatos.length > LIM.filas) errores.push(`El archivo tiene ${conDatos.length} filas; el máximo es ${LIM.filas}.`);
  if (errores.length) return resultado();

  const hoy = hoyChile();
  for (const { celdas, nFila } of conDatos) {
    if (!Array.isArray(celdas) || celdas.length > COLUMNAS.length + 20) {
      errores.push(`Fila ${nFila}: formato inválido.`);
      continue;
    }
    if (celdas.slice(COLUMNAS.length).some((c) => String(c ?? '').trim() !== '')) {
      errores.push(`Fila ${nFila}: tiene datos fuera de las columnas de la plantilla.`);
      continue;
    }
    const r = validarFila(celdas, nFila, hoy, advertencias);
    errores.push(...r.errores);
    if (r.fila) filas.push(r.fila);
  }

  // Un mismo RUT puede tener varios cometidos, pero no con fechas que se traslapen.
  const porRut = new Map();
  for (const f of filas) porRut.set(f.rut, [...(porRut.get(f.rut) || []), f]);
  for (const lista of porRut.values()) {
    const ordenadas = lista.map((f) => ({ f, ini: fecha(f.fechaInicio), fin: fecha(f.fechaTermino) })).sort((a, b) => a.ini - b.ini);
    for (let i = 1; i < ordenadas.length; i++) {
      if (ordenadas[i].ini <= ordenadas[i - 1].fin) {
        errores.push(`Fila ${ordenadas[i].f.fila}: el RUT ${ordenadas[i].f.rut} ya tiene un cometido que se traslapa (fila ${ordenadas[i - 1].f.fila}).`);
      }
    }
  }
  return resultado();
}

module.exports = { validarCarga, COLUMNAS };
