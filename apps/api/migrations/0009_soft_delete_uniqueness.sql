DROP INDEX IF EXISTS org.org_name_district;
CREATE UNIQUE INDEX org_name_district
  ON org.organizations (kind, lower(name), district_code)
  WHERE active;
