-- =============================================================================
-- NoheMI · Bootstrap de roles PostgreSQL (ejecutar UNA vez como superusuario/DBA,
-- ANTES de `prisma migrate deploy`). Cambiar contraseñas por secretos del vault.
--
--   nohemi_owner : dueño de esquemas/tablas. Solo lo usan las migraciones.
--   nohemi_app   : rol de la API. Sin DDL, sin UPDATE/DELETE/TRUNCATE en `audit`.
--   nohemi_bi    : solo lectura (réplica de lectura / dashboard BI, RF-28).
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_owner') THEN
    CREATE ROLE nohemi_owner LOGIN PASSWORD 'change_me_owner';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_app') THEN
    CREATE ROLE nohemi_app LOGIN PASSWORD 'change_me_app' NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_bi') THEN
    CREATE ROLE nohemi_bi LOGIN PASSWORD 'change_me_bi' NOINHERIT;
  END IF;
END $$;

-- La base debe pertenecer al owner (crearla si no existe):
--   CREATE DATABASE nohemi OWNER nohemi_owner ENCODING 'UTF8';
-- Las extensiones pg_trgm/unaccent requieren privilegio de creación: en PG16
-- son "trusted", por lo que el owner de la base puede crearlas.
