-- Recalcula los tiempos de proceso (2026-11-18). El `duracionMs` que mandaba n8n
-- llegaba en 0-2 ms (el nodo "Armar resultado" no encontraba el `inicio` de
-- "Preparar"), asi que ejecuciones.duracion_ms quedaba vacio o casi 0 y el
-- dashboard mostraba "Tiempo promedio de proceso: 0.0 min". Desde ahora la mide
-- el backend (de la subida a la llegada del resultado); aqui se recalculan las ya
-- guardadas con esas mismas marcas. Solo datos: no cambia el esquema.
-- Solo las cargas cuyo resultado llego (terminada / con_errores): las que nunca
-- llegaron a n8n (estado error) no son tiempo de proceso.

UPDATE "ejecuciones"
SET "duracion_ms" = round(extract(epoch FROM "terminada" - "creada") * 1000)::integer
WHERE "terminada" IS NOT NULL
  AND "terminada" >= "creada"
  AND "estado" IN ('terminada', 'con_errores');

UPDATE "cometidos" c
SET "min_total" = e."duracion_ms" / 60000.0 / n."total"
FROM "ejecuciones" e,
     (SELECT "ejecucion_id", count(*) AS "total" FROM "cometidos" GROUP BY "ejecucion_id") n
WHERE c."ejecucion_id" = e."id"
  AND n."ejecucion_id" = e."id"
  AND e."duracion_ms" IS NOT NULL
  AND e."terminada" IS NOT NULL
  AND e."estado" IN ('terminada', 'con_errores');
