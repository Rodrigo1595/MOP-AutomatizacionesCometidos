-- MFA TOTP (EP-04): secreto cifrado (AES-256-GCM con MFA_ENC_KEY), secreto
-- pendiente para enrolar o cambiar de telefono sin perder el activo, ultimo paso
-- aceptado (anti-reutilizacion) y codigos de recuperacion de un solo uso (HMAC).
-- Nadie queda enrolado: con MFA_OBLIGATORIO cada usuario se enrola en su proximo login.

-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "totp_activo_desde" TIMESTAMPTZ(6),
ADD COLUMN     "totp_secreto" VARCHAR(200),
ADD COLUMN     "totp_secreto_pendiente" VARCHAR(200),
ADD COLUMN     "totp_ultimo_paso" BIGINT;

-- CreateTable
CREATE TABLE "codigos_recuperacion" (
    "id" SERIAL NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "hash" CHAR(64) NOT NULL,
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usado_en" TIMESTAMPTZ(6),

    CONSTRAINT "codigos_recuperacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "codigos_recuperacion_usuario_id_idx" ON "codigos_recuperacion"("usuario_id");

-- AddForeignKey
ALTER TABLE "codigos_recuperacion" ADD CONSTRAINT "codigos_recuperacion_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

