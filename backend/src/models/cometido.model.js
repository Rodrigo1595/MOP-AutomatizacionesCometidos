// Modelo de cometidos (los de ejemplo y los que procesa la automatizacion).
const pool = require('../db/pool');

// Ultimo registro con ese numero, priorizando los reales sobre los de ejemplo.
async function porNumero(numero) {
  const { rows } = await pool.query(
    `SELECT numero_cometido, estado, fecha, solicitante FROM cometidos
     WHERE numero_cometido = $1 ORDER BY origen = 'n8n' DESC, fecha DESC LIMIT 1`,
    [numero]
  );
  return rows[0];
}

// Filas de los ultimos `dias` (hasta 2000), para el dashboard.
async function ultimosDias(dias) {
  const { rows } = await pool.query(
    `SELECT id, origen, fecha, solicitante, unidad, numero_cometido, estado, monto,
            min_rrhh, min_ssd, min_firma, min_total, excepcion
     FROM cometidos WHERE fecha >= now() - ($1 || ' days')::interval
     ORDER BY fecha DESC LIMIT 2000`,
    [String(dias)]
  );
  return rows;
}

async function deEjecucion(ejecucionId) {
  const { rows } = await pool.query(
    `SELECT rut, solicitante, numero_proceso, numero_cometido, numero_expediente, estado, excepcion
     FROM cometidos WHERE ejecucion_id = $1 ORDER BY id`,
    [ejecucionId]
  );
  return rows;
}

// Guarda una fila del resultado del RPA. Recibe el cliente de la transaccion.
async function insertarDeEjecucion(client, ejecucionId, f, minPorFila) {
  await client.query(
    `INSERT INTO cometidos (ejecucion_id, origen, fecha, rut, solicitante, unidad, numero_proceso,
                            numero_cometido, numero_expediente, estado, min_total, excepcion)
     VALUES ($1, 'n8n', now(), $2, $3, 'Vialidad Valparaíso', $4, $5, $6, $7, $8, $9)`,
    [
      ejecucionId, f.rut || null, f.nombre || null, f.numeroProceso || null, f.numeroCometido || null,
      f.numeroExpediente || null, f.ok ? 'en_firma' : 'excepcion', minPorFila,
      f.ok ? null : (f.error || 'Error no especificado').slice(0, 300),
    ]
  );
}

module.exports = { porNumero, ultimosDias, deEjecucion, insertarDeEjecucion };
