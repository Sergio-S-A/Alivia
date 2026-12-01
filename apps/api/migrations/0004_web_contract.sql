CREATE TABLE identity.installation (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  id uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO identity.installation DEFAULT VALUES;

ALTER TABLE identity.login_aliases ADD COLUMN access_type org.kind;
ALTER TABLE identity.users ADD COLUMN extra_roles org.kind[] NOT NULL DEFAULT '{}';
ALTER TABLE identity.invitations
  ADD COLUMN succession boolean NOT NULL DEFAULT false,
  ADD COLUMN succession_version integer,
  ADD COLUMN succession_reason text,
  ADD CHECK (NOT succession OR (organization_id IS NOT NULL AND succession_version IS NOT NULL AND succession_reason IS NOT NULL));
ALTER TABLE org.organizations ADD COLUMN population integer CHECK (population > 0);
ALTER TABLE org.organizations ADD COLUMN locality text;
ALTER TABLE org.admissions ADD COLUMN population integer CHECK (population > 0);
ALTER TABLE org.admissions ADD COLUMN locality text;
