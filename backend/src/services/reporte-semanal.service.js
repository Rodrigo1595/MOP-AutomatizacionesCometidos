// Correo semanal con el reporte de la semana anterior (lunes a domingo, hora de
// Chile). Uno por semana, no diario, para ahorrar envios de Resend: el detalle
// dia a dia se ve en la pestana Reportes.
//
// El backend revisa cada hora. Desde el lunes a las 08:00 envia la semana
// anterior si alguno de sus reportes_diarios sigue PENDIENTE, y los marca ENVIADO
// (o FALLIDO, con el error; un FALLIDO se reintenta cada hora solo ese lunes).
// Asi no se duplica aunque el backend se reinicie, y si estaba caido el lunes
// envia apenas vuelve (durante esa semana).
// Sin reportes esa semana (no se proceso nada) no se envia nada.
// Destinatarios: parametro `reporte_semanal.destinatarios` del maestro (vacio = no se envia).
const reporteDiario = require('../models/reporte-diario.model');
const parametros = require('../models/parametro.model');
const correo = require('./correo.service');
const reportes = require('./reportes.service');
const { diaChile, sumarDias, lunesDe } = require('./dia-chile');
const { APP_URL } = require('../config');

const HORA_ENVIO = 8;
const CADA_MS = 60 * 60 * 1000;
const PRIMERA_REVISION_MS = 60 * 1000;
const CLAVE_DESTINATARIOS = 'reporte_semanal.destinatarios';

const horaChile = (fecha) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', hour: 'numeric', hourCycle: 'h23' }).format(fecha));

// Semana que corresponde enviar en `ahora`: { desde (lunes), hasta (domingo), esDiaDeEnvio }.
function semanaAEnviar(ahora) {
  const hoy = diaChile(ahora);
  const lunes = lunesDe(hoy);
  const yaEsHora = hoy !== lunes || horaChile(ahora) >= HORA_ENVIO;
  const desde = sumarDias(lunes, yaEsHora ? -7 : -14);
  return { desde, hasta: sumarDias(desde, 6), esDiaDeEnvio: hoy === lunes && yaEsHora };
}

// "aaaa-mm-dd" -> "dd-mm" / "dd-mm-aaaa" / "lun 09-11", armado a mano: toLocaleDateString
// sin año cambia de formato segun la version de ICU de Node.
const ddmm = (dia) => `${dia.slice(8, 10)}-${dia.slice(5, 7)}`;
const ddmmaaaa = (dia) => `${ddmm(dia)}-${dia.slice(0, 4)}`;
const DIAS_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const conDiaSemana = (dia) => `${DIAS_SEMANA[new Date(`${dia}T00:00:00Z`).getUTCDay()]} ${ddmm(dia)}`;
const fmtMonto = (n) => `$${Number(n || 0).toLocaleString('es-CL')}`;
const escapar = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Arma el correo. `semana` = detalle de reportes.service (resumen + cometidos),
// `dias` = reportes_diarios de esa semana (totales de operaciones por sistema).
function armarCorreo(semana, dias) {
  const rango = `${ddmm(semana.desde)} al ${ddmmaaaa(semana.hasta)}`;
  const r = semana.resumen;
  const enlace = `${APP_URL}/features/reportes/detalle.html?periodo=semanal&fecha=${semana.desde}`;
  const porDia = reportes.agrupar(semana.cometidos.map((c) => ({ ...c, creado_en: new Date(c.creado_en) })), 'diario')
    .sort((a, b) => (a.clave < b.clave ? -1 : 1));
  const revisar = semana.cometidos.filter((c) => ['excepcion', 'rechazado', 'en_revision'].includes(c.estado));
  const opsOk = dias.reduce((s, d) => s + d.total_exitosas, 0);
  const opsError = dias.reduce((s, d) => s + d.total_errores, 0);
  const minProm = r.min_promedio == null ? '—' : `${r.min_promedio.toFixed(1)} min`;
  const nombreDe = (c) => c.nombre || 'Nombre pendiente';
  const diaDe = (d) => conDiaSemana(d.clave);

  const asunto = `Reporte semanal de cometidos: ${rango}`;
  const texto = [
    `Reporte semanal de cometidos (${rango})`,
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
<p>Semana del ${escapar(rango)}.</p>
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

// Envia la semana que corresponda, si hace falta. Devuelve { estado, ... } para el log y las pruebas.
async function enviarSiCorresponde(ahora = new Date()) {
  const { desde, hasta, esDiaDeEnvio } = semanaAEnviar(ahora);
  const dias = await reporteDiario.deSemana(desde, hasta);
  const porEnviar = dias.filter((d) => d.estado === 'PENDIENTE' || (d.estado === 'FALLIDO' && esDiaDeEnvio));
  if (porEnviar.length === 0) return { estado: 'nada', desde };

  const para = ((await parametros.valorPorClave(CLAVE_DESTINATARIOS)) || '')
    .split(',').map((c) => c.trim()).filter(Boolean);
  if (para.length === 0) return { estado: 'sin_destinatarios', desde };

  const semana = await reportes.detalle('semanal', desde);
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

module.exports = { semanaAEnviar, armarCorreo, enviarSiCorresponde, iniciar };
