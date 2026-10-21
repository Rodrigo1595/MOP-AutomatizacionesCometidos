-- Migracion inicial: el mismo esquema que el backend creaba al arrancar antes de
-- Prisma (CREATE TABLE IF NOT EXISTS en src/db/schema.js). Es idempotente a
-- proposito: en una BD que ya tiene las tablas (produccion, volumenes locales de
-- desarrollo) no cambia nada y solo queda registrada en _prisma_migrations.
-- No editar: Prisma guarda el checksum. Los cambios van en migraciones nuevas.

  CREATE TABLE IF NOT EXISTS ejecuciones (
    id          SERIAL PRIMARY KEY,
    archivo     TEXT,
    estado      TEXT NOT NULL DEFAULT 'en_proceso',
    creada      TIMESTAMPTZ NOT NULL DEFAULT now(),
    terminada   TIMESTAMPTZ,
    duracion_ms INTEGER,
    error       TEXT
  );
  CREATE TABLE IF NOT EXISTS cometidos (
    id                SERIAL PRIMARY KEY,
    ejecucion_id      INTEGER REFERENCES ejecuciones(id) ON DELETE SET NULL,
    origen            TEXT NOT NULL,
    fecha             TIMESTAMPTZ NOT NULL,
    rut               TEXT,
    solicitante       TEXT,
    unidad            TEXT,
    numero_proceso    TEXT,
    numero_cometido   TEXT,
    numero_expediente TEXT,
    estado            TEXT NOT NULL,
    monto             INTEGER,
    min_rrhh          REAL,
    min_ssd           REAL,
    min_firma         REAL,
    min_total         REAL,
    excepcion         TEXT
  );
  CREATE INDEX IF NOT EXISTS cometidos_fecha_idx ON cometidos (fecha);
  CREATE INDEX IF NOT EXISTS cometidos_numero_idx ON cometidos (numero_cometido);

  CREATE TABLE IF NOT EXISTS roles (
    id          SERIAL PRIMARY KEY,
    nombre      VARCHAR(50) NOT NULL UNIQUE,
    descripcion TEXT
  );
  INSERT INTO roles (nombre, descripcion) VALUES
    ('Administrador', 'Acceso total, incluida la administración de usuarios'),
    ('Supervisor',    'Revisa cargas, excepciones y KPIs'),
    ('Analista RRHH', 'Sube archivos de cometidos y revisa su resultado'),
    ('Consulta',      'Solo lectura')
  ON CONFLICT (nombre) DO NOTHING;
  CREATE TABLE IF NOT EXISTS usuarios (
    id                SERIAL PRIMARY KEY,
    rol_id            INTEGER NOT NULL REFERENCES roles(id),
    rut               VARCHAR(12) UNIQUE,
    nombre            VARCHAR(150) NOT NULL,
    email             VARCHAR(254) NOT NULL UNIQUE CHECK (email = lower(email)),
    unidad            VARCHAR(100),
    password_hash     VARCHAR(100) NOT NULL,
    activo            BOOLEAN NOT NULL DEFAULT true,
    intentos_fallidos SMALLINT NOT NULL DEFAULT 0,
    bloqueado_hasta   TIMESTAMPTZ,
    ultimo_acceso     TIMESTAMPTZ,
    creado_en         TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
  );
