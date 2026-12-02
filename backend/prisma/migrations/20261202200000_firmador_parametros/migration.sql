-- Personas del flujo de firmas en Firmador, por ambiente (2026-12-02). Antes vivian
-- solo en FIRMADOR_PERSONAS del .env de n8n, que sigue de respaldo si no hay ninguna.
--   Firmador (produccion|QA) › Aprobador › [personas]
--                            › Firmante  › [personas]
-- Los grupos llevan `clave` (los lee el backend: no se renombran ni se eliminan);
-- las personas no, y se agregan o quitan desde la app. Produccion parte vacia (las
-- personas reales las carga el Administrador); QA con las personas ficticias de
-- legacy-mocks.
INSERT INTO "parametros" ("nombre", "valor", "clave")
VALUES
  ('Firmador (producción)', 'Personas del flujo de firmas, en orden: aprobadores y luego firmantes. Vacío = las del .env de n8n.', 'firmador.produccion'),
  ('Firmador (QA)', 'Personas del flujo de firmas en el ambiente QA (Firmador simulado).', 'firmador.qa');

INSERT INTO "parametros" ("padre_id", "nombre", "valor", "clave")
SELECT p."id", r."nombre", r."valor", p."clave" || '.' || r."sufijo"
FROM "parametros" p
CROSS JOIN (VALUES
  ('Aprobador', 'aprobador', 'Una persona por registro, con el nombre como aparece en Firmador.'),
  ('Firmante', 'firmante', 'Una persona por registro, en el orden en que firman.')
) AS r("nombre", "sufijo", "valor")
WHERE p."clave" IN ('firmador.produccion', 'firmador.qa');

INSERT INTO "parametros" ("padre_id", "nombre")
SELECT p."id", x."nombre"
FROM "parametros" p
JOIN (VALUES
  ('firmador.qa.aprobador', 1, 'ANA MARIA SOTO VERA'),
  ('firmador.qa.firmante', 1, 'JORGE PEREZ LAGOS'),
  ('firmador.qa.firmante', 2, 'CLAUDIA ROJAS MUNOZ')
) AS x("clave", "orden", "nombre") ON x."clave" = p."clave"
ORDER BY x."clave", x."orden";
