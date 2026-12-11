-- Admin source coverage dashboard (§8.14): what the catalog actually covers, state by state, so nationwide coverage is
-- claimed only once it is demonstrated. Read-only; platform admins only.
--   * per state (50 + DC): enabled state/local sources, healthy ones (a success in the last 48 h), open listings that
--     name the state, and whether the state counts as "covered" (at least one healthy enabled state or local source).
--   * per source category: sources, enabled, healthy, failing, waiting for a key, waiting for permission; open listings.
--   * federal/national listings that apply everywhere are counted separately and never make a state "covered".
--   * latest run of each scheduled job.
-- ROLLBACK: DROP FUNCTION IF EXISTS public.coverage_report(); DROP FUNCTION IF EXISTS public.set_source_enabled(text, boolean);

CREATE OR REPLACE FUNCTION public.coverage_report()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  _states text[] := ARRAY['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA',
    'MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA',
    'WV','WI','WY'];
  _by_state jsonb;
  _covered int;
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.is_platform_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Platform admins only' USING ERRCODE = '42501';
  END IF;

  DROP TABLE IF EXISTS pg_temp._open;
  CREATE TEMP TABLE _open ON COMMIT DROP AS
    SELECT o.id, o.opportunity_kind, o.geo_scope, o.geo_states, o.primary_source_id
      FROM public.funding_opportunities o
     WHERE NOT o.is_sample
       AND o.verification_status NOT IN ('closed', 'expired', 'withdrawn')
       AND (o.close_date IS NULL OR o.close_date >= current_date OR o.is_rolling);

  SELECT jsonb_agg(x ORDER BY x ->> 'state'), count(*) FILTER (WHERE (x ->> 'covered')::boolean)
    INTO _by_state, _covered
    FROM (
      SELECT jsonb_build_object(
        'state', st,
        'sources', (SELECT count(*) FROM public.funding_sources s WHERE st = ANY (s.jurisdiction_states) AND s.category IN ('state', 'local')),
        'enabled', (SELECT count(*) FROM public.funding_sources s WHERE st = ANY (s.jurisdiction_states) AND s.category IN ('state', 'local')
                      AND s.ingestion_enabled),
        'healthy', (SELECT count(*) FROM public.funding_sources s WHERE st = ANY (s.jurisdiction_states) AND s.category IN ('state', 'local')
                      AND s.ingestion_enabled AND s.last_success_at > now() - interval '48 hours'),
        'open_grants', (SELECT count(*) FROM _open o WHERE st = ANY (o.geo_states) AND o.opportunity_kind IS DISTINCT FROM 'contract'),
        'open_contracts', (SELECT count(*) FROM _open o WHERE st = ANY (o.geo_states) AND o.opportunity_kind = 'contract'),
        'covered', EXISTS (SELECT 1 FROM public.funding_sources s WHERE st = ANY (s.jurisdiction_states) AND s.category IN ('state', 'local')
                      AND s.ingestion_enabled AND s.last_success_at > now() - interval '48 hours')
      ) AS x
      FROM unnest(_states) AS st
    ) t;

  RETURN jsonb_build_object(
    'generated_at', now(),
    'states_total', cardinality(_states),
    'states_covered', _covered,
    'nationwide_demonstrated', _covered = cardinality(_states),
    'national_open', jsonb_build_object(
      'grants', (SELECT count(*) FROM _open WHERE geo_scope = 'national' AND opportunity_kind IS DISTINCT FROM 'contract'),
      'contracts', (SELECT count(*) FROM _open WHERE geo_scope = 'national' AND opportunity_kind = 'contract')),
    'open_total', (SELECT count(*) FROM _open),
    'by_state', coalesce(_by_state, '[]'::jsonb),
    'by_category', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'category', c.category, 'sources', c.n, 'enabled', c.enabled, 'healthy', c.healthy, 'failing', c.failing,
        'needs_key', c.needs_key, 'needs_permission', c.needs_permission, 'open_listings', c.open_listings) ORDER BY c.category), '[]'::jsonb)
      FROM (SELECT s.category, count(*) AS n, count(*) FILTER (WHERE s.ingestion_enabled) AS enabled,
                   count(*) FILTER (WHERE s.ingestion_enabled AND s.last_success_at > now() - interval '48 hours') AS healthy,
                   count(*) FILTER (WHERE s.consecutive_failures > 0) AS failing,
                   count(*) FILTER (WHERE s.integration_status = 'ready_needs_key') AS needs_key,
                   count(*) FILTER (WHERE s.redistribution = 'needs_permission') AS needs_permission,
                   (SELECT count(*) FROM _open o JOIN public.funding_sources s2 ON s2.id = o.primary_source_id WHERE s2.category = s.category) AS open_listings
              FROM public.funding_sources s GROUP BY s.category) c),
    'jobs', (SELECT coalesce(jsonb_agg(jsonb_build_object('job', j.job, 'status', j.status, 'started_at', j.started_at,
        'finished_at', j.finished_at, 'error', j.error) ORDER BY j.job), '[]'::jsonb)
      FROM (SELECT DISTINCT ON (job) job, status, started_at, finished_at, error FROM public.job_runs ORDER BY job, started_at DESC) j)
  );
END $$;
REVOKE ALL ON FUNCTION public.coverage_report() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coverage_report() TO authenticated;

-- Admin switch for a source. The table's check constraint still refuses enabling without an authorization basis or
-- while redistribution needs permission (D20), so this cannot be used to switch on an unauthorized source.
CREATE OR REPLACE FUNCTION public.set_source_enabled(_slug text, _enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s public.funding_sources;
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.is_platform_admin(auth.uid()) THEN RAISE EXCEPTION 'Platform admins only' USING ERRCODE = '42501'; END IF;
  BEGIN
    UPDATE public.funding_sources SET ingestion_enabled = _enabled, updated_at = now() WHERE slug = _slug RETURNING * INTO s;
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'This source can''t be switched on until its authorization basis is recorded and redistribution is permitted.'
      USING ERRCODE = '23514';
  END;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Unknown source'; END IF;
  RETURN jsonb_build_object('slug', s.slug, 'ingestion_enabled', s.ingestion_enabled);
END $$;
REVOKE ALL ON FUNCTION public.set_source_enabled(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_source_enabled(text, boolean) TO authenticated;
