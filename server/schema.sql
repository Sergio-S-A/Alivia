CREATE TABLE settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL CHECK(json_valid(value))
) STRICT;

CREATE TABLE store_meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
) STRICT;

CREATE TABLE products (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data))
) STRICT;

CREATE TABLE communes (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data))
) STRICT;

CREATE TABLE brigades (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data))
) STRICT;

CREATE TABLE emergencies (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data))
) STRICT;

CREATE TABLE ngos (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    warehouse_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.warehouseId')) VIRTUAL
        REFERENCES warehouses(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;

CREATE TABLE warehouses (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    ngo_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.ngoId')) VIRTUAL NOT NULL
        REFERENCES ngos(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;

CREATE TABLE users (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    role TEXT GENERATED ALWAYS AS (json_extract(data, '$.role')) VIRTUAL NOT NULL
        CHECK(role IN ('COM', 'ONG', 'BRI', 'DC', 'ADMIN', 'PENDING')),
    entity_id TEXT GENERATED ALWAYS AS (CASE WHEN json_extract(data, '$.active') = 1 THEN json_extract(data, '$.entityId') ELSE NULL END) VIRTUAL,
    email TEXT GENERATED ALWAYS AS (json_extract(data, '$.email')) VIRTUAL UNIQUE
) STRICT;
CREATE UNIQUE INDEX users_single_operational_responsible ON users(role, entity_id) WHERE role = 'BRI';

CREATE TABLE credentials (
    user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id),
    email TEXT UNIQUE,
    salt TEXT NOT NULL CHECK(length(salt) = 32 AND salt NOT GLOB '*[^a-f0-9]*'),
    password_hash TEXT NOT NULL CHECK(length(password_hash) = 128 AND password_hash NOT GLOB '*[^a-f0-9]*'),
    active INTEGER NOT NULL CHECK(active IN (0, 1))
) STRICT;

CREATE TABLE lots (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    ngo_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.ngoId')) VIRTUAL NOT NULL
        REFERENCES ngos(id) DEFERRABLE INITIALLY DEFERRED,
    product_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.productId')) VIRTUAL NOT NULL
        REFERENCES products(id) DEFERRABLE INITIALLY DEFERRED,
    warehouse_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.warehouseId')) VIRTUAL NOT NULL
        REFERENCES warehouses(id) DEFERRABLE INITIALLY DEFERRED,
    physical INTEGER GENERATED ALWAYS AS (json_extract(data, '$.physical')) VIRTUAL NOT NULL,
    reserved INTEGER GENERATED ALWAYS AS (json_extract(data, '$.reserved')) VIRTUAL NOT NULL,
    CHECK(json_type(data, '$.physical') = 'integer' AND json_type(data, '$.reserved') = 'integer'),
    CHECK(physical >= 0 AND reserved >= 0 AND reserved <= physical),
    CHECK(physical <= 9007199254740991 AND reserved <= 9007199254740991)
) STRICT;
CREATE INDEX lots_owner_product ON lots(ngo_id, product_id);

CREATE TABLE requests (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    commune_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.communeId')) VIRTUAL NOT NULL
        REFERENCES communes(id) DEFERRABLE INITIALLY DEFERRED,
    emergency_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.emergencyId')) VIRTUAL
        REFERENCES emergencies(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX requests_community_emergency ON requests(commune_id, emergency_id);

CREATE TABLE proposals (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    request_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.requestId')) VIRTUAL NOT NULL
        REFERENCES requests(id) DEFERRABLE INITIALLY DEFERRED,
    ngo_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.ngoId')) VIRTUAL NOT NULL
        REFERENCES ngos(id) DEFERRABLE INITIALLY DEFERRED,
    warehouse_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.warehouseId')) VIRTUAL NOT NULL
        REFERENCES warehouses(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX proposals_owner_request ON proposals(ngo_id, request_id);

CREATE TABLE assignments (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    proposal_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.proposalId')) VIRTUAL NOT NULL
        REFERENCES proposals(id) DEFERRABLE INITIALLY DEFERRED,
    request_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.requestId')) VIRTUAL NOT NULL
        REFERENCES requests(id) DEFERRABLE INITIALLY DEFERRED,
    ngo_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.ngoId')) VIRTUAL NOT NULL
        REFERENCES ngos(id) DEFERRABLE INITIALLY DEFERRED,
    warehouse_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.warehouseId')) VIRTUAL NOT NULL
        REFERENCES warehouses(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX assignments_owner_request ON assignments(ngo_id, request_id);

CREATE TABLE dispatches (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    assignment_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.assignmentId')) VIRTUAL NOT NULL
        REFERENCES assignments(id) DEFERRABLE INITIALLY DEFERRED,
    request_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.requestId')) VIRTUAL NOT NULL
        REFERENCES requests(id) DEFERRABLE INITIALLY DEFERRED,
    commune_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.communeId')) VIRTUAL NOT NULL
        REFERENCES communes(id) DEFERRABLE INITIALLY DEFERRED,
    ngo_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.ngoId')) VIRTUAL NOT NULL
        REFERENCES ngos(id) DEFERRABLE INITIALLY DEFERRED,
    warehouse_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.warehouseId')) VIRTUAL NOT NULL
        REFERENCES warehouses(id) DEFERRABLE INITIALLY DEFERRED,
    brigade_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.brigadeId')) VIRTUAL NOT NULL
        REFERENCES brigades(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX dispatches_brigade_request ON dispatches(brigade_id, request_id);

CREATE TABLE receipts (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    dispatch_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.dispatchId')) VIRTUAL NOT NULL UNIQUE
        REFERENCES dispatches(id) DEFERRABLE INITIALLY DEFERRED,
    request_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.requestId')) VIRTUAL NOT NULL
        REFERENCES requests(id) DEFERRABLE INITIALLY DEFERRED,
    commune_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.communeId')) VIRTUAL NOT NULL
        REFERENCES communes(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX receipts_community_request ON receipts(commune_id, request_id);

CREATE TABLE audit (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    object_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.objectId')) VIRTUAL,
    occurred_at TEXT GENERATED ALWAYS AS (json_extract(data, '$.at')) VIRTUAL NOT NULL
) STRICT;
CREATE INDEX audit_object_date ON audit(object_id, occurred_at);

CREATE TABLE reports (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data))
) STRICT;

CREATE TABLE caps (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL CHECK(json_valid(value)),
    ngo_id TEXT GENERATED ALWAYS AS (substr(key, 1, instr(key, ':') - 1)) VIRTUAL NOT NULL
        REFERENCES ngos(id) DEFERRABLE INITIALLY DEFERRED,
    product_id TEXT GENERATED ALWAYS AS (substr(key, instr(key, ':') + 1)) VIRTUAL NOT NULL
        REFERENCES products(id) DEFERRABLE INITIALLY DEFERRED,
    CHECK(json_type(value) = 'null' OR (json_type(value) = 'integer' AND json_extract(value, '$') > 0))
) STRICT;

CREATE TABLE responses (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL CHECK(json_valid(value)),
    request_id TEXT GENERATED ALWAYS AS (substr(key, 1, instr(key, ':') - 1)) VIRTUAL NOT NULL
        REFERENCES requests(id) DEFERRABLE INITIALLY DEFERRED,
    ngo_id TEXT GENERATED ALWAYS AS (substr(key, instr(key, ':') + 1)) VIRTUAL NOT NULL
        REFERENCES ngos(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;

CREATE TABLE commands (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL CHECK(json_valid(value)),
    user_id TEXT GENERATED ALWAYS AS (json_extract(value, '$.userId')) VIRTUAL NOT NULL
        REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;

CREATE TABLE processed_events (
    id TEXT PRIMARY KEY NOT NULL,
    ordinal INTEGER NOT NULL
) STRICT;
