ALTER TABLE logistics.lots
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0);

CREATE FUNCTION logistics.lot_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.version = OLD.version + 1;
  RETURN NEW;
END;
$$;

CREATE TRIGGER lot_version BEFORE UPDATE ON logistics.lots
  FOR EACH ROW EXECUTE FUNCTION logistics.lot_version();
