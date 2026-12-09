// Modelo de cometidos: uno por fila de la planilla. Se crea al subir la carga
// (estado en_proceso) y el resultado del RPA lo completa.
// El RUT y el nombre del funcionario viven en `persona`.
const prisma = require('../db/prisma');

// La planilla todavia no trae la unidad del funcionario: todas las cargas son de esta.
const UNIDAD = 'Vialidad Valparaíso';
const SIN_RESULTADO = 'La automatización no informó el resultado de esta fila.';

// "dd-mm-aaaa" (fechas de la carga ya validadas) -> Date para una columna DATE.
function aFecha(s) {
  const [d, m, a] = s.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

// Montos BIGINT: Prisma los entrega como BigInt, que JSON.stringify no acepta.
const aNumero = (v) => (v === null ? null : Number(v));

// Ultimo cometido con ese N° de RRHH, para el chatbot.
async function porNumero(numero) {
  const c = await prisma.cometido.findFirst({
    where: { numero_cometido_rrhh: numero },
    select: { numero_cometido_rrhh: true, estado: true, actualizado_en: true, persona: { select: { nombre: true } } },
    orderBy: { creado_en: 'desc' },
  });
  return c || undefined;
}

// Filas de los ultimos `dias` (hasta 2000) de un ambiente, para el dashboard.
async function ultimosDias(dias, ambiente = 'produccion') {
  const filas = await prisma.cometido.findMany({
    where: { ejecucion: { ambiente }, creado_en: { gte: new Date(Date.now() - dias * 86400000) } },
    select: {
      id: true, creado_en: true, unidad: true, numero_cometido_rrhh: true, estado: true, monto_clp: true,
      min_rrhh: true, min_ssd: true, min_firma: true, min_total: true, excepcion: true,
      persona: { select: { nombre: true } },
    },
    orderBy: { creado_en: 'desc' },
    take: 2000,
  });
  return filas.map(({ persona, monto_clp, ...c }) => ({ ...c, nombre: persona.nombre, monto_clp: aNumero(monto_clp) }));
}

// Cometidos creados en [desde, hasta) con su historial, para el detalle de un
// reporte. El mas antiguo primero (orden en que se procesaron).
async function conHistorialEntre(desde, hasta, ambiente = 'produccion') {
  const filas = await prisma.cometido.findMany({
    where: { ejecucion: { ambiente }, creado_en: { gte: desde, lt: hasta } },
    select: {
      id: true, ejecucion_id: true, numero_fila: true, creado_en: true, unidad: true,
      numero_cometido_rrhh: true, numero_proceso_ssd: true, numero_expediente_firmador: true,
      estado: true, excepcion: true, monto_clp: true, min_total: true,
      persona: { select: { rut: true, nombre: true } },
      // Lo grabado en una misma transaccion comparte creado_en: el id da el orden.
      estados_proceso: { select: { etapa: true, detalle: true, creado_en: true }, orderBy: [{ creado_en: 'asc' }, { id: 'asc' }] },
      log_operaciones: {
        select: { sistema: true, resultado: true, intento: true, detalle: true, creado_en: true },
        orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: { creado_en: 'asc' },
    take: 2000,
  });
  return filas.map(({ persona, monto_clp, log_operaciones, ...c }) => ({
    ...c, rut: persona.rut, nombre: persona.nombre, monto_clp: aNumero(monto_clp), operaciones: log_operaciones,
  }));
}

async function deEjecucion(ejecucionId) {
  const filas = await prisma.cometido.findMany({
    where: { ejecucion_id: ejecucionId },
    select: {
      numero_fila: true, numero_proceso_ssd: true, numero_cometido_rrhh: true, numero_expediente_firmador: true,
      estado: true, excepcion: true, persona: { select: { rut: true, nombre: true } },
    },
    orderBy: { numero_fila: 'asc' },
  });
  return filas.map(({ persona, ...c }) => ({ ...c, rut: persona.rut, nombre: persona.nombre }));
}

// Cometidos de una persona (RUT normalizado "12345678-K") en un ambiente, el mas nuevo primero.
// Todos los cometidos de los ultimos `dias` (busqueda sin RUT), los mas nuevos primero.
async function recientes(dias, ambiente = 'produccion') {
  const filas = await prisma.cometido.findMany({
    where: { ejecucion: { ambiente }, creado_en: { gte: new Date(Date.now() - dias * 86400000) } },
    select: {
      numero_cometido_rrhh: true, numero_expediente_firmador: true, numero_proceso_ssd: true,
      estado: true, creado_en: true, monto_clp: true, excepcion: true, persona: { select: { nombre: true, rut: true } },
    },
    orderBy: { creado_en: 'desc' },
    take: 1000,
  });
  return filas.map(({ persona, monto_clp, ...c }) => ({ ...c, nombre: persona.nombre, rut: persona.rut, monto_clp: aNumero(monto_clp) }));
}

// `ambiente` null = los dos ambientes ("Mis cometidos": solo el propio RUT).
async function porRut(rut, ambiente = 'produccion') {
  const filas = await prisma.cometido.findMany({
    where: { ...(ambiente ? { ejecucion: { ambiente } } : {}), persona: { rut } },
    select: {
      numero_cometido_rrhh: true, numero_expediente_firmador: true, numero_proceso_ssd: true,
      estado: true, creado_en: true, monto_clp: true, excepcion: true, persona: { select: { nombre: true } },
      ejecucion: { select: { ambiente: true } },
    },
    orderBy: { creado_en: 'desc' },
    take: 200,
  });
  return filas.map(({ persona, ejecucion, monto_clp, ...c }) => ({
    ...c, nombre: persona.nombre, ambiente: ejecucion.ambiente, monto_clp: aNumero(monto_clp),
  }));
}

// Crea los cometidos de una carga recien validada (filas de validar-cometidos.js).
// Si el RUT ya tiene persona se usa esa; si no, se crea solo con el RUT (la
// planilla no trae el nombre: lo entrega RRHH al procesar). Recibe el cliente de
// la transaccion (`tx`). El ambiente es el de la carga (ejecuciones.ambiente).
async function crearDeCarga(tx, ejecucionId, filas) {
  for (const f of filas) {
    const persona = await tx.persona.upsert({
      where: { rut: f.rut }, create: { rut: f.rut }, update: {}, select: { id: true },
    });
    await tx.cometido.create({
      data: {
        ejecucion_id: ejecucionId, numero_fila: f.fila, persona_id: persona.id, unidad: UNIDAD,
        destino: f.destino, fecha_inicio: aFecha(f.fechaInicio), fecha_termino: aFecha(f.fechaTermino),
        // Sin monto: lo calcula RRHH y llega con el resultado del RPA.
        dias_cometido: f.dias, considerando: f.considerando,
        imputacion_td5: String(f.td5.numero), estado: 'en_proceso',
        estados_proceso: { create: { etapa: 'en_proceso' } },
        por_dia: { create: f.porDia.map((d) => ({ fecha: aFecha(d.fecha), porcentaje: d.porcentaje })) },
      },
    });
  }
}

// Cometido que la automatizacion no proceso (la carga no llego a n8n, o n8n no
// informo su fila): queda en excepcion y deja una operacion AUTOMATIZACION/ERROR
// en log_operaciones (historial, errores del dia y operacion de la que cuelga una
// alerta de excepcion tecnica).
async function excepcionSinProcesar(tx, id, motivo, { reporteId = null, minTotal } = {}) {
  const excepcion = motivo.slice(0, 300);
  await tx.logOperacion.create({
    data: { cometido_id: id, sistema: 'AUTOMATIZACION', resultado: 'ERROR', intento: 1, detalle: excepcion, reporte_id: reporteId },
  });
  await cambiarEstado(tx, id, { estado: 'excepcion', excepcion, ...(minTotal !== undefined && { min_total: minTotal }) });
}

// Pasa a excepcion los cometidos de una carga que no llego a procesarse.
async function excepcionEnCarga(tx, ejecucionId, mensaje, reporteId = null) {
  const pendientes = await tx.cometido.findMany({ where: { ejecucion_id: ejecucionId, estado: 'en_proceso' }, select: { id: true } });
  for (const { id } of pendientes) await excepcionSinProcesar(tx, id, mensaje, { reporteId });
}

async function cambiarEstado(tx, id, data) {
  await tx.cometido.update({
    where: { id },
    data: { ...data, actualizado_en: new Date(), estados_proceso: { create: { etapa: data.estado, detalle: data.excepcion } } },
  });
}

// Aplica el resultado del RPA (una fila por cometido, en el orden de la planilla).
// El nombre que trae el RPA es el oficial de RRHH: si cambio, se actualiza la
// persona y queda en log_operaciones. Recibe el cliente de la transaccion (`tx`).
// Devuelve cuantos cometidos quedaron en excepcion por no tener resultado (o por
// traer el de otro RUT): la ejecucion no puede quedar `terminada` con esas filas.
// Cada fila trae `operaciones` (ver services/operaciones-rpa.js): se guardan en
// log_operaciones con el `reporteId` del dia (NULL si el reporte ya se envio).
// En QA el nombre viene de un RRHH simulado (ficticio): solo se pone si la persona
// no tenia nombre, nunca reemplaza el de una persona real.
async function aplicarResultado(tx, ejecucionId, filas, minPorFila, errorGlobal, reporteId = null, ambiente = 'produccion') {
  const cometidos = await tx.cometido.findMany({
    where: { ejecucion_id: ejecucionId },
    select: { id: true, persona: { select: { id: true, rut: true, nombre: true } } },
    orderBy: { numero_fila: 'asc' },
  });
  let sinResultado = 0;
  for (const [i, c] of cometidos.entries()) {
    const r = filas[i];
    // El resultado debe ser del mismo RUT; si no, no se le asignan numeros de otra fila.
    if (!r || r.rut !== c.persona.rut) {
      sinResultado++;
      await excepcionSinProcesar(tx, c.id, errorGlobal || SIN_RESULTADO, { reporteId, minTotal: minPorFila });
      continue;
    }
    const texto = (v) => (v ? String(v) : null);
    // Monto que calculo RRHH (la planilla ya no lo trae). Se guarda aunque la
    // fila falle despues, si el RPA alcanzo a leerlo.
    const monto = Number.isSafeInteger(r.monto) && r.monto >= 0 ? { monto_clp: r.monto } : {};
    // Minutos en cada sistema que midio el RPA (`tiempos`, en ms). NULL si no llego a
    // ese sistema o el valor no es razonable (resultados de antes no lo traen).
    const t = r.tiempos && typeof r.tiempos === 'object' ? r.tiempos : {};
    const minDe = (ms) => (Number.isFinite(ms) && ms > 0 && ms < 86400000 ? ms / 60000 : null);
    // Se graba en el orden en que paso (nombre, operaciones, etapa final): cada
    // registro toma la hora al escribirse y el historial se ordena por hora.
    // RRHH lee el nombre apenas se ingresa el RUT: sirve aunque la fila falle despues
    // (si el RPA lo informa). Una persona nueva lo recibe aqui por primera vez.
    const nombreRrhh = r.nombre ? String(r.nombre).trim().slice(0, 150) : '';
    const puedeNombrar = ambiente !== 'qa' || !c.persona.nombre;
    if (nombreRrhh && nombreRrhh !== c.persona.nombre && puedeNombrar) {
      await tx.persona.update({ where: { id: c.persona.id }, data: { nombre: nombreRrhh, actualizado_en: new Date() } });
      await tx.logOperacion.create({
        data: {
          cometido_id: c.id, sistema: 'RRHH', resultado: 'EXITOSO', intento: 1, reporte_id: reporteId,
          detalle: c.persona.nombre
            ? `Nombre actualizado con el oficial de RRHH (antes: ${c.persona.nombre}).`
            : 'Nombre tomado de RRHH (la persona no tenía nombre registrado).',
        },
      });
    }
    // Lo que hizo el RPA en cada sistema (RRHH, SSD, Firmador), en orden.
    for (const op of r.operaciones || []) {
      await tx.logOperacion.create({
        data: { cometido_id: c.id, sistema: op.sistema, resultado: op.resultado, intento: 1, detalle: op.detalle, reporte_id: reporteId },
      });
    }
    await cambiarEstado(tx, c.id, {
      ...monto,
      estado: r.ok ? 'en_firma' : 'excepcion',
      excepcion: r.ok ? null : (r.error || 'Error no especificado').slice(0, 300),
      numero_proceso_ssd: texto(r.numeroProceso), numero_cometido_rrhh: texto(r.numeroCometido),
      numero_expediente_firmador: texto(r.numeroExpediente), min_total: minPorFila,
      min_rrhh: minDe(t.rrhh), min_ssd: minDe(t.ssd), min_firma: minDe(t.firmador),
    });
  }
  return sinResultado;
}

module.exports = { porNumero, ultimosDias, conHistorialEntre, deEjecucion, porRut, recientes, crearDeCarga, excepcionEnCarga, aplicarResultado };
