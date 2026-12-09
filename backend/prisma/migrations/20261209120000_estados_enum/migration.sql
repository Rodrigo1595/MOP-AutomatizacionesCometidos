-- Integridad (2026-12-09): ejecuciones.estado y reportes_diarios.estado pasan de
-- texto libre a enum, como cometidos.estado: la BD rechaza cualquier valor fuera
-- de la lista. Mismos nombres y valores (la API y el codigo no cambian). Si hay un
-- valor desconocido se detiene sin cambiar nada.
DO $$
DECLARE
  malos_ej integer;
  malos_rep integer;
BEGIN
  SELECT count(*) INTO malos_ej FROM "ejecuciones"
   WHERE "estado" IS NULL OR "estado" NOT IN ('en_cola', 'en_proceso', 'terminada', 'con_errores', 'error', 'cancelada');
  SELECT count(*) INTO malos_rep FROM "reportes_diarios"
   WHERE "estado" IS NULL OR "estado" NOT IN ('PENDIENTE', 'ENVIADO', 'FALLIDO');
  IF malos_ej > 0 OR malos_rep > 0 THEN
    RAISE EXCEPTION 'Estados fuera de la lista: % en ejecuciones y % en reportes_diarios. Revisar antes de pasarlos a enum.', malos_ej, malos_rep;
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "estado_ejecucion" AS ENUM ('en_cola', 'en_proceso', 'terminada', 'con_errores', 'error', 'cancelada');

-- CreateEnum
CREATE TYPE "estado_reporte" AS ENUM ('PENDIENTE', 'ENVIADO', 'FALLIDO');

-- AlterTable (el valor por defecto se quita y se repone: no se convierte solo)
ALTER TABLE "ejecuciones" ALTER COLUMN "estado" DROP DEFAULT;
ALTER TABLE "ejecuciones" ALTER COLUMN "estado" TYPE "estado_ejecucion" USING ("estado"::"estado_ejecucion");
ALTER TABLE "ejecuciones" ALTER COLUMN "estado" SET DEFAULT 'en_proceso';

-- AlterTable
ALTER TABLE "reportes_diarios" ALTER COLUMN "estado" TYPE "estado_reporte" USING ("estado"::"estado_reporte");
