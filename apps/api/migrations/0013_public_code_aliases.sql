-- Preserve issued links without exposing internal identifiers in responses.
CREATE TABLE logistics.public_code_aliases (
  alias text PRIMARY KEY,
  request_code text REFERENCES logistics.requests(public_code),
  dispatch_code text REFERENCES logistics.dispatches(public_code),
  CHECK (
    (alias ~ '^ALV-([A-F0-9]{32}|[A-HJ-NP-Z2-9]{6})$' AND request_code IS NOT NULL AND dispatch_code IS NULL)
    OR (alias ~ '^ENV-[A-HJ-NP-Z2-9]{6}$' AND dispatch_code IS NOT NULL AND request_code IS NULL)
  )
);
