-- Punto 2 del TODO de EP-04: tabla `persona` y `cometidos` segun el MER (docs/mer.md).
-- Escrita a mano: Prisma genera los renombres como DROP + ADD (perdida de datos).
-- Aqui van RENAME COLUMN y los datos se copian antes de cada NOT NULL.
--
-- Primera parte de dos. Esta deja las columnas antiguas (usuarios.rut/nombre,
-- cometidos.origen/rut/solicitante) sin uso; la siguiente migracion las elimina,
-- una vez verificado en produccion que nadie quedo sin persona.
--
-- Datos que se borran (decidido el 2026-11-15/16):
--   - el historial de ejemplo (origen 'ejemplo', sin RUT);
--   - los cometidos de la automatizacion procesados contra legacy-mocks (datos
--     ficticios), es decir, los anteriores al merge del PR #43 (2026-11-14 14:01:24 -03),
--     y las ejecuciones de esa epoca que quedan sin cometidos.

-- 1. Verificaciones: si algo no calza, la migracion se detiene aqui sin cambiar nada.
DO $$
DECLARE
  corte CONSTANT timestamptz := '2026-11-14 14:01:24-03';
BEGIN
  IF EXISTS (SELECT 1 FROM usuarios WHERE rut IS NULL AND id <> (SELECT min(id) FROM usuarios)) THEN
    RAISE EXCEPTION 'Hay usuarios sin RUT aparte del administrador inicial: cargarles el RUT antes de migrar.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM cometidos c
    WHERE c.origen <> 'ejemplo' AND c.fecha >= corte
      AND (c.rut IS NULL OR c.ejecucion_id IS NULL
           OR NOT (EXISTS (SELECT 1 FROM cometidos o WHERE o.rut = c.rut AND o.solicitante IS NOT NULL AND o.origen <> 'ejemplo' AND o.fecha >= corte)
                   OR EXISTS (SELECT 1 FROM usuarios u WHERE u.rut = c.rut)))
  ) THEN
    RAISE EXCEPTION 'Hay cometidos de la automatizacion sin RUT, sin ejecucion o sin ningun nombre para su RUT: revisar antes de migrar.';
  END IF;
  IF EXISTS (
    SELECT numero_proceso FROM cometidos
    WHERE origen <> 'ejemplo' AND fecha >= corte AND numero_proceso IS NOT NULL
    GROUP BY numero_proceso HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Hay N° de Proceso SSD repetidos en cometidos: no se puede crear el UNIQUE de numero_proceso_ssd.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM cometidos
    WHERE origen <> 'ejemplo' AND fecha >= corte
      AND estado NOT IN ('en_proceso', 'en_revision', 'en_firma', 'firmado', 'rechazado', 'excepcion')
  ) OR EXISTS (
    SELECT 1 FROM estados_proceso
    WHERE etapa NOT IN ('en_proceso', 'en_revision', 'en_firma', 'firmado', 'rechazado', 'excepcion')
  ) THEN
    RAISE EXCEPTION 'Hay estados fuera del enum estado_cometido.';
  END IF;
END $$;

-- 2. Borrar el historial de ejemplo y los cometidos de legacy-mocks (con lo que dependa de ellos).
CREATE TEMP TABLE cometidos_borrar AS
  SELECT id FROM cometidos WHERE origen = 'ejemplo' OR fecha < '2026-11-14 14:01:24-03';
DELETE FROM "alertas" WHERE "cometido_id" IN (SELECT id FROM cometidos_borrar)
  OR "operacion_id" IN (SELECT id FROM "log_operaciones" WHERE "cometido_id" IN (SELECT id FROM cometidos_borrar));
DELETE FROM "log_operaciones" WHERE "cometido_id" IN (SELECT id FROM cometidos_borrar);
DELETE FROM "estados_proceso" WHERE "cometido_id" IN (SELECT id FROM cometidos_borrar);
DELETE FROM "cometidos" WHERE id IN (SELECT id FROM cometidos_borrar);
DELETE FROM "ejecuciones" e
WHERE e.creada < '2026-11-14 14:01:24-03'
  AND NOT EXISTS (SELECT 1 FROM "cometidos" c WHERE c.ejecucion_id = e.id);
DROP TABLE cometidos_borrar;

-- 3. Tabla persona, poblada primero con el nombre de RRHH (el que trae el RPA,
--    el mas reciente por RUT) y despues con los usuarios que no son funcionarios.
CREATE TABLE "persona" (
    "id" SERIAL NOT NULL,
    "rut" VARCHAR(12) NOT NULL,
    -- NULL hasta que RRHH entrega el nombre: la planilla trae solo el RUT.
    "nombre" VARCHAR(150),
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "persona_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "persona_rut_key" ON "persona"("rut");

INSERT INTO "persona" ("rut", "nombre")
SELECT DISTINCT ON (rut) rut, solicitante
FROM "cometidos"
WHERE rut IS NOT NULL AND solicitante IS NOT NULL
ORDER BY rut, fecha DESC, id DESC;

INSERT INTO "persona" ("rut", "nombre")
SELECT rut, nombre FROM "usuarios" WHERE rut IS NOT NULL
ON CONFLICT ("rut") DO NOTHING;

-- 4. usuarios -> persona (el superusuario del .env queda sin persona).
ALTER TABLE "usuarios" ADD COLUMN "persona_id" INTEGER,
ALTER COLUMN "nombre" DROP NOT NULL;
UPDATE "usuarios" u SET "persona_id" = p.id FROM "persona" p WHERE p.rut = u.rut;
CREATE UNIQUE INDEX "usuarios_persona_id_key" ON "usuarios"("persona_id");
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_persona_id_fkey" FOREIGN KEY ("persona_id") REFERENCES "persona"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- 5. cometidos: renombres (sin perder datos).
ALTER TABLE "cometidos" RENAME COLUMN "numero_cometido" TO "numero_cometido_rrhh";
ALTER TABLE "cometidos" RENAME COLUMN "numero_proceso" TO "numero_proceso_ssd";
ALTER TABLE "cometidos" RENAME COLUMN "numero_expediente" TO "numero_expediente_firmador";
ALTER TABLE "cometidos" RENAME COLUMN "monto" TO "monto_clp";
ALTER TABLE "cometidos" RENAME COLUMN "fecha" TO "creado_en";
ALTER INDEX "cometidos_numero_idx" RENAME TO "cometidos_numero_cometido_rrhh_idx";
ALTER INDEX "cometidos_fecha_idx" RENAME TO "cometidos_creado_en_idx";
ALTER TABLE "cometidos" ALTER COLUMN "monto_clp" SET DATA TYPE BIGINT,
ALTER COLUMN "creado_en" SET DATA TYPE TIMESTAMPTZ(6),
ALTER COLUMN "creado_en" SET DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "origen" DROP NOT NULL;

-- 6. cometidos: columnas nuevas del MER (opcionales: las filas existentes no las tienen).
ALTER TABLE "cometidos" ADD COLUMN "numero_fila" INTEGER,
ADD COLUMN "persona_id" INTEGER,
ADD COLUMN "destino" VARCHAR(240),
ADD COLUMN "fecha_inicio" DATE,
ADD COLUMN "fecha_termino" DATE,
ADD COLUMN "dias_cometido" INTEGER,
ADD COLUMN "considerando" TEXT,
ADD COLUMN "porcentaje_cometido" DECIMAL(5,2),
ADD COLUMN "imputacion_td5" VARCHAR(20),
ADD COLUMN "saldo_td5_clp" BIGINT,
ADD COLUMN "firmado_en" TIMESTAMPTZ(6),
ADD COLUMN "actualizado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- numero_fila es la fila de la planilla (la 2 es la primera con datos). Para las
-- filas existentes se reconstruye por orden de llegada dentro de cada ejecucion.
UPDATE "cometidos" c SET "numero_fila" = o.n + 1
FROM (SELECT id, row_number() OVER (PARTITION BY ejecucion_id ORDER BY id) AS n FROM "cometidos") o
WHERE o.id = c.id;
UPDATE "cometidos" c SET "persona_id" = p.id FROM "persona" p WHERE p.rut = c.rut;

ALTER TABLE "cometidos" ALTER COLUMN "numero_fila" SET NOT NULL,
ALTER COLUMN "persona_id" SET NOT NULL,
ALTER COLUMN "ejecucion_id" SET NOT NULL;

-- 7. Estado como enum, en cometidos y en su historial.
CREATE TYPE "estado_cometido" AS ENUM ('en_proceso', 'en_revision', 'en_firma', 'firmado', 'rechazado', 'excepcion');
ALTER TABLE "cometidos" ALTER COLUMN "estado" SET DATA TYPE "estado_cometido" USING "estado"::"estado_cometido";
ALTER TABLE "estados_proceso" ALTER COLUMN "etapa" SET DATA TYPE "estado_cometido" USING "etapa"::"estado_cometido";

-- 8. Indices y claves foraneas. Todo cometido viene de una carga: la ejecucion ya
--    no se puede borrar si tiene cometidos (antes quedaban con ejecucion_id NULL).
CREATE UNIQUE INDEX "cometidos_numero_proceso_ssd_key" ON "cometidos"("numero_proceso_ssd");
CREATE INDEX "cometidos_persona_id_idx" ON "cometidos"("persona_id");
CREATE UNIQUE INDEX "cometidos_ejecucion_id_numero_fila_key" ON "cometidos"("ejecucion_id", "numero_fila");
ALTER TABLE "cometidos" DROP CONSTRAINT "cometidos_ejecucion_id_fkey";
ALTER TABLE "cometidos" ADD CONSTRAINT "cometidos_ejecucion_id_fkey" FOREIGN KEY ("ejecucion_id") REFERENCES "ejecuciones"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "cometidos" ADD CONSTRAINT "cometidos_persona_id_fkey" FOREIGN KEY ("persona_id") REFERENCES "persona"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
