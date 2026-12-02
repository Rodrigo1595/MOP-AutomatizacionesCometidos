-- El correo del reporte pasa a los viernes a las 19:00 (decision del cliente, 2026-12-02).
-- Solo cambia la descripcion si nadie la edito desde la app.
UPDATE "parametros"
SET "valor" = 'Correo con el reporte de lunes a viernes de la semana (viernes 19:00, hora de Chile).'
WHERE "clave" = 'reporte_semanal'
  AND "valor" = 'Correo con el reporte de la semana anterior (lunes 08:00, hora de Chile).';
