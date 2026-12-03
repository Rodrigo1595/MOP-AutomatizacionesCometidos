// Correo semanal con el reporte de los ultimos 7 dias, contando solo los habiles
// (lunes a viernes, hora de Chile). Uno por semana, no diario, para ahorrar envios
// de Resend: el detalle dia a dia se ve en la pestana Reportes.
//
// Programado (solo produccion): los viernes a las 19:00 (decision del cliente,
// 2026-12-02), con los dias de sabado a viernes, es decir lunes a viernes de esa
// semana. El backend revisa cada hora: desde el viernes 19:00 envia si alguno de
// esos reportes_diarios sigue PENDIENTE, y los marca ENVIADO (o FALLIDO, con el
// error; un FALLIDO se reintenta cada hora solo ese viernes). Asi no se duplica
// aunque el backend se reinicie, y si estaba caido el viernes envia apenas vuelve
// (antes del viernes siguiente). Sin reportes esa semana no se envia nada.
// Un cometido procesado en sabado o domingo no entra en el correo (su dia queda
// PENDIENTE y se ve en la pestana Reportes).
//
// Manual (boton "Enviar reporte ahora", Administrador): de hoy hacia atras 7 dias,
// solo habiles, del ambiente de la sesion. Envia aunque ya se haya enviado y no
// cambia el estado de los reportes_diarios (es para mostrarlo en vivo).
// Destinatarios: parametro `reporte_semanal.destinatarios` del maestro: un subnivel por
// persona (nombre + correo en el valor) y/o correos separados por coma en su propio
// valor. Sin ninguno no se envia.
const reporteDiario = require('../models/reporte-diario.model');
const parametros = require('../models/parametro.model');
const correo = require('./correo.service');
const reportes = require('./reportes.service');
const { diaChile, sumarDias, esHabil } = require('./dia-chile');
const { APP_URL } = require('../config');

const DIA_ENVIO = 5; // viernes (getUTCDay)
const HORA_ENVIO = 19;
// Envio manual: uno por minuto como maximo (cada uno es un correo de Resend).
const ESPERA_MANUAL_MS = 60 * 1000;
const CADA_MS = 60 * 60 * 1000;
const PRIMERA_REVISION_MS = 60 * 1000;
const CLAVE_DESTINATARIOS = 'reporte_semanal.destinatarios';

const horaChile = (fecha) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', hour: 'numeric', hourCycle: 'h23' }).format(fecha));

const diaSemana = (dia) => new Date(`${dia}T00:00:00Z`).getUTCDay();

// Semana que corresponde enviar en `ahora`: { desde (sabado), hasta (viernes), esDiaDeEnvio }.
// `hasta` es el ultimo viernes cuyas 19:00 ya pasaron.
function semanaAEnviar(ahora) {
  const hoy = diaChile(ahora);
  let viernes = sumarDias(hoy, -((diaSemana(hoy) - DIA_ENVIO + 7) % 7));
  const esDiaDeEnvio = hoy === viernes && horaChile(ahora) >= HORA_ENVIO;
  if (hoy === viernes && !esDiaDeEnvio) viernes = sumarDias(viernes, -7);
  return { desde: sumarDias(viernes, -6), hasta: viernes, esDiaDeEnvio };
}

// "aaaa-mm-dd" -> "dd-mm" / "dd-mm-aaaa" / "lun 09-11", armado a mano: toLocaleDateString
// sin año cambia de formato segun la version de ICU de Node.
const ddmm = (dia) => `${dia.slice(8, 10)}-${dia.slice(5, 7)}`;
const ddmmaaaa = (dia) => `${ddmm(dia)}-${dia.slice(0, 4)}`;
const DIAS_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const conDiaSemana = (dia) => `${DIAS_SEMANA[new Date(`${dia}T00:00:00Z`).getUTCDay()]} ${ddmm(dia)}`;
const fmtMonto = (n) => `$${Number(n || 0).toLocaleString('es-CL')}`;
const escapar = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Arma el correo. `semana` = reportes.entre (resumen + cometidos, solo dias habiles),
// `dias` = reportes_diarios habiles de esos dias (totales de operaciones por sistema).
// `manual`: enviado con el boton (el asunto lo dice); en QA el asunto parte con [QA].
// El enlace abre la semana (lunes a domingo) del ultimo dia del reporte.
function armarCorreo(semana, dias, { manual = false } = {}) {
  const rango = `${ddmm(semana.desde)} al ${ddmmaaaa(semana.hasta)}`;
  const r = semana.resumen;
  const enlace = `${APP_URL}/features/reportes/detalle.html?periodo=semanal&fecha=${semana.hasta}`;
  const porDia = reportes.agrupar(semana.cometidos.map((c) => ({ ...c, creado_en: new Date(c.creado_en) })), 'diario')
    .sort((a, b) => (a.clave < b.clave ? -1 : 1));
  const revisar = semana.cometidos.filter((c) => ['excepcion', 'rechazado', 'en_revision'].includes(c.estado));
  const opsOk = dias.reduce((s, d) => s + d.total_exitosas, 0);
  const opsError = dias.reduce((s, d) => s + d.total_errores, 0);
  const minProm = r.min_promedio == null ? '—' : `${r.min_promedio.toFixed(1)} min`;
  const nombreDe = (c) => c.nombre || 'Nombre pendiente';
  const diaDe = (d) => conDiaSemana(d.clave);

  const qa = semana.ambiente === 'qa';
  const asunto = `${qa ? '[QA] ' : ''}Reporte semanal de cometidos: ${rango}${manual ? ' (envío manual)' : ''}`;
  const texto = [
    `Reporte semanal de cometidos (${rango}, días hábiles de lunes a viernes)`,
    ...(qa ? ['AMBIENTE QA: datos de sistemas simulados, no son cometidos reales.'] : []),
    '',
    `Cometidos procesados: ${r.total}`,
    `Enviados a firma: ${r.exitosos}`,
    `En proceso: ${r.en_proceso}`,
    `Requieren revisión: ${r.con_problemas}`,
    `Tiempo promedio: ${minProm}`,
    `Monto total: ${fmtMonto(r.monto_total)}`,
    `Operaciones en RRHH/SSD/Firmador: ${opsOk} exitosas, ${opsError} con error`,
    '',
    'Por día:',
    ...porDia.map((d) => `  ${diaDe(d)}: ${d.total} cometido(s), ${d.exitosos} a firma, ${d.con_problemas} a revisar`),
    ...(revisar.length ? ['', 'Requieren revisión:', ...revisar.map((c) => `  N° ${c.numero_cometido_rrhh || 'sin número'} - ${nombreDe(c)} (${c.rut}): ${c.excepcion || c.estado}`)] : []),
    '',
    `Detalle: ${enlace}`,
  ].join('\n');

  const celda = 'padding:6px 10px;border-bottom:1px solid #e5e5e5;text-align:left';
  const html = `<div style="font-family:Arial,sans-serif;color:#333;max-width:640px">
<h2 style="color:#111">Reporte semanal de cometidos</h2>
${qa ? '<p style="padding:8px 12px;background:#FFA11B;color:#111;font-weight:bold">AMBIENTE QA: datos de sistemas simulados, no son cometidos reales.</p>' : ''}
<p>Del ${escapar(rango)}, días hábiles (lunes a viernes).</p>
<table style="border-collapse:collapse;margin-bottom:16px">
<tr><td style="${celda}">Cometidos procesados</td><td style="${celda}"><b>${r.total}</b></td></tr>
<tr><td style="${celda}">Enviados a firma</td><td style="${celda}"><b>${r.exitosos}</b></td></tr>
<tr><td style="${celda}">En proceso</td><td style="${celda}"><b>${r.en_proceso}</b></td></tr>
<tr><td style="${celda}">Requieren revisión</td><td style="${celda}"><b style="color:${r.con_problemas ? '#b03a3a' : '#333'}">${r.con_problemas}</b></td></tr>
<tr><td style="${celda}">Tiempo promedio</td><td style="${celda}">${escapar(minProm)}</td></tr>
<tr><td style="${celda}">Monto total</td><td style="${celda}">${escapar(fmtMonto(r.monto_total))}</td></tr>
<tr><td style="${celda}">Operaciones RRHH/SSD/Firmador</td><td style="${celda}">${opsOk} exitosas, ${opsError} con error</td></tr>
</table>
<h3>Por día</h3>
<table style="border-collapse:collapse;margin-bottom:16px">
<tr><th style="${celda}">Día</th><th style="${celda}">Cometidos</th><th style="${celda}">A firma</th><th style="${celda}">A revisar</th></tr>
${porDia.map((d) => `<tr><td style="${celda}">${escapar(diaDe(d))}</td><td style="${celda}">${d.total}</td><td style="${celda}">${d.exitosos}</td><td style="${celda}">${d.con_problemas}</td></tr>`).join('\n')}
</table>
${revisar.length ? `<h3>Requieren revisión</h3>
<ul>
${revisar.map((c) => `<li>N° ${escapar(c.numero_cometido_rrhh || 'sin número')} - ${escapar(nombreDe(c))} (${escapar(c.rut)}): ${escapar(c.excepcion || c.estado)}</li>`).join('\n')}
</ul>` : ''}
<p><a href="${escapar(enlace)}">Ver el detalle de la semana</a></p>
<p style="color:#888;font-size:12px">Correo automático del sistema Simple Cometidos (proyecto académico, Duoc UC). Los destinatarios se cambian en Parámetros › Reporte semanal › Destinatarios.</p>
</div>`;
  return { asunto, texto, html };
}

const ES_CORREO = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

// Correos del valor del parametro y de cada subnivel (el valor; si esta vacio, el
// nombre), sin repetir y descartando lo que no es un correo.
async function destinatarios() {
  const [propio, hijos] = await Promise.all([
    parametros.valorPorClave(CLAVE_DESTINATARIOS),
    parametros.hijosConValor(CLAVE_DESTINATARIOS),
  ]);
  const textos = [propio || '', ...hijos.map((h) => h.valor || h.nombre || '')];
  const vistos = new Set();
  const correos = [];
  for (const c of textos.flatMap((t) => t.split(/[,;]/)).map((t) => t.trim())) {
    if (!ES_CORREO.test(c) || vistos.has(c.toLowerCase())) continue;
    vistos.add(c.toLowerCase());
    correos.push(c);
  }
  return correos;
}

// Envia la semana que corresponda, si hace falta. Devuelve { estado, ... } para el log y las pruebas.
async function enviarSiCorresponde(ahora = new Date()) {
  const { desde, hasta, esDiaDeEnvio } = semanaAEnviar(ahora);
  const dias = (await reporteDiario.deSemana(desde, hasta, 'produccion')).filter((d) => esHabil(d.fecha));
  const porEnviar = dias.filter((d) => d.estado === 'PENDIENTE' || (d.estado === 'FALLIDO' && esDiaDeEnvio));
  if (porEnviar.length === 0) return { estado: 'nada', desde };

  const para = await destinatarios();
  if (para.length === 0) return { estado: 'sin_destinatarios', desde };

  const semana = await reportes.entre(desde, hasta, 'produccion', esHabil);
  const pendientes = dias.filter((d) => d.estado !== 'ENVIADO').map((d) => d.id);
  try {
    const id = await correo.enviar({ para, ...armarCorreo(semana, dias) });
    await reporteDiario.marcar(pendientes, { estado: 'ENVIADO', enviado_en: new Date(), id_mensaje_proveedor: id, error_envio: null });
    return { estado: 'enviado', desde, para: para.length };
  } catch (err) {
    const error = String(err.message || err).slice(0, 500);
    await reporteDiario.marcar(pendientes, { estado: 'FALLIDO', error_envio: error });
    return { estado: 'fallido', desde, error };
  }
}

// Boton "Enviar reporte ahora": de hoy hacia atras 7 dias (solo habiles) del ambiente
// pedido. No marca los reportes_diarios. Devuelve { estado: 'enviado' | 'sin_destinatarios'
// | 'espera' | 'fallido', ... }.
let ultimoManual = 0;
async function enviarAhora(ambiente = 'produccion', ahora = new Date()) {
  const espera = ultimoManual + ESPERA_MANUAL_MS - ahora.getTime();
  if (espera > 0) return { estado: 'espera', segundos: Math.ceil(espera / 1000) };

  const hasta = diaChile(ahora);
  const desde = sumarDias(hasta, -6);
  const para = await destinatarios();
  if (para.length === 0) return { estado: 'sin_destinatarios', desde, hasta };

  ultimoManual = ahora.getTime();
  const semana = await reportes.entre(desde, hasta, ambiente, esHabil);
  const dias = (await reporteDiario.deSemana(desde, hasta, ambiente)).filter((d) => esHabil(d.fecha));
  try {
    await correo.enviar({ para, ...armarCorreo(semana, dias, { manual: true }) });
    return { estado: 'enviado', ambiente, desde, hasta, para: para.length, cometidos: semana.resumen.total };
  } catch (err) {
    return { estado: 'fallido', desde, hasta, error: String(err.message || err).slice(0, 500) };
  }
}

// Revisa al minuto de arrancar y luego cada hora. Avisa en el log solo cuando cambia algo.
function iniciar() {
  let ultimoAviso = '';
  const revisar = async () => {
    try {
      const r = await enviarSiCorresponde();
      const aviso = `${r.estado}:${r.desde}`;
      if (r.estado === 'nada' || aviso === ultimoAviso) return;
      ultimoAviso = aviso;
      if (r.estado === 'enviado') console.log(`Reporte semanal ${r.desde}: enviado a ${r.para} destinatario(s).`);
      else if (r.estado === 'sin_destinatarios') console.warn(`Reporte semanal ${r.desde}: sin destinatarios (Parámetros › Reporte semanal › Destinatarios); no se envía.`);
      else console.error(`Reporte semanal ${r.desde}: falló el envío (${r.error}).`);
    } catch (err) {
      console.error(`Reporte semanal: error al revisar (${err.message}).`);
    }
  };
  setTimeout(revisar, PRIMERA_REVISION_MS);
  setInterval(revisar, CADA_MS);
}

module.exports = { semanaAEnviar, armarCorreo, enviarSiCorresponde, enviarAhora, iniciar, _internos: { destinatarios } };
