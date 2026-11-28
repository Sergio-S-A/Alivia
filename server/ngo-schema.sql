CREATE TABLE ngoMemberships (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
    user_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.userId')) VIRTUAL NOT NULL REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED,
    ngo_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.ngoId')) VIRTUAL NOT NULL REFERENCES ngos(id) DEFERRABLE INITIALLY DEFERRED,
    active INTEGER GENERATED ALWAYS AS (json_extract(data, '$.active')) VIRTUAL NOT NULL CHECK(active IN (0, 1)),
    member_role TEXT GENERATED ALWAYS AS (json_extract(data, '$.role')) VIRTUAL NOT NULL CHECK(member_role IN ('RESPONSIBLE', 'MEMBER'))
) STRICT;
CREATE UNIQUE INDEX ngo_memberships_person ON ngoMemberships(user_id, ngo_id) WHERE active = 1;
CREATE UNIQUE INDEX ngo_memberships_responsible ON ngoMemberships(ngo_id) WHERE active = 1 AND member_role = 'RESPONSIBLE';
CREATE INDEX ngo_memberships_organization ON ngoMemberships(ngo_id);
CREATE TABLE ngoAdmissions (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
    applicant_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.applicantId')) VIRTUAL NOT NULL REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX ngo_admissions_applicant ON ngoAdmissions(applicant_id);
CREATE TABLE ngoInvitations (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
    ngo_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.ngoId')) VIRTUAL REFERENCES ngos(id) DEFERRABLE INITIALLY DEFERRED,
    created_by TEXT GENERATED ALWAYS AS (json_extract(data, '$.createdBy')) VIRTUAL NOT NULL REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX ngo_invitations_organization ON ngoInvitations(ngo_id);
