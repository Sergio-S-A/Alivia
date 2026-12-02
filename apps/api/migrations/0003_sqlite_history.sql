CREATE SCHEMA migration;
REVOKE ALL ON SCHEMA migration FROM PUBLIC;

CREATE TABLE migration.sqlite_import (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  snapshot_sha256 text NOT NULL CHECK (snapshot_sha256 ~ '^[a-f0-9]{64}$'),
  mapping_version integer NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE migration.sqlite_archive (
  collection text NOT NULL,
  legacy_id text NOT NULL,
  data jsonb NOT NULL,
  PRIMARY KEY (collection, legacy_id)
);

CREATE TABLE identity.login_aliases (
  username text PRIMARY KEY CHECK (username ~ '^[a-z0-9][a-z0-9._-]{2,31}$'),
  user_id uuid NOT NULL REFERENCES identity.users
);

ALTER TABLE identity.users ALTER COLUMN created_at DROP NOT NULL;

ALTER TABLE logistics.dispatches
  ADD COLUMN legacy_public_code text UNIQUE CHECK (legacy_public_code ~ '^ENV-[A-HJ-NP-Z2-9]{6}$'),
  ALTER COLUMN accepted_by DROP NOT NULL,
  ADD CONSTRAINT dispatch_acceptance CHECK (accepted_by IS NOT NULL OR legacy_public_code IS NOT NULL);

ALTER TABLE logistics.requests
  ADD COLUMN legacy_case_state text CHECK (legacy_case_state IN ('CONCILIACION', 'FINALIZADA'));

ALTER TABLE audit.events ADD COLUMN legacy_id uuid UNIQUE;
