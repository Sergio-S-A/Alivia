CREATE TABLE brigadeMemberships (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
    user_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.userId')) VIRTUAL NOT NULL REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED,
    brigade_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.brigadeId')) VIRTUAL NOT NULL REFERENCES brigades(id) DEFERRABLE INITIALLY DEFERRED,
    active INTEGER GENERATED ALWAYS AS (json_extract(data, '$.active')) VIRTUAL NOT NULL CHECK(active IN (0, 1)),
    member_role TEXT GENERATED ALWAYS AS (json_extract(data, '$.role')) VIRTUAL NOT NULL CHECK(member_role IN ('RESPONSIBLE', 'MEMBER'))
) STRICT;
CREATE UNIQUE INDEX brigade_memberships_person ON brigadeMemberships(user_id, brigade_id) WHERE active = 1;
CREATE UNIQUE INDEX brigade_memberships_responsible ON brigadeMemberships(brigade_id) WHERE active = 1 AND member_role = 'RESPONSIBLE';
CREATE INDEX brigade_memberships_brigade ON brigadeMemberships(brigade_id);
CREATE TABLE brigadeAdmissions (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
    applicant_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.applicantId')) VIRTUAL NOT NULL REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX brigade_admissions_applicant ON brigadeAdmissions(applicant_id);
CREATE TABLE responderInvitations (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
    brigade_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.brigadeId')) VIRTUAL REFERENCES brigades(id) DEFERRABLE INITIALLY DEFERRED,
    created_by TEXT GENERATED ALWAYS AS (json_extract(data, '$.createdBy')) VIRTUAL NOT NULL REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX responder_invitations_brigade ON responderInvitations(brigade_id);
CREATE TABLE supervisionAccesses (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
    user_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.userId')) VIRTUAL NOT NULL REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED,
    active INTEGER GENERATED ALWAYS AS (json_extract(data, '$.active')) VIRTUAL NOT NULL CHECK(active IN (0, 1))
) STRICT;
CREATE UNIQUE INDEX supervision_person ON supervisionAccesses(user_id) WHERE active = 1;
