-- Recuperar contraseña (EP-04): codigos equivocados por enlace de recuperacion.
-- Tras 3 fallos del codigo de la app solo se acepta un codigo de recuperacion, y
-- tras 6 en total el enlace deja de servir.

-- AlterTable
ALTER TABLE "tokens_correo" ADD COLUMN     "intentos" INTEGER NOT NULL DEFAULT 0;
