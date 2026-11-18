// Reglas del maestro de parametros (sin req/res).
//  - nombre: 1-100 caracteres, valor: hasta 1000 (vacio = NULL); sin caracteres
//    de control ni saltos de linea.
//  - Hasta MAX_PROFUNDIDAD niveles.
//  - Los parametros con `clave` los lee el sistema: solo se edita su valor, y
//    algunos tienen un formato propio (VALIDADORES).

const NOMBRE_MAX = 100;
const VALOR_MAX = 1000;
const MAX_PROFUNDIDAD = 10;
const CONTROL = /[\u0000-\u001f\u007f]/;
const MAX_DESTINATARIOS = 20;
const CORREO = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

// Correos separados por coma (o punto y coma): se guardan en minuscula, sin
// repetir y separados por ", ".
function validarDestinatarios(valor) {
  if (!valor) return { valor: null };
  const lista = [...new Set(valor.split(/[,;]/).map((c) => c.trim().toLowerCase()).filter(Boolean))];
  const malo = lista.find((c) => !CORREO.test(c));
  if (malo) return { error: `"${malo}" no es un correo válido. Separa los correos con comas.` };
  if (lista.length > MAX_DESTINATARIOS) return { error: `Máximo ${MAX_DESTINATARIOS} destinatarios.` };
  return { valor: lista.join(', ') || null };
}

const VALIDADORES = {
  'reporte_semanal.destinatarios': validarDestinatarios,
};

function texto(v, max, campo, obligatorio) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string' && typeof v !== 'number') return { error: `${campo}: valor inválido.` };
  const s = String(v).trim();
  if (obligatorio && !s) return { error: `${campo} es obligatorio.` };
  if (s.length > max) return { error: `${campo}: máximo ${max} caracteres.` };
  if (CONTROL.test(s)) return { error: `${campo}: no puede tener saltos de línea ni caracteres de control.` };
  return { valor: s };
}

// data = { nombre?, valor? } del body. `actual` = parametro existente (al editar).
// Devuelve { campos } o { error }.
function validar(data, actual = null) {
  if (!data || typeof data !== 'object') return { error: 'Solicitud inválida.' };
  const campos = {};

  if (!actual || data.nombre !== undefined) {
    const n = texto(data.nombre, NOMBRE_MAX, 'El nombre', true);
    if (n.error) return n;
    if (actual && actual.clave && n.valor !== actual.nombre) {
      return { error: 'Este parámetro lo usa el sistema: solo se puede cambiar su valor.' };
    }
    if (!actual || n.valor !== actual.nombre) campos.nombre = n.valor;
  }

  if (!actual || data.valor !== undefined) {
    const v = texto(data.valor, VALOR_MAX, 'El valor', false);
    if (v.error) return v;
    let valor = v.valor || null;
    const validador = actual && actual.clave && VALIDADORES[actual.clave];
    if (validador) {
      const r = validador(valor);
      if (r.error) return r;
      valor = r.valor;
    }
    campos.valor = valor;
  }
  return { campos };
}

// Id del padre desde el body o la query: null = raiz. undefined si es invalido.
function idPadre(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

module.exports = { validar, idPadre, validarDestinatarios, MAX_PROFUNDIDAD };
