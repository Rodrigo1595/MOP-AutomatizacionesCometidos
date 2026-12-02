-- Segunda parte del ajuste al MER (la primera es 20261116120000_persona_y_cometidos_mer):
-- elimina las columnas de antes de `persona`, sin uso desde esa migracion.
--   usuarios:  rut, nombre            (viven en persona)
--   cometidos: origen, rut, solicitante (persona_id; el nombre oficial lo trae RRHH)
--              porcentaje_cometido      (uno por dia en cometido_dias desde 2026-11-17)

-- 1. Verificacion: ningun usuario con RUT puede quedar sin persona. Si algo no
--    calza, la migracion se detiene aqui sin borrar nada.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "usuarios" WHERE "rut" IS NOT NULL AND "persona_id" IS NULL) THEN
    RAISE EXCEPTION 'Hay usuarios con RUT y sin persona: revisar antes de borrar usuarios.rut/nombre.';
  END IF;
END $$;

-- 2. Columnas antiguas (los indices sobre ellas se eliminan con la columna).
ALTER TABLE "usuarios" DROP COLUMN "rut",
DROP COLUMN "nombre";

ALTER TABLE "cometidos" DROP COLUMN "origen",
DROP COLUMN "rut",
DROP COLUMN "solicitante",
DROP COLUMN "porcentaje_cometido";
