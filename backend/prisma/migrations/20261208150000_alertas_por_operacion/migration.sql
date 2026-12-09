-- 3FN (2026-12-08): toda alerta nace de una operacion del RPA y el cometido se
-- obtiene por ella (alertas -> log_operaciones -> cometidos). Se quita
-- alertas.cometido_id y operacion_id pasa a obligatorio. Si hay alertas sin
-- operacion o con un cometido distinto al de su operacion, se detiene sin cambiar nada.
DO $$
DECLARE
  malas integer;
BEGIN
  SELECT count(*) INTO malas
    FROM "alertas" a LEFT JOIN "log_operaciones" o ON o."id" = a."operacion_id"
   WHERE o."id" IS NULL OR o."cometido_id" <> a."cometido_id";
  IF malas > 0 THEN
    RAISE EXCEPTION 'Hay % alerta(s) sin operacion o con un cometido distinto al de su operacion: revisar antes de quitar alertas.cometido_id.', malas;
  END IF;
END $$;

-- DropForeignKey
ALTER TABLE "alertas" DROP CONSTRAINT "alertas_cometido_id_fkey";

-- DropForeignKey
ALTER TABLE "alertas" DROP CONSTRAINT "alertas_operacion_id_fkey";

-- DropIndex
DROP INDEX "alertas_cometido_id_idx";

-- AlterTable
ALTER TABLE "alertas" DROP COLUMN "cometido_id",
ALTER COLUMN "operacion_id" SET NOT NULL;

-- CreateIndex
CREATE INDEX "alertas_operacion_id_idx" ON "alertas"("operacion_id");

-- AddForeignKey
ALTER TABLE "alertas" ADD CONSTRAINT "alertas_operacion_id_fkey" FOREIGN KEY ("operacion_id") REFERENCES "log_operaciones"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
