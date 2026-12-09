-- 3FN (2026-12-08): cometidos.ambiente era una copia de ejecuciones.ambiente
-- (todo cometido tiene ejecucion_id obligatorio). Se elimina y el backend filtra
-- por el ambiente de la carga. Si algun cometido no coincide con su carga se
-- detiene sin cambiar nada: borrar la columna lo dejaria en el otro ambiente.
DO $$
DECLARE
  distintos integer;
BEGIN
  SELECT count(*) INTO distintos
    FROM "cometidos" c JOIN "ejecuciones" e ON e."id" = c."ejecucion_id"
   WHERE c."ambiente" <> e."ambiente";
  IF distintos > 0 THEN
    RAISE EXCEPTION 'Hay % cometido(s) con un ambiente distinto al de su carga: revisar antes de quitar cometidos.ambiente.', distintos;
  END IF;
END $$;

-- DropIndex
DROP INDEX "cometidos_ambiente_creado_en_idx";

-- AlterTable
ALTER TABLE "cometidos" DROP COLUMN "ambiente";

-- CreateIndex
CREATE INDEX "ejecuciones_ambiente_idx" ON "ejecuciones"("ambiente");
