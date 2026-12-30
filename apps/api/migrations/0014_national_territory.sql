-- Habilitar cobertura territorial nacional (25 departamentos, 196 provincias y 1,890 distritos del Perú).
-- Se eliminan las restricciones CHECK heredadas que limitaban district_code al departamento de Piura ('20%'),
-- manteniendo la clave foránea estricta hacia territory.districts (catálogo oficial INEI).

ALTER TABLE org.organizations DROP CONSTRAINT IF EXISTS organizations_district_code_check;
ALTER TABLE org.admissions DROP CONSTRAINT IF EXISTS admissions_district_code_check;

DO $$
DECLARE
  constraint_rec record;
BEGIN
  FOR constraint_rec IN
    SELECT n.nspname AS schema_name, c.relname AS table_name, con.conname AS constraint_name
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'org'
      AND c.relname IN ('organizations', 'admissions')
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%district_code%'
      AND pg_get_constraintdef(con.oid) LIKE '%20%%%'
  LOOP
    EXECUTE format(
      'ALTER TABLE %I.%I DROP CONSTRAINT %I',
      constraint_rec.schema_name,
      constraint_rec.table_name,
      constraint_rec.constraint_name
    );
  END LOOP;
END
$$;
