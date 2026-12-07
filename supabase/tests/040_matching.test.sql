-- Phase 7: matching, tiers, stored recommendations, daily briefing, job run and monitoring. Runs in one transaction.
-- Fixture: pat (paid) owns Printer P and Home care H; oscar (paid) is an outsider; viv is a viewer in P; ada is a platform admin.
SET client_min_messages = warning;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-0000000007a1', 'pat@example.com', now()),
  ('00000000-0000-0000-0000-0000000007a2', 'oscar@example.com', now()),
  ('00000000-0000-0000-0000-0000000007a3', 'viv@example.com', now()),
  ('00000000-0000-0000-0000-0000000007a4', 'ada@example.com', now());
UPDATE public.profiles SET plan_tier = 'agency', subscription_status = 'active'
 WHERE id IN ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-0000000007a2');
INSERT INTO public.platform_admins (user_id) VALUES ('00000000-0000-0000-0000-0000000007a4');
INSERT INTO public.companies (id, owner_id, name) VALUES
  ('77777777-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000007a1', 'Printer P'),
  ('77777777-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000007a1', 'Home care H'),
  ('77777777-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000007a2', 'Outsider O');
INSERT INTO public.company_members (company_id, user_id, role) VALUES
  ('77777777-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000007a3', 'viewer');
INSERT INTO public.applicant_profiles (company_id, applicant_types, hq_state, hq_county_fips, states_served, naics_codes, services_summary, registrations) VALUES
  ('77777777-0000-0000-0000-0000000000a1', '{small_business,for_profit}', 'WA', '53033', '{WA}', '{323113}',
   'Screen printing, promotional products, branded apparel and uniforms', '{"state_vendor":{"status":"active"}}'),
  ('77777777-0000-0000-0000-0000000000a2', '{small_business,for_profit}', 'WA', '53033', '{WA}', '{624120}',
   'In-home respite care, personal care for older adults, dementia care', '{}');

-- Catalog (service role, through the real ingestion path)
SELECT public.ingest_funding_opportunity('wa-webs', 'm1', jsonb_build_object('title', 'Promotional products and screen printing services',
  'opportunity_number', 'M1', 'provider_name', 'Test University', 'category', 'contract', 'close_date', (current_date + 30)::text,
  'naics_codes', jsonb_build_array('323113'), 'registrations_required', jsonb_build_array('state_vendor'), 'geo_scope', 'state',
  'geo_states', jsonb_build_array('WA'), 'eligibility_text', 'WEBS vendors.', 'summary', 'Branded apparel and promotional products.',
  'official_source_url', 'https://pr-webs-vendor.des.wa.gov/m1', 'source_state', 'open'), '{}'::jsonb, NULL, 'list');
SELECT public.ingest_funding_opportunity('grants-gov', 'm2', jsonb_build_object('title', 'Respite care and in-home support for older adults',
  'opportunity_number', 'M2', 'provider_name', 'Test Agency', 'category', 'grant', 'close_date', (current_date + 40)::text,
  'applicant_types', jsonb_build_array('small_business'), 'geo_scope', 'national', 'eligibility_text', 'Small businesses.',
  'summary', 'Supports respite care providers serving older adults and people living with dementia.',
  'official_source_url', 'https://www.grants.gov/m2', 'source_state', 'open'), '{}'::jsonb, NULL, 'list');
SELECT public.ingest_funding_opportunity('grants-gov', 'm3', jsonb_build_object('title', 'Research Project Grant (R01 Clinical Trial Optional): respite care outcomes',
  'opportunity_number', 'M3', 'provider_name', 'Test Institute', 'category', 'grant', 'close_date', (current_date + 40)::text,
  'applicant_types', jsonb_build_array('small_business','public_higher_ed'), 'geo_scope', 'national', 'eligibility_text', 'Research organizations.',
  'summary', 'Research on respite care for older adults.', 'official_source_url', 'https://www.grants.gov/m3', 'source_state', 'open'), '{}'::jsonb, NULL, 'list');
SELECT public.ingest_funding_opportunity('grants-gov', 'm4', jsonb_build_object('title', 'Respite care for California older adults',
  'opportunity_number', 'M4', 'provider_name', 'Test Agency', 'category', 'grant', 'close_date', (current_date + 40)::text,
  'applicant_types', jsonb_build_array('small_business'), 'geo_scope', 'state', 'geo_states', jsonb_build_array('CA'),
  'eligibility_text', 'California only.', 'official_source_url', 'https://www.grants.gov/m4', 'source_state', 'open'), '{}'::jsonb, NULL, 'list');
SELECT public.ingest_funding_opportunity('grants-gov', 'm5', jsonb_build_object('title', 'In-home respite care for older adults (closed)',
  'opportunity_number', 'M5', 'provider_name', 'Test Agency', 'category', 'grant', 'close_date', (current_date - 3)::text,
  'applicant_types', jsonb_build_array('small_business'), 'geo_scope', 'national', 'eligibility_text', 'Small businesses.',
  'official_source_url', 'https://www.grants.gov/m5', 'source_state', 'closed'), '{}'::jsonb, NULL, 'list');
SELECT public.ingest_funding_opportunity('wa-webs', 'm6', jsonb_build_object('title', 'Uniform and branded apparel screen printing',
  'opportunity_number', 'M6', 'provider_name', 'Test Department', 'category', 'contract', 'close_date', (current_date + 21)::text,
  'naics_codes', jsonb_build_array('323113'), 'set_asides', jsonb_build_array('sdvosb'), 'registrations_required', jsonb_build_array('state_vendor'),
  'geo_scope', 'state', 'geo_states', jsonb_build_array('WA'), 'eligibility_text', 'SDVOSB only.',
  'official_source_url', 'https://pr-webs-vendor.des.wa.gov/m6', 'source_state', 'open'), '{}'::jsonb, NULL, 'list');
SELECT public.ingest_funding_opportunity('grants-gov', 'm7', jsonb_build_object('title', 'Respite care capacity for nonprofits',
  'opportunity_number', 'M7', 'provider_name', 'Test Agency', 'category', 'grant', 'close_date', (current_date + 40)::text,
  'applicant_types', jsonb_build_array('nonprofit_501c3'), 'geo_scope', 'national', 'eligibility_text', 'Nonprofits only.',
  'official_source_url', 'https://www.grants.gov/m7', 'source_state', 'open'), '{}'::jsonb, NULL, 'list');

CREATE TEMP TABLE ids AS SELECT opportunity_number AS n, id FROM public.funding_opportunities WHERE opportunity_number LIKE 'M_';
GRANT SELECT ON ids TO authenticated;

-- Live ranking as the owner
SELECT tests.login('00000000-0000-0000-0000-0000000007a1');
CREATE TEMP TABLE rp AS SELECT r, ord FROM jsonb_array_elements(public.match_opportunities('77777777-0000-0000-0000-0000000000a1')) WITH ORDINALITY x(r, ord);
CREATE TEMP TABLE rh AS SELECT r, ord FROM jsonb_array_elements(public.match_opportunities('77777777-0000-0000-0000-0000000000a2')) WITH ORDINALITY x(r, ord);
SELECT tests.assert((SELECT r ->> 'opportunity_id' FROM rp WHERE ord = 1) = (SELECT id::text FROM ids WHERE n = 'M1'), 'printer: printing contract ranks first');
SELECT tests.assert((SELECT r ->> 'tier' FROM rp WHERE ord = 1) = 'go', 'printer: registered, eligible, strong fit → go');
SELECT tests.assert((SELECT r -> 'reasons' FROM rp WHERE ord = 1) @> '["Listed under one of your NAICS codes"]', 'printer: NAICS reason given');
SELECT tests.assert((SELECT r ->> 'tier' FROM rp WHERE r ->> 'opportunity_id' = (SELECT id::text FROM ids WHERE n = 'M6')) = 'subcontract',
  'printer: SDVOSB set-aside without the certification → subcontract, not hidden');
SELECT tests.assert(NOT EXISTS (SELECT 1 FROM rp WHERE r ->> 'opportunity_id' IN (SELECT id::text FROM ids WHERE n IN ('M2','M3','M4','M5','M7'))),
  'printer: home-care grants are not recommended');
SELECT tests.assert((SELECT r ->> 'opportunity_id' FROM rh WHERE ord = 1) = (SELECT id::text FROM ids WHERE n = 'M2'), 'home care: respite grant ranks first');
SELECT tests.assert((SELECT ord FROM rh WHERE r ->> 'opportunity_id' = (SELECT id::text FROM ids WHERE n = 'M3')) > 1
                AND (SELECT r -> 'reasons' FROM rh WHERE r ->> 'opportunity_id' = (SELECT id::text FROM ids WHERE n = 'M3'))
                    @> '["Research announcement; usually suits research organizations"]', 'home care: R01 research grant ranked lower and labelled');
SELECT tests.assert(NOT EXISTS (SELECT 1 FROM rh WHERE r ->> 'opportunity_id' IN (SELECT id::text FROM ids WHERE n IN ('M1','M4','M5','M6','M7'))),
  'home care: excludes printing, California-only, closed and nonprofit-only listings');
SELECT tests.logout();

-- Outsiders and anon
SELECT tests.login('00000000-0000-0000-0000-0000000007a2');
SELECT tests.assert(public.match_opportunities('77777777-0000-0000-0000-0000000000a1') IS NULL, 'outsider gets nothing for another organization');
DO $$ BEGIN
  BEGIN PERFORM public.refresh_my_matches('77777777-0000-0000-0000-0000000000a1'); RAISE EXCEPTION 'ASSERTION FAILED: outsider refreshed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.job_health(); RAISE EXCEPTION 'ASSERTION FAILED: subscriber read job health';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT tests.logout();
SELECT tests.assert(NOT has_function_privilege('anon', 'public.match_opportunities(uuid, text[], integer)', 'EXECUTE')
                AND NOT has_function_privilege('authenticated', 'app_private.run_daily_matching()', 'EXECUTE')
                AND NOT has_function_privilege('authenticated', 'app_private.compute_matches(uuid, text[], integer)', 'EXECUTE'), 'internal functions not exposed');

-- The daily job (as pg_cron runs it)
SELECT tests.assert((SELECT count(*) FROM cron.job WHERE jobname = 'daily-matching') = 0 AND (SELECT count(*) FROM cron.job WHERE jobname = 'briefing-prep' AND command LIKE '%prepare_briefings%') = 1, 'daily matching runs inside the per-user briefing pipeline (050)');
SELECT app_private.run_daily_matching();
SELECT tests.assert((SELECT status FROM public.job_runs WHERE job = 'daily-matching' ORDER BY started_at DESC LIMIT 1) = 'ok', 'job run recorded ok');
SELECT tests.assert((SELECT (stats ->> 'profiles_failed')::int FROM public.job_runs WHERE job = 'daily-matching' ORDER BY started_at DESC LIMIT 1) = 0
                AND (SELECT count(*) FROM public.daily_briefings WHERE company_id IN ('77777777-0000-0000-0000-0000000000a1', '77777777-0000-0000-0000-0000000000a2')
                       AND briefing_date = (now() AT TIME ZONE 'America/Los_Angeles')::date) = 2
                AND NOT EXISTS (SELECT 1 FROM public.daily_briefings WHERE company_id = '77777777-0000-0000-0000-0000000000a3'),
  'job covered both profiles, none failed (the outsider has no profile)');
SELECT tests.assert((SELECT content -> 'ready_to_apply' -> 0 ->> 'opportunity_id' FROM public.daily_briefings
                      WHERE company_id = '77777777-0000-0000-0000-0000000000a1' AND briefing_date = (now() AT TIME ZONE 'America/Los_Angeles')::date) = (SELECT id::text FROM ids WHERE n = 'M1'),
  'briefing: the registered, eligible printing contract is ready to apply');
SELECT tests.assert((SELECT jsonb_array_length(content -> 'ready_to_apply') FROM public.daily_briefings
                      WHERE company_id = '77777777-0000-0000-0000-0000000000a2' AND briefing_date = (now() AT TIME ZONE 'America/Los_Angeles')::date) = 0
                AND (SELECT content -> 'registration_gaps' FROM public.daily_briefings
                      WHERE company_id = '77777777-0000-0000-0000-0000000000a2' AND briefing_date = (now() AT TIME ZONE 'America/Los_Angeles')::date) IS NOT NULL,
  'briefing: nothing is called ready when requirements still need review');

-- Stored matches: members read; members may only change status; outsiders see nothing
SELECT tests.login('00000000-0000-0000-0000-0000000007a3');   -- viv, viewer in P
SELECT tests.assert((SELECT count(*) FROM public.profile_matches) = (SELECT count(*) FROM rp), 'viewer sees their organization''s matches only');
UPDATE public.profile_matches SET status = 'dismissed' WHERE opportunity_id = (SELECT id FROM ids WHERE n = 'M6');
SELECT tests.assert((SELECT status FROM public.profile_matches WHERE opportunity_id = (SELECT id FROM ids WHERE n = 'M6')) = 'dismissed', 'member can dismiss');
DO $$ BEGIN
  BEGIN UPDATE public.profile_matches SET score = 100; RAISE EXCEPTION 'ASSERTION FAILED: member changed a score';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.profile_matches (company_id, opportunity_id, score, tier)
        VALUES ('77777777-0000-0000-0000-0000000000a1', (SELECT id FROM ids WHERE n = 'M2'), 99, 'go');
        RAISE EXCEPTION 'ASSERTION FAILED: member inserted a match';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT tests.logout();
SELECT tests.login('00000000-0000-0000-0000-0000000007a2');
SELECT tests.assert((SELECT count(*) FROM public.profile_matches) = 0 AND (SELECT count(*) FROM public.daily_briefings) = 0, 'outsider sees no matches or briefings');
SELECT tests.logout();

-- Next day: the closed listing drops out, the user's dismissal is kept
SELECT public.ingest_funding_opportunity('wa-webs', 'm1', jsonb_build_object('title', 'Promotional products and screen printing services',
  'opportunity_number', 'M1', 'provider_name', 'Test University', 'category', 'contract', 'close_date', (current_date + 30)::text,
  'naics_codes', jsonb_build_array('323113'), 'registrations_required', jsonb_build_array('state_vendor'), 'geo_scope', 'state',
  'geo_states', jsonb_build_array('WA'), 'eligibility_text', 'WEBS vendors.', 'official_source_url', 'https://pr-webs-vendor.des.wa.gov/m1',
  'source_state', 'withdrawn'), '{}'::jsonb, NULL, 'list');
UPDATE public.profile_matches SET last_matched_at = last_matched_at - interval '1 day';
SELECT app_private.run_daily_matching();
SELECT tests.assert(NOT (SELECT is_current FROM public.profile_matches WHERE opportunity_id = (SELECT id FROM ids WHERE n = 'M1')), 'withdrawn listing is no longer current');
SELECT tests.assert((SELECT status FROM public.profile_matches WHERE opportunity_id = (SELECT id FROM ids WHERE n = 'M6')) = 'dismissed', 'dismissal survives the daily refresh');

-- On-demand refresh is rate-limited
SELECT tests.login('00000000-0000-0000-0000-0000000007a1');
SELECT tests.assert((public.refresh_my_matches('77777777-0000-0000-0000-0000000000a1') ->> 'refreshed')::boolean = false, 'refresh within 5 minutes is skipped');
SELECT tests.logout();

-- Monitoring for platform admins
SELECT tests.login('00000000-0000-0000-0000-0000000007a4');
SELECT tests.assert((SELECT j ->> 'status' FROM jsonb_array_elements(public.job_health() -> 'jobs') j WHERE j ->> 'job' = 'daily-matching') = 'ok', 'admin sees job health');
SELECT tests.assert(jsonb_typeof(public.job_health() -> 'sources') = 'array', 'admin sees source health');
SELECT tests.logout();
