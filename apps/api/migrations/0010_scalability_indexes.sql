-- 0010: Índices parciales y compuestos para escalar consultas públicas y operativas en PostgreSQL.

CREATE INDEX IF NOT EXISTS handoffs_pending_to_brigade_idx
  ON logistics.handoffs (to_brigade, dispatch_id)
  WHERE accepted_by IS NULL;

CREATE INDEX IF NOT EXISTS assignments_state_request_idx
  ON logistics.assignments (state, request_id);

CREATE INDEX IF NOT EXISTS dispatches_state_created_idx
  ON logistics.dispatches (state, created_at DESC, id);

CREATE INDEX IF NOT EXISTS receipts_final_dispatch_idx
  ON logistics.receipts (dispatch_id)
  WHERE final;

CREATE INDEX IF NOT EXISTS audit_events_entity_seq_idx
  ON audit.events (entity_id, seq DESC);
