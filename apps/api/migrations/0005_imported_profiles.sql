CREATE FUNCTION migration.restore_organization_profiles() RETURNS void
LANGUAGE sql
AS $$
  WITH archived AS (
    SELECT legacy_id, data, encode(sha256(convert_to(
      '["alivia-sqlite","organizations",' || to_json(legacy_id)::text || ']', 'UTF8'
    )), 'hex') AS digest
    FROM migration.sqlite_archive
    WHERE collection = 'organizationHistory'
  ), profiles AS (
    SELECT
      CASE WHEN legacy_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        THEN legacy_id::uuid
        ELSE (substr(digest,1,8) || '-' || substr(digest,9,4) || '-5' ||
          substr(digest,14,3) || '-a' || substr(digest,18,3) || '-' || substr(digest,21,12))::uuid
      END AS id,
      data ->> 'kind' AS kind,
      data ->> 'locality' AS locality,
      CASE WHEN jsonb_typeof(data -> 'population') = 'number'
         AND (data ->> 'population') ~ '^[1-9][0-9]{0,9}$'
        THEN (data ->> 'population')::bigint
      END AS population
    FROM archived
  )
  UPDATE org.organizations o SET
    locality = coalesce(o.locality, p.locality),
    population = coalesce(o.population, CASE WHEN p.population <= 2147483647 THEN p.population::integer END)
  FROM profiles p
  WHERE o.id = p.id AND o.kind::text = p.kind
    AND (o.locality IS NULL OR o.population IS NULL);
$$;

SELECT migration.restore_organization_profiles();
