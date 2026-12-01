-- 0007: Apoyo directo sin stock previo (validado por brigada y comunidad) y saldos sin pendientes negativos.
ALTER TABLE logistics.assignment_lines
  ADD COLUMN IF NOT EXISTS direct_quantity integer NOT NULL DEFAULT 0
  CHECK (direct_quantity BETWEEN 0 AND quantity);

CREATE OR REPLACE VIEW logistics.request_balances AS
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
  greatest(l.quantity - greatest(coalesce(c.quantity, 0) - coalesce(p.quantity, 0), 0), 0) AS pending
FROM logistics.request_lines l
LEFT JOIN committed c USING (request_id, product_id)
LEFT JOIN received r USING (request_id, product_id)
LEFT JOIN replacement p USING (request_id, product_id);
