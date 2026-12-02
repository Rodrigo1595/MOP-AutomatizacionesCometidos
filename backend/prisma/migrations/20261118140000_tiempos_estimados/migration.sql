-- Tiempos por sistema de los cometidos ya procesados (2026-11-18). El RPA mide
-- cuanto tarda en RRHH, SSD y Firmador desde este cambio; los de antes no tienen
-- ese dato. Se estiman repartiendo su tiempo de proceso (min_total, corregido por
-- 20261118130000_recalcular_tiempos) segun los pasos del RPA en cada sistema:
-- RRHH 15, SSD 10, Firmador 7 (de 32), asi las tres etapas suman el tiempo total.
-- Solo los que llegaron a firma (los que cuenta el panel) y sin ningun tiempo
-- por sistema. Solo datos: no cambia el esquema.

UPDATE "cometidos"
SET "min_rrhh" = "min_total" * 15 / 32,
    "min_ssd" = "min_total" * 10 / 32,
    "min_firma" = "min_total" * 7 / 32
WHERE "estado" IN ('en_firma', 'firmado')
  AND "min_total" IS NOT NULL
  AND "min_rrhh" IS NULL AND "min_ssd" IS NULL AND "min_firma" IS NULL;
