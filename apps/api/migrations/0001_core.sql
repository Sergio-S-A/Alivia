CREATE SCHEMA identity;
CREATE SCHEMA org;
CREATE SCHEMA territory;
CREATE SCHEMA logistics;
CREATE SCHEMA audit;

CREATE TYPE org.kind AS ENUM ('COM', 'ONG', 'BRI');

CREATE TABLE identity.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 180),
  username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9][a-z0-9._-]{2,31}$'),
  admin boolean NOT NULL DEFAULT false,
  primary_role org.kind,
  state text NOT NULL DEFAULT 'ACTIVE' CHECK (state IN ('ACTIVE', 'SUSPENDED', 'DELETED')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((primary_role IS NULL) = admin)
);

CREATE TABLE identity.credentials (
  user_id uuid PRIMARY KEY REFERENCES identity.users,
  salt text NOT NULL CHECK (salt ~ '^[a-f0-9]{32}$'),
  password_hash text NOT NULL CHECK (password_hash ~ '^[a-f0-9]{128}$')
);

CREATE TABLE territory.departments (
  code text PRIMARY KEY CHECK (code ~ '^[0-9]{2}$'),
  name text NOT NULL
);
CREATE TABLE territory.provinces (
  code text PRIMARY KEY CHECK (code ~ '^[0-9]{4}$'),
  department_code text NOT NULL REFERENCES territory.departments,
  name text NOT NULL
);
CREATE TABLE territory.districts (
  code text PRIMARY KEY CHECK (code ~ '^[0-9]{6}$'),
  province_code text NOT NULL REFERENCES territory.provinces,
  name text NOT NULL
);

CREATE TABLE org.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind org.kind NOT NULL,
  name text NOT NULL,
  district_code text NOT NULL REFERENCES territory.districts CHECK (district_code LIKE '20%'),
  contact text,
  latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  location_reference text,
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, kind),
  CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CHECK (kind <> 'COM' OR (latitude IS NOT NULL AND location_reference IS NOT NULL))
);
CREATE UNIQUE INDEX org_name_district ON org.organizations (kind, lower(name), district_code);

CREATE TABLE org.memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES org.organizations,
  user_id uuid NOT NULL REFERENCES identity.users,
  responsible boolean NOT NULL DEFAULT false,
  permissions text[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);
CREATE UNIQUE INDEX membership_active ON org.memberships (organization_id, user_id) WHERE active;
CREATE UNIQUE INDEX membership_responsible ON org.memberships (organization_id) WHERE active AND responsible;
CREATE INDEX membership_by_user ON org.memberships (user_id) WHERE active;

CREATE TABLE identity.sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  user_id uuid NOT NULL REFERENCES identity.users,
  membership_id uuid,
  expires_at timestamptz NOT NULL,
  FOREIGN KEY (membership_id, user_id) REFERENCES org.memberships (id, user_id)
);
CREATE INDEX session_by_user ON identity.sessions (user_id);
CREATE INDEX session_expiry ON identity.sessions (expires_at);

CREATE TABLE identity.invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  username text NOT NULL CHECK (username ~ '^[a-z0-9][a-z0-9._-]{2,31}$'),
  kind org.kind NOT NULL,
  organization_id uuid,
  permissions text[] NOT NULL DEFAULT '{}',
  issuer uuid NOT NULL REFERENCES identity.users,
  accepted_by uuid REFERENCES identity.users,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, kind) REFERENCES org.organizations (id, kind)
);

CREATE TABLE org.admissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_id uuid NOT NULL REFERENCES identity.users,
  kind org.kind NOT NULL,
  name text NOT NULL,
  district_code text NOT NULL REFERENCES territory.districts CHECK (district_code LIKE '20%'),
  contact text,
  latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  location_reference text,
  state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING', 'APPROVED', 'REJECTED')),
  reviewed_by uuid REFERENCES identity.users,
  reviewed_at timestamptz,
  reason text,
  organization_id uuid REFERENCES org.organizations,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CHECK (kind <> 'COM' OR (latitude IS NOT NULL AND location_reference IS NOT NULL)),
  CHECK ((state = 'APPROVED') = (organization_id IS NOT NULL))
);
CREATE UNIQUE INDEX admissions_pending ON org.admissions (applicant_id, kind) WHERE state = 'PENDING';
CREATE INDEX admissions_state ON org.admissions (state, created_at, id);

CREATE TABLE org.places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  kind org.kind NOT NULL CHECK (kind IN ('COM', 'ONG')),
  name text NOT NULL,
  function text CHECK (function IN ('Recepción','Distribución')),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  location_reference text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id, kind),
  FOREIGN KEY (organization_id, kind) REFERENCES org.organizations (id, kind),
  CHECK ((kind = 'COM') = (function IS NOT NULL))
);

CREATE TABLE logistics.products (
  id text PRIMARY KEY,
  name text NOT NULL,
  unit text NOT NULL,
  category text NOT NULL,
  expires boolean NOT NULL
);

CREATE TABLE logistics.requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_code text NOT NULL UNIQUE DEFAULT ('ALV-' || upper(replace(gen_random_uuid()::text, '-', ''))),
  community_id uuid NOT NULL,
  community_kind org.kind GENERATED ALWAYS AS ('COM'::org.kind) STORED,
  created_by uuid NOT NULL REFERENCES identity.users,
  center_id uuid,
  destination_name text NOT NULL,
  destination_latitude double precision NOT NULL CHECK (destination_latitude BETWEEN -90 AND 90),
  destination_longitude double precision NOT NULL CHECK (destination_longitude BETWEEN -180 AND 180),
  destination_reference text NOT NULL,
  population integer CHECK (population > 0),
  situation text NOT NULL,
  justification text NOT NULL DEFAULT '',
  duplicate_reason text,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (community_id, community_kind) REFERENCES org.organizations (id, kind),
  FOREIGN KEY (center_id, community_id, community_kind) REFERENCES org.places (id, organization_id, kind)
);
CREATE INDEX requests_community ON logistics.requests (community_id, created_at DESC, id);

CREATE TABLE logistics.request_lines (
  request_id uuid NOT NULL REFERENCES logistics.requests,
  product_id text NOT NULL REFERENCES logistics.products,
  quantity integer NOT NULL CHECK (quantity >= 0),
  PRIMARY KEY (request_id, product_id)
);

CREATE TABLE logistics.request_revisions (
  request_id uuid NOT NULL REFERENCES logistics.requests,
  version integer NOT NULL,
  population integer,
  situation text NOT NULL,
  justification text NOT NULL,
  reason text NOT NULL,
  changed_by uuid NOT NULL REFERENCES identity.users,
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, version)
);
CREATE TABLE logistics.request_revision_lines (
  request_id uuid NOT NULL,
  version integer NOT NULL,
  product_id text NOT NULL REFERENCES logistics.products,
  quantity integer NOT NULL CHECK (quantity >= 0),
  PRIMARY KEY (request_id, version, product_id),
  FOREIGN KEY (request_id, version) REFERENCES logistics.request_revisions
);

CREATE TABLE logistics.lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ngo_id uuid NOT NULL,
  ngo_kind org.kind GENERATED ALWAYS AS ('ONG'::org.kind) STORED,
  warehouse_id uuid NOT NULL,
  product_id text NOT NULL REFERENCES logistics.products,
  batch text NOT NULL DEFAULT 'Sin lote',
  expiry date,
  condition text NOT NULL DEFAULT 'APTO' CHECK (condition IN ('APTO','CUARENTENA','DANADO','VENCIDO')),
  physical integer NOT NULL CHECK (physical >= 0),
  reserved integer NOT NULL DEFAULT 0 CHECK (reserved BETWEEN 0 AND physical),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, warehouse_id, product_id),
  FOREIGN KEY (warehouse_id, ngo_id, ngo_kind) REFERENCES org.places (id, organization_id, kind)
);
CREATE INDEX lots_available ON logistics.lots (warehouse_id, product_id, expiry, created_at, id)
  WHERE condition = 'APTO' AND physical > reserved;

CREATE TABLE logistics.caps (
  ngo_id uuid NOT NULL REFERENCES org.organizations,
  product_id text NOT NULL REFERENCES logistics.products,
  max_quantity integer NOT NULL CHECK (max_quantity > 0),
  PRIMARY KEY (ngo_id, product_id)
);

CREATE TABLE logistics.assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES logistics.requests,
  ngo_id uuid NOT NULL,
  ngo_kind org.kind GENERATED ALWAYS AS ('ONG'::org.kind) STORED,
  warehouse_id uuid NOT NULL,
  origin_name text NOT NULL,
  origin_latitude double precision NOT NULL,
  origin_longitude double precision NOT NULL,
  origin_reference text NOT NULL,
  created_by uuid NOT NULL REFERENCES identity.users,
  prepared_by uuid REFERENCES identity.users,
  prepared_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  state text NOT NULL DEFAULT 'RESERVADA' CHECK (state IN ('RESERVADA','PREPARADA','ASUMIDA','EN_ENTREGA','RECIBIDA','CON_INCIDENCIA','LIBERADA')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, request_id, warehouse_id),
  FOREIGN KEY (warehouse_id, ngo_id, ngo_kind) REFERENCES org.places (id, organization_id, kind)
);
CREATE INDEX assignments_request ON logistics.assignments (request_id, created_at, id);
CREATE INDEX assignments_prepared ON logistics.assignments (prepared_at, id) WHERE state = 'PREPARADA';

CREATE TABLE logistics.assignment_lines (
  assignment_id uuid NOT NULL,
  request_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  product_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  released integer NOT NULL DEFAULT 0 CHECK (released BETWEEN 0 AND quantity),
  PRIMARY KEY (assignment_id, product_id),
  UNIQUE (assignment_id, warehouse_id, product_id),
  FOREIGN KEY (assignment_id, request_id, warehouse_id) REFERENCES logistics.assignments (id, request_id, warehouse_id),
  FOREIGN KEY (request_id, product_id) REFERENCES logistics.request_lines
);
CREATE INDEX assignment_lines_balance ON logistics.assignment_lines (request_id, product_id);

CREATE TABLE logistics.allocations (
  assignment_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  product_id text NOT NULL,
  lot_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  withdrawn integer NOT NULL DEFAULT 0 CHECK (withdrawn >= 0),
  released integer NOT NULL DEFAULT 0 CHECK (released >= 0),
  PRIMARY KEY (assignment_id, lot_id),
  FOREIGN KEY (assignment_id, warehouse_id, product_id) REFERENCES logistics.assignment_lines (assignment_id, warehouse_id, product_id),
  FOREIGN KEY (lot_id, warehouse_id, product_id) REFERENCES logistics.lots (id, warehouse_id, product_id),
  CHECK (withdrawn + released <= quantity)
);

CREATE TABLE logistics.dispatches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL UNIQUE REFERENCES logistics.assignments,
  brigade_id uuid NOT NULL,
  brigade_kind org.kind GENERATED ALWAYS AS ('BRI'::org.kind) STORED,
  accepted_by uuid NOT NULL REFERENCES identity.users,
  state text NOT NULL DEFAULT 'AUTORIZADO' CHECK (state IN ('AUTORIZADO','EN_TRANSITO','LLEGADA_REGISTRADA','INTERRUMPIDO','RETIRO_IMPOSIBLE','DEVUELTO','CONCILIADO','CANCELADO')),
  verified_at timestamptz,
  verified_available boolean,
  verified_source text,
  verified_location text,
  withdrawn_at timestamptz,
  arrived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  UNIQUE (id, assignment_id),
  FOREIGN KEY (brigade_id, brigade_kind) REFERENCES org.organizations (id, kind)
);
CREATE INDEX dispatch_brigade ON logistics.dispatches (brigade_id, created_at DESC, id);

CREATE TABLE logistics.dispatch_lines (
  dispatch_id uuid NOT NULL,
  assignment_id uuid NOT NULL,
  product_id text NOT NULL,
  sent integer NOT NULL DEFAULT 0 CHECK (sent >= 0),
  returned integer NOT NULL DEFAULT 0 CHECK (returned >= 0),
  lost integer NOT NULL DEFAULT 0 CHECK (lost >= 0),
  PRIMARY KEY (dispatch_id, product_id),
  FOREIGN KEY (dispatch_id, assignment_id) REFERENCES logistics.dispatches (id, assignment_id),
  FOREIGN KEY (assignment_id, product_id) REFERENCES logistics.assignment_lines,
  CHECK (returned + lost <= sent)
);

CREATE TABLE logistics.handoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispatch_id uuid NOT NULL REFERENCES logistics.dispatches,
  from_brigade uuid NOT NULL REFERENCES org.organizations,
  to_brigade uuid NOT NULL REFERENCES org.organizations,
  reason text NOT NULL,
  location text NOT NULL,
  accepted_by uuid REFERENCES identity.users,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_brigade <> to_brigade)
);
CREATE UNIQUE INDEX handoff_pending ON logistics.handoffs (dispatch_id) WHERE accepted_by IS NULL;

CREATE TABLE logistics.returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispatch_id uuid NOT NULL REFERENCES logistics.dispatches,
  reason text NOT NULL,
  location text NOT NULL,
  requested_by uuid NOT NULL REFERENCES identity.users,
  accepted_by uuid REFERENCES identity.users,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, dispatch_id)
);
CREATE UNIQUE INDEX return_pending ON logistics.returns (dispatch_id) WHERE accepted_by IS NULL;
CREATE TABLE logistics.return_lines (
  return_id uuid NOT NULL,
  dispatch_id uuid NOT NULL,
  product_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (return_id, product_id),
  FOREIGN KEY (return_id, dispatch_id) REFERENCES logistics.returns (id, dispatch_id),
  FOREIGN KEY (dispatch_id, product_id) REFERENCES logistics.dispatch_lines
);

CREATE TABLE logistics.receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispatch_id uuid NOT NULL UNIQUE REFERENCES logistics.dispatches,
  confirmed_by uuid NOT NULL REFERENCES identity.users,
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  final boolean NOT NULL DEFAULT false,
  observation text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  UNIQUE (id, dispatch_id)
);
CREATE TABLE logistics.receipt_lines (
  receipt_id uuid NOT NULL,
  dispatch_id uuid NOT NULL,
  product_id text NOT NULL,
  conforming integer NOT NULL CHECK (conforming >= 0),
  damaged integer NOT NULL CHECK (damaged >= 0),
  wrong integer NOT NULL CHECK (wrong >= 0),
  missing integer NOT NULL CHECK (missing >= 0),
  excluded_before integer NOT NULL DEFAULT 0 CHECK (excluded_before >= 0),
  reason text NOT NULL DEFAULT '',
  PRIMARY KEY (receipt_id, product_id),
  FOREIGN KEY (receipt_id, dispatch_id) REFERENCES logistics.receipts (id, dispatch_id),
  FOREIGN KEY (dispatch_id, product_id) REFERENCES logistics.dispatch_lines
);

CREATE TABLE logistics.replacements (
  receipt_id uuid NOT NULL,
  product_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  reserved integer NOT NULL DEFAULT 0 CHECK (reserved BETWEEN 0 AND quantity),
  reason text NOT NULL,
  created_by uuid NOT NULL REFERENCES identity.users,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (receipt_id, product_id),
  FOREIGN KEY (receipt_id, product_id) REFERENCES logistics.receipt_lines
);

CREATE TABLE logistics.replacement_allocations (
  assignment_id uuid NOT NULL,
  receipt_id uuid NOT NULL,
  product_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  released integer NOT NULL DEFAULT 0 CHECK (released BETWEEN 0 AND quantity),
  PRIMARY KEY (assignment_id, receipt_id, product_id),
  FOREIGN KEY (assignment_id, product_id) REFERENCES logistics.assignment_lines,
  FOREIGN KEY (receipt_id, product_id) REFERENCES logistics.replacements
);

CREATE TABLE logistics.evidence_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispatch_id uuid NOT NULL REFERENCES logistics.dispatches,
  receipt_id uuid,
  uploaded_by uuid NOT NULL REFERENCES identity.users,
  file_name text NOT NULL,
  storage_key text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp','application/pdf')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 1500000),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  FOREIGN KEY (receipt_id, dispatch_id) REFERENCES logistics.receipts (id, dispatch_id)
);
CREATE INDEX evidence_by_receipt ON logistics.evidence_files (receipt_id) WHERE receipt_id IS NOT NULL;

CREATE TABLE audit.events (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid REFERENCES identity.users,
  actor_role text NOT NULL,
  organization_id uuid REFERENCES org.organizations,
  event_type text NOT NULL,
  entity_id uuid NOT NULL,
  request_id uuid REFERENCES logistics.requests,
  public_category text CHECK (public_category IN ('solicitudes','aportes','traslados','entregas','incidencias')),
  data jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_by_request ON audit.events (request_id, seq DESC) WHERE request_id IS NOT NULL;
CREATE INDEX audit_public ON audit.events (seq DESC) WHERE public_category IS NOT NULL;
CREATE FUNCTION audit.reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La auditoría admite solo inserciones';
END;
$$;
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON audit.events
  FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_change();
REVOKE UPDATE, DELETE, TRUNCATE ON audit.events FROM PUBLIC;

CREATE TABLE audit.idempotency (
  key text PRIMARY KEY CHECK (key ~ '^[a-zA-Z0-9-]{8,100}$'),
  actor_id uuid NOT NULL REFERENCES identity.users,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idempotency_age ON audit.idempotency (created_at);

CREATE VIEW logistics.request_balances AS
WITH committed AS (
  SELECT request_id, product_id, sum(quantity - released) AS quantity
  FROM logistics.assignment_lines GROUP BY request_id, product_id
), received AS (
  SELECT a.request_id, l.product_id, sum(l.conforming) AS quantity
  FROM logistics.receipt_lines l
  JOIN logistics.dispatches d ON d.id = l.dispatch_id
  JOIN logistics.assignments a ON a.id = d.assignment_id
  GROUP BY a.request_id, l.product_id
), replacement AS (
  SELECT a.request_id, r.product_id, sum(r.quantity) AS quantity
  FROM logistics.replacements r
  JOIN logistics.receipts x ON x.id = r.receipt_id
  JOIN logistics.dispatches d ON d.id = x.dispatch_id
  JOIN logistics.assignments a ON a.id = d.assignment_id
  GROUP BY a.request_id, r.product_id
)
SELECT l.request_id, l.product_id, l.quantity,
  greatest(coalesce(c.quantity, 0) - coalesce(p.quantity, 0), 0) AS committed,
  coalesce(r.quantity, 0) AS received,
  l.quantity - greatest(coalesce(c.quantity, 0) - coalesce(p.quantity, 0), 0) AS pending
FROM logistics.request_lines l
LEFT JOIN committed c USING (request_id, product_id)
LEFT JOIN received r USING (request_id, product_id)
LEFT JOIN replacement p USING (request_id, product_id);
