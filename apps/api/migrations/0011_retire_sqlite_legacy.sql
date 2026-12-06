-- 0011: Retirar esquema y columnas heredadas de migración SQLite (plataforma 100 % PostgreSQL).

DROP SCHEMA IF EXISTS migration CASCADE;

ALTER TABLE logistics.dispatches
  DROP CONSTRAINT IF EXISTS dispatch_acceptance,
  ALTER COLUMN accepted_by SET NOT NULL,
  DROP COLUMN IF EXISTS legacy_public_code;

ALTER TABLE logistics.requests
  DROP COLUMN IF EXISTS legacy_case_state;

ALTER TABLE audit.events
  DROP COLUMN IF EXISTS legacy_id;
