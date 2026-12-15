CREATE OR REPLACE FUNCTION logistics.format_public_code(prefix text, seq_num bigint)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
STRICT
AS $$
DECLARE
  alphabet CONSTANT text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  n bigint := seq_num;
  encoded text := '';
  rem int;
BEGIN
  IF n < 1 THEN
    RAISE EXCEPTION 'Número de secuencia inválido para código público: %', seq_num;
  END IF;
  LOOP
    rem := (n % 32)::int;
    encoded := substr(alphabet, rem + 1, 1) || encoded;
    n := n / 32;
    EXIT WHEN n = 0;
  END LOOP;
  IF length(encoded) < 8 THEN
    encoded := lpad(encoded, 8, '0');
  END IF;
  RETURN prefix || '-' || encoded;
END;
$$;

CREATE SEQUENCE IF NOT EXISTS logistics.request_code_seq START WITH 1 MINVALUE 1;
CREATE SEQUENCE IF NOT EXISTS logistics.dispatch_code_seq START WITH 1 MINVALUE 1;

WITH ordered_requests AS (
  SELECT id, row_number() OVER (ORDER BY created_at ASC, id ASC) AS seq_num
  FROM logistics.requests
)
UPDATE logistics.requests r
SET public_code = logistics.format_public_code('ALV', o.seq_num)
FROM ordered_requests o
WHERE r.id = o.id;

SELECT setval(
  'logistics.request_code_seq',
  coalesce((SELECT count(*) FROM logistics.requests), 0) + 1,
  false
);

ALTER TABLE logistics.requests
  ALTER COLUMN public_code SET DEFAULT logistics.format_public_code('ALV', nextval('logistics.request_code_seq'));

ALTER TABLE logistics.requests
  DROP CONSTRAINT IF EXISTS requests_public_code_format,
  ADD CONSTRAINT requests_public_code_format CHECK (public_code ~ '^ALV-[0-9A-HJKMNP-TV-Z]{8,10}$');

ALTER TABLE logistics.dispatches
  ADD COLUMN IF NOT EXISTS public_code text;

WITH ordered_dispatches AS (
  SELECT id, row_number() OVER (ORDER BY created_at ASC, id ASC) AS seq_num
  FROM logistics.dispatches
)
UPDATE logistics.dispatches d
SET public_code = logistics.format_public_code('ENV', o.seq_num)
FROM ordered_dispatches o
WHERE d.id = o.id
  AND d.public_code IS NULL;

SELECT setval(
  'logistics.dispatch_code_seq',
  coalesce((SELECT count(*) FROM logistics.dispatches), 0) + 1,
  false
);

ALTER TABLE logistics.dispatches
  ALTER COLUMN public_code SET DEFAULT logistics.format_public_code('ENV', nextval('logistics.dispatch_code_seq')),
  ALTER COLUMN public_code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS dispatches_public_code_unique
  ON logistics.dispatches (public_code);

ALTER TABLE logistics.dispatches
  DROP CONSTRAINT IF EXISTS dispatches_public_code_format,
  ADD CONSTRAINT dispatches_public_code_format CHECK (public_code ~ '^ENV-[0-9A-HJKMNP-TV-Z]{8,10}$');
