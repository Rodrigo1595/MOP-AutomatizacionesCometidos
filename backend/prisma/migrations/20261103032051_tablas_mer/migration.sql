-- AlterTable
ALTER TABLE "ejecuciones" ADD COLUMN     "hash_sha256" CHAR(64),
ADD COLUMN     "tamano_bytes" INTEGER,
ADD COLUMN     "total_filas" INTEGER,
ADD COLUMN     "usuario_id" INTEGER;

-- CreateTable
CREATE TABLE "estados_proceso" (
    "id" BIGSERIAL NOT NULL,
    "cometido_id" INTEGER NOT NULL,
    "etapa" VARCHAR NOT NULL,
    "detalle" TEXT,
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "estados_proceso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "log_operaciones" (
    "id" BIGSERIAL NOT NULL,
    "cometido_id" INTEGER NOT NULL,
    "sistema" VARCHAR NOT NULL,
    "resultado" VARCHAR NOT NULL,
    "intento" SMALLINT NOT NULL,
    "detalle" TEXT,
    "reporte_id" INTEGER,
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "log_operaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alertas" (
    "id" BIGSERIAL NOT NULL,
    "cometido_id" INTEGER NOT NULL,
    "operacion_id" BIGINT,
    "tipo" VARCHAR NOT NULL,
    "mensaje" TEXT NOT NULL,
    "creada_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atendida_por" INTEGER,
    "atendida_en" TIMESTAMPTZ(6),

    CONSTRAINT "alertas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reportes_diarios" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "estado" VARCHAR NOT NULL,
    "total_exitosas" INTEGER NOT NULL,
    "total_errores" INTEGER NOT NULL,
    "enviado_en" TIMESTAMPTZ(6),
    "id_mensaje_proveedor" VARCHAR,
    "error_envio" TEXT,
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reportes_diarios_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "estados_proceso_cometido_id_idx" ON "estados_proceso"("cometido_id");

-- CreateIndex
CREATE INDEX "log_operaciones_cometido_id_idx" ON "log_operaciones"("cometido_id");

-- CreateIndex
CREATE INDEX "log_operaciones_reporte_id_idx" ON "log_operaciones"("reporte_id");

-- CreateIndex
CREATE INDEX "alertas_cometido_id_idx" ON "alertas"("cometido_id");

-- CreateIndex
CREATE UNIQUE INDEX "reportes_diarios_fecha_key" ON "reportes_diarios"("fecha");

-- AddForeignKey
ALTER TABLE "ejecuciones" ADD CONSTRAINT "ejecuciones_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "estados_proceso" ADD CONSTRAINT "estados_proceso_cometido_id_fkey" FOREIGN KEY ("cometido_id") REFERENCES "cometidos"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "log_operaciones" ADD CONSTRAINT "log_operaciones_cometido_id_fkey" FOREIGN KEY ("cometido_id") REFERENCES "cometidos"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "log_operaciones" ADD CONSTRAINT "log_operaciones_reporte_id_fkey" FOREIGN KEY ("reporte_id") REFERENCES "reportes_diarios"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "alertas" ADD CONSTRAINT "alertas_cometido_id_fkey" FOREIGN KEY ("cometido_id") REFERENCES "cometidos"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "alertas" ADD CONSTRAINT "alertas_operacion_id_fkey" FOREIGN KEY ("operacion_id") REFERENCES "log_operaciones"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "alertas" ADD CONSTRAINT "alertas_atendida_por_fkey" FOREIGN KEY ("atendida_por") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
