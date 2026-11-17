-- Plantilla con un porcentaje por dia (EP-01, 2026-11-17): cada dia del cometido
-- con su porcentaje de viatico. Reemplaza a cometidos.porcentaje_cometido (uno
-- solo para todos los dias), que queda sin uso hasta la migracion B. Solo agrega.
-- CreateTable
CREATE TABLE "cometido_dias" (
    "id" SERIAL NOT NULL,
    "cometido_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "porcentaje" DECIMAL(5,2) NOT NULL,

    CONSTRAINT "cometido_dias_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cometido_dias_cometido_id_fecha_key" ON "cometido_dias"("cometido_id", "fecha");

-- AddForeignKey
ALTER TABLE "cometido_dias" ADD CONSTRAINT "cometido_dias_cometido_id_fkey" FOREIGN KEY ("cometido_id") REFERENCES "cometidos"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

