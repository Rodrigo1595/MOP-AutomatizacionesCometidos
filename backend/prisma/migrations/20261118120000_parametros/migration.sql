-- Maestro de parametros (2026-11-18): arbol de grupos y valores editable desde
-- la app (solo Administrador). Solo agrega: no toca tablas existentes.
-- CreateTable
CREATE TABLE "parametros" (
    "id" SERIAL NOT NULL,
    "padre_id" INTEGER,
    "nombre" VARCHAR(100) NOT NULL,
    "valor" VARCHAR(1000),
    "clave" VARCHAR(60),
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_por" INTEGER,

    CONSTRAINT "parametros_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "parametros_clave_key" ON "parametros"("clave");

-- CreateIndex
CREATE INDEX "parametros_padre_id_idx" ON "parametros"("padre_id");

-- AddForeignKey
ALTER TABLE "parametros" ADD CONSTRAINT "parametros_padre_id_fkey" FOREIGN KEY ("padre_id") REFERENCES "parametros"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "parametros" ADD CONSTRAINT "parametros_actualizado_por_fkey" FOREIGN KEY ("actualizado_por") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE NO ACTION;


-- Parametros que lee el sistema (con `clave`: no se renombran ni se eliminan).
-- Correo semanal del reporte: los destinatarios los carga el Administrador
-- (correos separados por coma); vacio = no se envia.
INSERT INTO "parametros" ("nombre", "valor", "clave")
VALUES ('Reporte semanal', 'Correo con el reporte de la semana anterior (lunes 08:00, hora de Chile).', 'reporte_semanal');

INSERT INTO "parametros" ("padre_id", "nombre", "valor", "clave")
SELECT "id", 'Destinatarios', NULL, 'reporte_semanal.destinatarios' FROM "parametros" WHERE "clave" = 'reporte_semanal';
