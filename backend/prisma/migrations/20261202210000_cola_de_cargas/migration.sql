-- Cola de cargas (2026-12-02): una carga que llega con otra en curso espera en
-- `en_cola` con sus filas en `carga`, en vez de rechazarse. `iniciada` = cuando
-- salio hacia n8n (la duracion se mide desde ahi, no desde la subida).
-- AlterTable
ALTER TABLE "ejecuciones" ADD COLUMN     "carga" JSONB,
ADD COLUMN     "iniciada" TIMESTAMPTZ(6);

-- Las cargas anteriores empezaron al subirse.
UPDATE "ejecuciones" SET "iniciada" = "creada";

-- CreateIndex
CREATE INDEX "ejecuciones_estado_id_idx" ON "ejecuciones"("estado", "id");
