CREATE TABLE memberships (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    user_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.userId')) VIRTUAL NOT NULL REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED,
    commune_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.communeId')) VIRTUAL NOT NULL REFERENCES communes(id) DEFERRABLE INITIALLY DEFERRED,
    active INTEGER GENERATED ALWAYS AS (json_extract(data, '$.active')) VIRTUAL NOT NULL CHECK(active IN (0, 1)),
    member_role TEXT GENERATED ALWAYS AS (json_extract(data, '$.role')) VIRTUAL NOT NULL CHECK(member_role IN ('REPRESENTATIVE', 'COLLABORATOR'))
) STRICT;
CREATE UNIQUE INDEX memberships_active_person ON memberships(user_id, commune_id) WHERE active = 1;
CREATE UNIQUE INDEX memberships_representative ON memberships(commune_id) WHERE active = 1 AND member_role = 'REPRESENTATIVE';
CREATE INDEX memberships_community ON memberships(commune_id);

CREATE TABLE admissions (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    applicant_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.applicantId')) VIRTUAL NOT NULL REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX admissions_applicant ON admissions(applicant_id);

CREATE TABLE invitations (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    commune_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.communeId')) VIRTUAL REFERENCES communes(id) DEFERRABLE INITIALLY DEFERRED,
    created_by TEXT GENERATED ALWAYS AS (json_extract(data, '$.createdBy')) VIRTUAL NOT NULL REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX invitations_community ON invitations(commune_id);

CREATE TABLE centers (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    commune_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.communeId')) VIRTUAL NOT NULL REFERENCES communes(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX centers_community ON centers(commune_id);
