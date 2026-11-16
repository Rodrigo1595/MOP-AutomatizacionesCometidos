-- Verificacion de correo por invitacion (EP-04): el administrador ya no escribe
-- la clave de nadie; la persona la define con un enlace de un solo uso enviado a
-- su correo, y eso prueba que el correo es suyo.
ALTER TABLE "usuarios" ADD COLUMN     "email_verificado_en" TIMESTAMPTZ(6),
ADD COLUMN     "sesiones_desde" TIMESTAMPTZ(6),
ALTER COLUMN "password_hash" DROP NOT NULL;

-- Los usuarios que ya existen los creo un administrador a mano y ya entran al
-- sistema: se dan por verificados (decidido 2026-11-16).
UPDATE "usuarios" SET "email_verificado_en" = "creado_en" WHERE "email_verificado_en" IS NULL;

-- CreateTable
CREATE TABLE "tokens_correo" (
    "id" SERIAL NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "tipo" VARCHAR(20) NOT NULL,
    "hash" CHAR(64) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "creado_por" INTEGER,
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expira_en" TIMESTAMPTZ(6) NOT NULL,
    "usado_en" TIMESTAMPTZ(6),

    CONSTRAINT "tokens_correo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tokens_correo_hash_key" ON "tokens_correo"("hash");

-- CreateIndex
CREATE INDEX "tokens_correo_usuario_id_idx" ON "tokens_correo"("usuario_id");

-- CreateIndex
CREATE INDEX "tokens_correo_creado_en_idx" ON "tokens_correo"("creado_en");

-- AddForeignKey
ALTER TABLE "tokens_correo" ADD CONSTRAINT "tokens_correo_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
