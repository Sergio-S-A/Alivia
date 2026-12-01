CREATE UNIQUE INDEX IF NOT EXISTS login_aliases_user_access_type_uidx
  ON identity.login_aliases (user_id, access_type)
  WHERE access_type IS NOT NULL;

CREATE INDEX IF NOT EXISTS receipt_lines_dispatch_idx
  ON logistics.receipt_lines (dispatch_id);

CREATE INDEX IF NOT EXISTS lots_ngo_created_idx
  ON logistics.lots (ngo_id, created_at DESC, id);

CREATE INDEX IF NOT EXISTS lots_warehouse_product_idx
  ON logistics.lots (warehouse_id, product_id);

CREATE INDEX IF NOT EXISTS assignments_ngo_created_idx
  ON logistics.assignments (ngo_id, created_at DESC, id);

CREATE INDEX IF NOT EXISTS assignments_warehouse_active_idx
  ON logistics.assignments (warehouse_id)
  WHERE state IN ('RESERVADA', 'PREPARADA', 'ASUMIDA', 'EN_ENTREGA');

CREATE INDEX IF NOT EXISTS allocations_lot_idx
  ON logistics.allocations (lot_id);

CREATE INDEX IF NOT EXISTS places_organization_idx
  ON org.places (organization_id);

CREATE INDEX IF NOT EXISTS invitations_pending_username_idx
  ON identity.invitations (lower(username))
  WHERE accepted_by IS NULL AND revoked_at IS NULL AND username IS NOT NULL;

CREATE INDEX IF NOT EXISTS login_aliases_user_idx
  ON identity.login_aliases (user_id);

CREATE INDEX IF NOT EXISTS evidence_files_dispatch_idx
  ON logistics.evidence_files (dispatch_id);

CREATE INDEX IF NOT EXISTS audit_events_public_category_seq_idx
  ON audit.events (public_category, seq DESC)
  WHERE public_category IS NOT NULL;
