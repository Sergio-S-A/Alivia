-- 0015: Optimización de escala nacional (25 departamentos, 1,890 distritos).
-- 1) Persistir point_within_reference al guardar organizaciones y admisiones para evitar
--    descompresión y cálculos punto-en-polígono en cada lectura de /api/workspace.
-- 2) Índices compuestos y parciales orientados a filtros departamentales (UBIGEO left(district_code, 2))
--    y consultas públicas/operativas de alto volumen.

ALTER TABLE org.organizations
  ADD COLUMN IF NOT EXISTS point_within_reference boolean;

ALTER TABLE org.admissions
  ADD COLUMN IF NOT EXISTS point_within_reference boolean;

CREATE INDEX IF NOT EXISTS org_organizations_dept_kind_idx
  ON org.organizations (left(district_code, 2), kind)
  WHERE active;

CREATE INDEX IF NOT EXISTS org_organizations_district_idx
  ON org.organizations (district_code);

CREATE INDEX IF NOT EXISTS org_admissions_dept_state_idx
  ON org.admissions (left(district_code, 2), state, created_at DESC);

CREATE INDEX IF NOT EXISTS org_places_org_kind_idx
  ON org.places (organization_id, kind, created_at, id);

CREATE INDEX IF NOT EXISTS logistics_requests_community_created_idx
  ON logistics.requests (community_id, created_at DESC, id);

CREATE INDEX IF NOT EXISTS logistics_requests_created_idx
  ON logistics.requests (created_at DESC, id);

CREATE INDEX IF NOT EXISTS audit_events_public_occurred_idx
  ON audit.events (occurred_at DESC, seq DESC)
  WHERE public_category IS NOT NULL AND request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS audit_events_request_seq_idx
  ON audit.events (request_id, seq)
  WHERE request_id IS NOT NULL;
