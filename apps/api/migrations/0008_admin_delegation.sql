-- 0008: Gestores administrativos delegados (OPERATOR) y soporte de auditoría resumida para ROOT.

ALTER TABLE identity.users
  ADD COLUMN IF NOT EXISTS admin_level text;

UPDATE identity.users
  SET admin_level = 'ROOT'
  WHERE admin = true AND admin_level IS NULL;

ALTER TABLE identity.users
  DROP CONSTRAINT IF EXISTS users_admin_level_check,
  ADD CONSTRAINT users_admin_level_check
    CHECK (
      (admin = false AND admin_level IS NULL)
      OR (admin = true AND admin_level IN ('ROOT', 'OPERATOR'))
    );

ALTER TABLE identity.invitations
  ALTER COLUMN kind DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS invite_admin_level text;

ALTER TABLE identity.invitations
  DROP CONSTRAINT IF EXISTS invitations_admin_level_check,
  ADD CONSTRAINT invitations_admin_level_check
    CHECK (
      (invite_admin_level IS NULL AND kind IS NOT NULL)
      OR (
        invite_admin_level = 'OPERATOR'
        AND kind IS NULL
        AND organization_id IS NULL
        AND succession = false
        AND cardinality(permissions) = 0
      )
    );

CREATE INDEX IF NOT EXISTS invitations_pending_operator_idx
  ON identity.invitations (lower(username), expires_at)
  WHERE invite_admin_level = 'OPERATOR' AND accepted_by IS NULL AND revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS audit_events_actor_seq_idx
  ON audit.events (actor_id, seq DESC)
  WHERE actor_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS audit_events_type_seq_idx
  ON audit.events (event_type, seq DESC);
