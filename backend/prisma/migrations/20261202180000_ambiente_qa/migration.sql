-- Ambiente QA (2026-12-02): cada carga, sus cometidos y los reportes del dia
-- quedan marcados como produccion o qa. Todo lo existente queda como produccion.
-- reportes_diarios pasa a ser uno por dia y ambiente.

-- CreateEnum
CREATE TYPE "ambiente" AS ENUM ('produccion', 'qa');

-- DropIndex
DROP INDEX "reportes_diarios_fecha_key";

-- AlterTable
ALTER TABLE "cometidos" ADD COLUMN     "ambiente" "ambiente" NOT NULL DEFAULT 'produccion';

-- AlterTable
ALTER TABLE "ejecuciones" ADD COLUMN     "ambiente" "ambiente" NOT NULL DEFAULT 'produccion';

-- AlterTable
ALTER TABLE "reportes_diarios" ADD COLUMN     "ambiente" "ambiente" NOT NULL DEFAULT 'produccion';

-- CreateIndex
CREATE INDEX "cometidos_ambiente_creado_en_idx" ON "cometidos"("ambiente", "creado_en");

-- CreateIndex
CREATE UNIQUE INDEX "reportes_diarios_fecha_ambiente_key" ON "reportes_diarios"("fecha", "ambiente");

