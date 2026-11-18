-- Borra los DATOS DE DEMOSTRACION de cargar-demo.sql y las cuentas demo
-- (consulta.demo@ / analista.demo@). Solo toca cargas 'DEMO-%' y personas con
-- RUT 29.95x.xxx que no tengan cometidos reales.
-- Uso en el servidor:
--   docker exec -i postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' < scripts/demo/quitar-demo.sql
BEGIN;

CREATE TEMP TABLE demo_cometidos ON COMMIT DROP AS
  SELECT c.id FROM cometidos c JOIN ejecuciones e ON e.id = c.ejecucion_id WHERE e.archivo LIKE 'DEMO-%';

DELETE FROM alertas WHERE cometido_id IN (SELECT id FROM demo_cometidos);
DELETE FROM log_operaciones WHERE cometido_id IN (SELECT id FROM demo_cometidos);
DELETE FROM estados_proceso WHERE cometido_id IN (SELECT id FROM demo_cometidos);
DELETE FROM cometido_dias WHERE cometido_id IN (SELECT id FROM demo_cometidos);
DELETE FROM cometidos WHERE id IN (SELECT id FROM demo_cometidos);
DELETE FROM ejecuciones WHERE archivo LIKE 'DEMO-%';

-- Cuentas demo
CREATE TEMP TABLE demo_usuarios ON COMMIT DROP AS
  SELECT id FROM usuarios WHERE email IN ('consulta.demo@simple-cometidos-mop.cl', 'analista.demo@simple-cometidos-mop.cl');
DELETE FROM codigos_recuperacion WHERE usuario_id IN (SELECT id FROM demo_usuarios);
DELETE FROM tokens_correo WHERE usuario_id IN (SELECT id FROM demo_usuarios);
UPDATE parametros SET actualizado_por = NULL WHERE actualizado_por IN (SELECT id FROM demo_usuarios);
UPDATE alertas SET atendida_por = NULL WHERE atendida_por IN (SELECT id FROM demo_usuarios);
UPDATE ejecuciones SET usuario_id = NULL WHERE usuario_id IN (SELECT id FROM demo_usuarios);
DELETE FROM usuarios WHERE id IN (SELECT id FROM demo_usuarios);

-- Personas demo que ya no usa nada
DELETE FROM persona p
WHERE p.rut LIKE '2995____-_'
  AND NOT EXISTS (SELECT 1 FROM cometidos c WHERE c.persona_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.persona_id = p.id);

COMMIT;
