-- Coverage dashboard: admins only; a state counts as covered only with a healthy enabled state/local source; national
-- listings never make a state covered; nationwide is not claimed until every state is covered.
SET client_min_messages = warning;
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-000000120a01', 'admin120@example.com', now()), ('00000000-0000-0000-0000-000000120a02', 'user120@example.com', now());
INSERT INTO public.platform_admins (user_id) VALUES ('00000000-0000-0000-0000-000000120a01');

SELECT tests.login('00000000-0000-0000-0000-000000120a02');
DO $$ BEGIN
  PERFORM public.coverage_report();
  RAISE EXCEPTION 'ASSERTION FAILED: non-admin read the coverage report';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT tests.logout();

-- Make WA's enabled sources healthy, OR's unhealthy.
UPDATE public.funding_sources SET last_success_at = now() - interval '1 hour'
 WHERE ingestion_enabled AND 'WA' = ANY (jurisdiction_states) AND category IN ('state', 'local');
UPDATE public.funding_sources SET last_success_at = now() - interval '5 days' WHERE 'OR' = ANY (jurisdiction_states);

SELECT tests.login('00000000-0000-0000-0000-000000120a01');
CREATE TEMP TABLE r AS SELECT public.coverage_report() AS j;
SELECT tests.assert((SELECT (j ->> 'states_total')::int FROM r) = 51, '50 states + DC');
SELECT tests.assert((SELECT (s ->> 'covered')::boolean FROM r, jsonb_array_elements(j -> 'by_state') s WHERE s ->> 'state' = 'WA'), 'WA covered');
SELECT tests.assert(NOT (SELECT (s ->> 'covered')::boolean FROM r, jsonb_array_elements(j -> 'by_state') s WHERE s ->> 'state' = 'TX'), 'TX not covered');
SELECT tests.assert(NOT (SELECT (j ->> 'nationwide_demonstrated')::boolean FROM r), 'nationwide not claimed');
SELECT tests.assert((SELECT jsonb_array_length(j -> 'by_category') FROM r) >= 5, 'categories listed');
SELECT tests.assert((SELECT j ? 'jobs' FROM r), 'job status included');
-- Calling twice in one transaction works (temp table recreated).
SELECT tests.assert((public.coverage_report() ->> 'states_total')::int = 51, 'second call');
SELECT tests.logout();

-- Source switch: admins only; refused for a source without permission to redistribute.
SELECT tests.login('00000000-0000-0000-0000-000000120a02');
DO $$ BEGIN
  PERFORM public.set_source_enabled('city-of-tacoma-purchasing', false);
  RAISE EXCEPTION 'ASSERTION FAILED: non-admin switched a source';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT tests.logout();
SELECT tests.login('00000000-0000-0000-0000-000000120a01');
SELECT tests.assert(NOT (public.set_source_enabled('city-of-tacoma-purchasing', false) ->> 'ingestion_enabled')::boolean, 'admin switched off');
SELECT tests.assert((public.set_source_enabled('city-of-tacoma-purchasing', true) ->> 'ingestion_enabled')::boolean, 'admin switched on');
DO $$ BEGIN
  PERFORM public.set_source_enabled('pierce-county-opengov', true);
  RAISE EXCEPTION 'ASSERTION FAILED: source needing permission was enabled';
EXCEPTION WHEN check_violation THEN NULL; END $$;
SELECT tests.logout();
