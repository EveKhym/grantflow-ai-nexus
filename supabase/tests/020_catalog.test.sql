-- Phase 3: funding catalog — ingestion gate, deterministic statuses, dedupe, legitimacy, search, submissions.
-- Simulated fixtures only (is_sample sources prefixed "fixture-"); live data is exercised by the adapter tests.
-- Maps to PROJECT_REQUIREMENTS §8.17 acceptance tests #1 (geography), #9, #10, #11, #12, #13.
SET client_min_messages = warning;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-0000000000f1', 'fran@example.com', now()),
  ('00000000-0000-0000-0000-0000000000f2', 'gil@example.com',  now());

-- Fixture sources in independent categories
INSERT INTO public.funding_sources (slug, name, category, access_method, trust_level, licensing_status, technical_status, ingestion_enabled, jurisdiction_states, authorization_basis, redistribution) VALUES
  ('fixture-wa-commerce', 'Fixture: WA state program page', 'state', 'official_page', 'official', 'permitted_by_terms', 'ok', true, '{WA}', 'government_public_notice', 'facts_with_link'),
  ('fixture-foundation', 'Fixture: community foundation page', 'foundation', 'official_page', 'official', 'permitted_by_terms', 'ok', true, '{}', 'written_permission', 'permitted'),
  ('fixture-corporate', 'Fixture: corporate small-business grant page', 'corporate', 'official_page', 'official', 'permitted_by_terms', 'ok', true, '{}', 'written_permission', 'permitted'),
  ('fixture-unreviewed', 'Fixture: unreviewed aggregator', 'commercial_database', 'licensed_database', 'lead', 'not_reviewed', 'not_tested', false, '{}', 'none', 'unknown');

-- ── Ingestion gate (D8) ─────────────────────────────────────────────────────
DO $$ BEGIN
  BEGIN
    UPDATE public.funding_sources SET ingestion_enabled = true WHERE slug = 'fixture-unreviewed';
    RAISE EXCEPTION 'ASSERTION FAILED: unlicensed source was enabled';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM public.ingest_funding_opportunity('fixture-unreviewed', 'x1', '{"title":"Should not ingest"}'::jsonb);
    RAISE EXCEPTION 'ASSERTION FAILED: disabled source ingested';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.funding_sources SET ingestion_enabled = true WHERE slug = 'sbir-gov';
    RAISE EXCEPTION 'ASSERTION FAILED: blocked source was enabled';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

-- Subscribers cannot ingest, write the catalog, or read source configuration.
SELECT tests.login('00000000-0000-0000-0000-0000000000f1');
DO $$ BEGIN
  BEGIN
    PERFORM public.ingest_funding_opportunity('grants-gov', 'evil', '{"title":"Injected"}'::jsonb);
    RAISE EXCEPTION 'ASSERTION FAILED: subscriber called ingest';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.funding_opportunities (title) VALUES ('Injected directly');
    RAISE EXCEPTION 'ASSERTION FAILED: subscriber inserted into catalog';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM config FROM public.funding_sources LIMIT 1;
    RAISE EXCEPTION 'ASSERTION FAILED: subscriber read source config';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT tests.assert((SELECT count(*) FROM public.funding_sources WHERE slug = 'grants-gov') = 1, 'subscriber can see the source list');
SELECT tests.logout();

-- ── Official federal record → verified and open ─────────────────────────────
SELECT tests.assert((SELECT action FROM public.ingest_funding_opportunity('grants-gov', '900001', jsonb_build_object(
  'title', 'Rural Small Business Development Grant', 'opportunity_number', 'USDA-RBDG-2027',
  'provider_name', 'USDA Rural Development', 'provider_type', 'federal_agency', 'provider_website', 'https://www.rd.usda.gov',
  'official_source_url', 'https://www.grants.gov/search-results-detail/900001', 'application_url', 'https://www.grants.gov/search-results-detail/900001',
  'summary', 'Supports rural small business development.', 'amount_max', 500000, 'open_date', current_date - 10,
  'close_date', current_date + 60, 'close_timezone', 'America/New_York', 'geo_scope', 'national',
  'applicant_types', jsonb_build_array('small_business', 'nonprofit_501c3'), 'eligibility_text', 'Rural small businesses and nonprofits.',
  'registrations_required', jsonb_build_array('sam', 'uei', 'grants_gov'), 'source_state', 'open'))) = 'inserted', 'official insert');
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE opportunity_number = 'USDA-RBDG-2027') = 'verified_open', 'official open record is verified_open');
SELECT tests.assert((SELECT last_verified_at IS NOT NULL AND verified_by = 'automated:grants-gov' FROM public.funding_opportunities WHERE opportunity_number = 'USDA-RBDG-2027'), 'verification provenance recorded');
SELECT tests.assert((SELECT count(*) FROM public.opportunity_verification_checks c JOIN public.funding_opportunities o ON o.id = c.opportunity_id
  WHERE o.opportunity_number = 'USDA-RBDG-2027' AND c.check_type = 'official_api' AND c.result = 'pass') = 1, 'official_api check logged');
SELECT tests.assert((SELECT completeness_score BETWEEN 1 AND 99 FROM public.funding_opportunities WHERE opportunity_number = 'USDA-RBDG-2027'), 'completeness computed and honest (not 100 with missing contact/docs)');
SELECT tests.assert((SELECT 'contact' = ANY(completeness_missing) FROM public.funding_opportunities WHERE opportunity_number = 'USDA-RBDG-2027'), 'missing contact listed');

-- Re-ingest of identical payload is a no-op.
SELECT tests.assert((SELECT action FROM public.ingest_funding_opportunity('grants-gov', '900001', jsonb_build_object(
  'title', 'Rural Small Business Development Grant', 'opportunity_number', 'USDA-RBDG-2027',
  'provider_name', 'USDA Rural Development', 'provider_type', 'federal_agency', 'provider_website', 'https://www.rd.usda.gov',
  'official_source_url', 'https://www.grants.gov/search-results-detail/900001', 'application_url', 'https://www.grants.gov/search-results-detail/900001',
  'summary', 'Supports rural small business development.', 'amount_max', 500000, 'open_date', current_date - 10,
  'close_date', current_date + 60, 'close_timezone', 'America/New_York', 'geo_scope', 'national',
  'applicant_types', jsonb_build_array('small_business', 'nonprofit_501c3'), 'eligibility_text', 'Rural small businesses and nonprofits.',
  'registrations_required', jsonb_build_array('sam', 'uei', 'grants_gov'), 'source_state', 'open'))) = 'unchanged', 'identical re-ingest unchanged');

-- ── #11 Duplicates across sources: a lead with the same opportunity number merges, without overwriting official data ──
INSERT INTO public.funding_sources (slug, name, category, access_method, trust_level, licensing_status, technical_status, ingestion_enabled, authorization_basis, redistribution)
VALUES ('fixture-newsletter', 'Fixture: newsletter', 'federal', 'newsletter', 'lead', 'permitted_by_terms', 'ok', true, 'written_permission', 'facts_with_link');
SELECT tests.assert((SELECT action FROM public.ingest_funding_opportunity('fixture-newsletter', 'nl-7', jsonb_build_object(
  'title', 'USDA rural grant (newsletter copy)', 'opportunity_number', 'usda rbdg 2027', 'amount_max', 9999999,
  'contact_email', 'rd.grants@usda.gov'))) = 'merged', 'duplicate merged across sources');
SELECT tests.assert((SELECT count(*) FROM public.funding_opportunities WHERE dedupe_key = 'num:usdarbdg2027') = 1, 'one canonical row after merge');
SELECT tests.assert((SELECT amount_max FROM public.funding_opportunities WHERE dedupe_key = 'num:usdarbdg2027') = 500000, 'lead did not overwrite official amount');
SELECT tests.assert((SELECT title FROM public.funding_opportunities WHERE dedupe_key = 'num:usdarbdg2027') = 'Rural Small Business Development Grant', 'lead did not overwrite official title');
SELECT tests.assert((SELECT contact_email FROM public.funding_opportunities WHERE dedupe_key = 'num:usdarbdg2027') = 'rd.grants@usda.gov', 'lead filled a missing field');
SELECT tests.assert((SELECT count(*) FROM public.opportunity_source_records r JOIN public.funding_opportunities o ON o.id = r.opportunity_id
  WHERE o.dedupe_key = 'num:usdarbdg2027') = 2, 'both sources recorded as provenance');

-- Lead-only record stays pending (D10).
SELECT public.ingest_funding_opportunity('fixture-newsletter', 'nl-8', jsonb_build_object('title', 'Mystery Main Street Grant',
  'provider_name', 'Unknown Org', 'official_source_url', 'https://example.org/grant', 'close_date', current_date + 30,
  'applicant_types', jsonb_build_array('small_business')));
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE title = 'Mystery Main Street Grant') = 'verification_pending', 'lead-only record is verification_pending');

-- ── #9 Expired, forecasted, rolling, closed ─────────────────────────────────
SELECT public.ingest_funding_opportunity('grants-gov', '900002', jsonb_build_object('title', 'Expired Workforce Grant',
  'opportunity_number', 'DOL-OLD-1', 'provider_name', 'Department of Labor', 'provider_type', 'federal_agency',
  'official_source_url', 'https://www.grants.gov/search-results-detail/900002', 'close_date', current_date - 3,
  'geo_scope', 'national', 'applicant_types', jsonb_build_array('nonprofit_501c3'), 'source_state', 'open'));
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE opportunity_number = 'DOL-OLD-1') = 'expired', '#9 past deadline → expired');
SELECT public.ingest_funding_opportunity('grants-gov', '900003', jsonb_build_object('title', 'Forecast Energy Grant',
  'opportunity_number', 'DOE-FC-1', 'provider_name', 'Department of Energy', 'provider_type', 'federal_agency',
  'official_source_url', 'https://www.grants.gov/search-results-detail/900003', 'geo_scope', 'national', 'source_state', 'forecasted'));
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE opportunity_number = 'DOE-FC-1') = 'upcoming', 'forecasted → upcoming');
SELECT public.ingest_funding_opportunity('fixture-corporate', 'corp-1', jsonb_build_object('title', 'Main Street Rolling Microgrant',
  'provider_name', 'Example Corp Foundation', 'provider_type', 'corporation', 'official_source_url', 'https://corp.example.com/grants',
  'is_rolling', true, 'geo_scope', 'national', 'applicant_types', jsonb_build_array('small_business', 'startup'), 'industries', jsonb_build_array('Retail'),
  'source_state', 'open'));
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE title = 'Main Street Rolling Microgrant') = 'rolling', 'rolling program');
SELECT public.ingest_funding_opportunity('grants-gov', '900003', jsonb_build_object('title', 'Forecast Energy Grant',
  'opportunity_number', 'DOE-FC-1', 'provider_name', 'Department of Energy', 'source_state', 'closed'));
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE opportunity_number = 'DOE-FC-1') = 'closed', 'source closed → closed');

-- Deadline change is detected and reported.
SELECT public.ingest_funding_opportunity('grants-gov', '900001', jsonb_build_object('title', 'Rural Small Business Development Grant',
  'opportunity_number', 'USDA-RBDG-2027', 'close_date', current_date + 90));
SELECT tests.assert((SELECT verification_status = 'deadline_changed' AND previous_close_date = current_date + 60
  FROM public.funding_opportunities WHERE dedupe_key = 'num:usdarbdg2027'), 'deadline change detected');

-- ── #12 Missing eligibility; "not published" is information, "unknown" is not ──
SELECT public.ingest_funding_opportunity('fixture-foundation', 'fdn-1', jsonb_build_object('title', 'Community Health Fund',
  'provider_name', 'Example Community Foundation', 'provider_type', 'foundation', 'official_source_url', 'https://foundation.example.org/health',
  'close_date', current_date + 45, 'geo_scope', 'state', 'geo_states', jsonb_build_array('WA'), 'industries', jsonb_build_array('Healthcare'),
  'source_state', 'open'));
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE title = 'Community Health Fund') = 'incomplete_information', '#12 missing eligibility → incomplete_information');
SELECT public.ingest_funding_opportunity('fixture-foundation', 'fdn-1', jsonb_build_object('title', 'Community Health Fund',
  'applicant_types', jsonb_build_array('nonprofit_501c3'), 'field_notes', jsonb_build_object('amount', 'not_published', 'contact', 'unknown')));
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE title = 'Community Health Fund') = 'verified_open', 'eligibility supplied → verified_open');
SELECT tests.assert((SELECT NOT ('amount' = ANY(completeness_missing)) AND 'contact' = ANY(completeness_missing)
  FROM public.funding_opportunities WHERE title = 'Community Health Fund'), '"not published" counts as known; "unknown" does not');

-- ── #13 Legitimate grant with a disclosed fee; legitimacy rules ─────────────
SELECT public.ingest_funding_opportunity('fixture-foundation', 'fdn-fee', jsonb_build_object('title', 'Artist Fellowship with Entry Fee',
  'provider_name', 'Example Arts Council', 'provider_type', 'nonprofit', 'official_source_url', 'https://arts.example.org/fellowship',
  'close_date', current_date + 20, 'geo_scope', 'national', 'applicant_types', jsonb_build_array('artist', 'individual'),
  'application_fee', 25, 'application_fee_notes', 'A $25 jury fee is charged by the council.', 'source_state', 'open'));
SELECT tests.assert((SELECT legitimacy_risk FROM public.funding_opportunities WHERE title = 'Artist Fellowship with Entry Fee') = 'none', '#13 disclosed fee is not treated as fraud');
SELECT tests.assert(EXISTS (SELECT 1 FROM public.opportunity_flags f JOIN public.funding_opportunities o ON o.id = f.opportunity_id
  WHERE o.title = 'Artist Fellowship with Entry Fee' AND f.flag = 'disclosed_application_fee' AND f.severity = 'info'), '#13 fee disclosed as info');
SELECT public.ingest_funding_opportunity('fixture-newsletter', 'scam-1', jsonb_build_object('title', 'Federal Grant Department Free Money',
  'provider_name', 'Federal Grant Department', 'provider_type', 'federal_agency', 'provider_website', 'https://free-gov-grants.example.com',
  'summary', 'Guaranteed grant approval! Pay the processing fee to release your funds by gift card.', 'application_fee', 199));
SELECT tests.assert((SELECT legitimacy_risk FROM public.funding_opportunities WHERE title = 'Federal Grant Department Free Money') = 'high', 'scam pattern → high risk');
SELECT tests.assert((SELECT array_agg(f.flag ORDER BY f.flag) FROM public.opportunity_flags f JOIN public.funding_opportunities o ON o.id = f.opportunity_id
  WHERE o.title = 'Federal Grant Department Free Money') @> ARRAY['government_impersonation','guaranteed_award','suspicious_fee','unverified_payment_request'],
  'scam flags raised, got: ' || (SELECT string_agg(f.flag, ',') FROM public.opportunity_flags f JOIN public.funding_opportunities o ON o.id = f.opportunity_id
  WHERE o.title = 'Federal Grant Department Free Money'));

-- ── #10 Broken link ─────────────────────────────────────────────────────────
SELECT public.record_link_check((SELECT id FROM public.funding_opportunities WHERE title = 'Main Street Rolling Microgrant'), 404, false);
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE title = 'Main Street Rolling Microgrant') = 'unable_to_verify', '#10 broken link → unable_to_verify');
SELECT tests.assert((SELECT legitimacy_risk FROM public.funding_opportunities WHERE title = 'Main Street Rolling Microgrant') = 'medium', '#10 broken link flagged');
SELECT public.record_link_check((SELECT id FROM public.funding_opportunities WHERE title = 'Main Street Rolling Microgrant'), 200, true);
SELECT tests.assert((SELECT verification_status = 'rolling' AND legitimacy_risk = 'none' FROM public.funding_opportunities WHERE title = 'Main Street Rolling Microgrant'), 'link recovered → status restored');

-- ── Daily refresh catches time-based transitions ────────────────────────────
ALTER TABLE public.funding_opportunities DISABLE TRIGGER trg_funding_opportunities_before_write;
UPDATE public.funding_opportunities SET close_date = current_date - 2 WHERE title = 'Community Health Fund';  -- 2 days: no timezone → evaluated at UTC-12
ALTER TABLE public.funding_opportunities ENABLE TRIGGER trg_funding_opportunities_before_write;
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE title = 'Community Health Fund') = 'verified_open', 'precondition: stale status');
SELECT tests.assert(app_private.refresh_opportunity_statuses() >= 1, 'refresh updated rows');
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE title = 'Community Health Fund') = 'expired', 'refresh expired the stale row');
SELECT public.ingest_funding_opportunity('fixture-foundation', 'fdn-1', jsonb_build_object('title', 'Community Health Fund', 'close_date', current_date + 45));

-- ── Search (#1 geography, multiple source categories) ───────────────────────
SELECT public.ingest_funding_opportunity('fixture-wa-commerce', 'wa-1', jsonb_build_object('title', 'Washington Small Business Resiliency Grant',
  'provider_name', 'Washington State Department of Commerce', 'provider_type', 'state_agency', 'official_source_url', 'https://www.commerce.wa.gov/example',
  'close_date', current_date + 30, 'geo_scope', 'state', 'geo_states', jsonb_build_array('wa'), 'applicant_types', jsonb_build_array('small_business'),
  'source_state', 'open'));
SELECT public.ingest_funding_opportunity('fixture-wa-commerce', 'wa-king', jsonb_build_object('title', 'King County Storefront Grant',
  'provider_name', 'King County', 'provider_type', 'local_government', 'official_source_url', 'https://kingcounty.gov/example',
  'close_date', current_date + 30, 'geo_scope', 'county', 'geo_states', jsonb_build_array('WA'), 'geo_county_fips', jsonb_build_array('53033'),
  'applicant_types', jsonb_build_array('small_business'), 'source_state', 'open'));
SELECT public.ingest_funding_opportunity('fixture-foundation', 'ca-1', jsonb_build_object('title', 'California Main Street Grant',
  'provider_name', 'Example CA Fund', 'provider_type', 'foundation', 'official_source_url', 'https://ca.example.org',
  'close_date', current_date + 30, 'geo_scope', 'state', 'geo_states', jsonb_build_array('CA'), 'applicant_types', jsonb_build_array('small_business'),
  'source_state', 'open'));

SELECT tests.login('00000000-0000-0000-0000-0000000000f1');
DO $$
DECLARE r jsonb; titles text[];
BEGIN
  -- WA small business, King County (FIPS 53033): national + WA state + King County; not CA; not Pierce-only.
  r := public.search_funding_opportunities(_states => ARRAY['WA'], _county_fips => '53033', _applicant_types => ARRAY['small_business']);
  SELECT array_agg(x ->> 'title') INTO titles FROM jsonb_array_elements(r -> 'items') x;
  PERFORM tests.assert('Washington Small Business Resiliency Grant' = ANY(titles), 'search: WA state program included');
  PERFORM tests.assert('King County Storefront Grant' = ANY(titles), 'search: county program included');
  PERFORM tests.assert('Rural Small Business Development Grant' = ANY(titles), 'search: national federal program included');
  PERFORM tests.assert(NOT ('California Main Street Grant' = ANY(titles)), 'search: other-state program excluded');
  PERFORM tests.assert(NOT ('Expired Workforce Grant' = ANY(titles)), 'search: expired excluded by default');
  PERFORM tests.assert(NOT ('Artist Fellowship with Entry Fee' = ANY(titles)), 'search: applicant-type filter applied');

  r := public.search_funding_opportunities(_states => ARRAY['WA'], _county_fips => '53053');
  SELECT array_agg(x ->> 'title') INTO titles FROM jsonb_array_elements(r -> 'items') x;
  PERFORM tests.assert(NOT ('King County Storefront Grant' = ANY(titles)), 'search: other county excluded');

  r := public.search_funding_opportunities(_applicant_types => ARRAY['individual']);
  SELECT array_agg(x ->> 'title') INTO titles FROM jsonb_array_elements(r -> 'items') x;
  PERFORM tests.assert('Artist Fellowship with Entry Fee' = ANY(titles), 'search: individual applicant finds individual programs');

  r := public.search_funding_opportunities(_q => 'storefront');
  PERFORM tests.assert((r ->> 'total')::int = 1, 'search: full-text');

  r := public.search_funding_opportunities(_source_categories => ARRAY['foundation']);
  SELECT array_agg(x ->> 'title') INTO titles FROM jsonb_array_elements(r -> 'items') x;
  PERFORM tests.assert('Community Health Fund' = ANY(titles) AND NOT ('King County Storefront Grant' = ANY(titles)), 'search: source-category filter');

  r := public.search_funding_opportunities(_industries => ARRAY['healthcare'], _states => ARRAY['WA']);
  SELECT array_agg(x ->> 'title') INTO titles FROM jsonb_array_elements(r -> 'items') x;
  PERFORM tests.assert('Community Health Fund' = ANY(titles) AND NOT ('Main Street Rolling Microgrant' = ANY(titles)), 'search: industry filter (#5)');

  r := public.search_funding_opportunities(_q => 'mystery');
  PERFORM tests.assert((r ->> 'total')::int = 0, 'search: unverified leads hidden by default');
  r := public.search_funding_opportunities(_q => 'mystery', _statuses => ARRAY['verification_pending']);
  PERFORM tests.assert((r ->> 'total')::int = 1, 'search: unverified leads available on request');

  r := public.search_funding_opportunities(_statuses => ARRAY['expired']);
  PERFORM tests.assert((r ->> 'total')::int >= 1, 'search: expired available on request');
END $$;

-- ── Report Incorrect Information & lead submissions ─────────────────────────
SELECT public.submit_opportunity_report((SELECT id FROM public.funding_opportunities WHERE title = 'California Main Street Grant'), 'wrong_deadline', 'Deadline on the site is different.');
SELECT public.submit_opportunity_report((SELECT id FROM public.funding_opportunities WHERE title = 'California Main Street Grant'), 'suspected_scam', NULL);
SELECT tests.assert((SELECT count(*) FROM public.opportunity_reports) = 2, 'reporter sees own reports');
DO $$ BEGIN
  BEGIN
    PERFORM public.submit_opportunity_report(gen_random_uuid(), 'other', NULL);
    RAISE EXCEPTION 'ASSERTION FAILED: report on missing opportunity';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM public.submit_opportunity_lead('javascript:alert(1)', NULL, NULL);
    RAISE EXCEPTION 'ASSERTION FAILED: non-http lead accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    UPDATE public.opportunity_reports SET status = 'resolved';
    PERFORM tests.assert(NOT EXISTS (SELECT 1 FROM public.opportunity_reports WHERE status = 'resolved'), 'reporter cannot resolve reports');
  END;
END $$;
SELECT public.submit_opportunity_lead('https://www.commerce.wa.gov/some-new-grant', 'New WA grant', 'Found on the state site');
SELECT tests.assert((SELECT count(*) FROM public.opportunity_leads) = 1, 'lead submitted');
SELECT tests.logout();
SELECT tests.assert((SELECT legitimacy_risk FROM public.funding_opportunities WHERE title = 'California Main Street Grant') = 'low', 'scam report raises a low flag pending review');

SELECT tests.login('00000000-0000-0000-0000-0000000000f2');
SELECT tests.assert((SELECT count(*) FROM public.opportunity_reports) = 0, 'other users cannot see reports');
SELECT tests.assert((SELECT count(*) FROM public.opportunity_leads) = 0, 'other users cannot see leads');
SELECT tests.logout();

-- ── Platform plumbing ───────────────────────────────────────────────────────
SELECT tests.assert(EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'catalog-status-refresh-daily'), 'daily status refresh scheduled');
SELECT tests.assert((SELECT NOT enabled FROM public.feature_flags WHERE key = 'scholarships'), 'scholarships flag ships off');
SELECT tests.assert((SELECT count(DISTINCT category) FROM public.funding_sources WHERE ingestion_enabled) >= 2, 'multiple source categories enabled');

-- ── Legacy backfill: grant_opportunities_raw → catalog (idempotent) ─────────
INSERT INTO public.grant_opportunities_raw (source, opportunity_id, opportunity_number, title, agency, description, posted_date, close_date,
  award_ceiling, eligible_applicant_types, opp_status, source_url)
VALUES ('grants.gov', '777001', 'HHS-LEGACY-01', 'Legacy Community Health Grant', 'Health Resources and Services Administration',
  'Legacy description', current_date - 5, current_date + 40, 250000,
  ARRAY['Nonprofits having a 501(c)(3) status with the IRS, other than institutions of higher education', 'Small businesses', 'Others (see text field)'],
  'posted', 'https://www.grants.gov/search-results-detail/777001');
SELECT tests.assert(app_private.backfill_catalog_from_grants_gov_raw() >= 1, 'backfill ran');
SELECT tests.assert(app_private.backfill_catalog_from_grants_gov_raw() >= 1, 'backfill is re-runnable');
SELECT tests.assert((SELECT count(*) FROM public.funding_opportunities WHERE opportunity_number = 'HHS-LEGACY-01') = 1, 'backfill idempotent');
SELECT tests.assert((SELECT applicant_types = ARRAY['nonprofit_501c3','other','small_business'] AND verification_status = 'verified_open'
  AND geo_scope = 'national' AND 'sam' = ANY(registrations_required)
  FROM public.funding_opportunities WHERE opportunity_number = 'HHS-LEGACY-01'), 'backfill maps Grants.gov fields');

-- ── Batch ingest and closing items a complete pass no longer lists ──────────
SELECT tests.assert((public.ingest_funding_opportunities('grants-gov', jsonb_build_array(
  jsonb_build_object('external_id', 'b1', 'record', jsonb_build_object('title', 'Batch One', 'opportunity_number', 'B-1', 'source_state', 'open')),
  jsonb_build_object('external_id', 'b2', 'record', jsonb_build_object('title', 'x')),            -- too short: fails CHECK
  jsonb_build_object('external_id', 'b3', 'record', jsonb_build_object('title', 'Batch Three', 'opportunity_number', 'B-3', 'source_state', 'open'))
)) ->> 'inserted')::int = 2, 'batch inserts valid items');
SELECT tests.assert((public.ingest_funding_opportunities('grants-gov', '[{"external_id":"b2","record":{"title":"x"}}]'::jsonb) ->> 'failed')::int = 1, 'bad item reported, not fatal');
UPDATE public.opportunity_source_records SET last_seen_at = now() - interval '1 hour' WHERE external_id = 'b1';
UPDATE public.opportunity_source_records SET last_seen_at = now() + interval '1 hour' WHERE external_id <> 'b1';
SELECT tests.assert(public.close_unseen_source_items('grants-gov', now()) = 1, 'unseen official item closed');
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE opportunity_number = 'B-1') = 'closed', 'closed status derived');
SELECT tests.login('00000000-0000-0000-0000-0000000000f1');
DO $$ BEGIN
  BEGIN
    PERFORM public.close_unseen_source_items('grants-gov', now());
    RAISE EXCEPTION 'ASSERTION FAILED: subscriber closed items';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT tests.logout();

-- ── Leases and list/detail provenance ───────────────────────────────────────
SELECT tests.assert(public.claim_source_lease('grants-gov', 5), 'first lease claim succeeds');
SELECT tests.assert(NOT public.claim_source_lease('grants-gov', 5), 'second concurrent claim refused');
SELECT public.record_source_run('grants-gov', true, '{"inserted":1}'::jsonb);
SELECT tests.assert(public.claim_source_lease('grants-gov', 5), 'lease released by record_source_run');
SELECT public.record_source_run('grants-gov', true);
SELECT tests.assert(NOT public.claim_source_lease('fixture-unreviewed', 5), 'disabled source cannot be leased');
SELECT public.ingest_funding_opportunity('grants-gov', 'b3', jsonb_build_object('title', 'Batch Three', 'opportunity_number', 'B-3',
  'contact_email', 'pm@agency.gov'), '{"synopsis":{}}'::jsonb, NULL, 'detail');
SELECT tests.assert((SELECT detail_fetched_at IS NOT NULL AND raw ? 'detail' AND raw ? 'list' FROM public.opportunity_source_records WHERE external_id = 'b3'),
  'detail payload stored next to listing payload');
SELECT tests.assert((SELECT action FROM public.ingest_funding_opportunity('grants-gov', 'b3', jsonb_build_object('title', 'Batch Three', 'opportunity_number', 'B-3',
  'contact_email', 'pm@agency.gov'), '{"synopsis":{}}'::jsonb, NULL, 'detail')) = 'unchanged', 'identical detail is unchanged');
SELECT tests.assert((SELECT contact_email FROM public.funding_opportunities WHERE opportunity_number = 'B-3') = 'pm@agency.gov', 'detail fields applied');
SELECT public.record_link_check((SELECT id FROM public.funding_opportunities WHERE opportunity_number = 'B-3'), 403, NULL);
SELECT tests.assert((SELECT link_ok IS NULL AND last_link_check_at IS NOT NULL FROM public.funding_opportunities WHERE opportunity_number = 'B-3'),
  'inconclusive link check does not mark the link broken');
SELECT tests.assert((SELECT count(*) FROM cron.job WHERE jobname IN ('discovery-run-hourly', 'link-check-6h')
  AND command LIKE '%x-cron-secret%') = 2, 'discovery and link-check scheduled with cron secret');

-- A lead source that created a row may update it (e.g. a curated monthly deadline moves) ───
SELECT public.ingest_funding_opportunity('fixture-newsletter', 'own-1', jsonb_build_object('title', 'Owned Lead Program', 'close_date', current_date + 10));
SELECT public.ingest_funding_opportunity('fixture-newsletter', 'own-1', jsonb_build_object('title', 'Owned Lead Program', 'close_date', current_date + 40));
SELECT tests.assert((SELECT close_date FROM public.funding_opportunities WHERE title = 'Owned Lead Program') = current_date + 40, 'owning lead source updates its own row');
SELECT tests.assert((SELECT amount_max FROM public.funding_opportunities WHERE dedupe_key = 'num:usdarbdg2027') = 500000, 'still cannot overwrite official rows');

-- Official-page confirmation (curated sources) ────────────────────────────
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE title = 'Owned Lead Program') = 'verification_pending', 'lead row pending before page check');
SELECT public.record_official_page_check((SELECT id FROM public.funding_opportunities WHERE title = 'Owned Lead Program'), true, 200, '{}'::jsonb);
SELECT tests.assert((SELECT verified_by = 'automated:official-page' FROM public.funding_opportunities WHERE title = 'Owned Lead Program'), 'page check confirms');
SELECT public.record_official_page_check((SELECT id FROM public.funding_opportunities WHERE title = 'Owned Lead Program'), false, 200, '{"failures":["marker missing"]}'::jsonb);
SELECT tests.assert((SELECT verification_status FROM public.funding_opportunities WHERE title = 'Owned Lead Program') = 'verification_pending', 'failed page check withdraws confirmation');
SELECT tests.assert((SELECT count(DISTINCT category) FROM public.funding_sources WHERE ingestion_enabled) >= 4, 'federal, state, corporate and individual source categories enabled');
SELECT tests.assert((SELECT NOT ingestion_enabled FROM public.funding_sources WHERE slug = 'grantwatch'), 'unlicensed commercial database stays disabled');

-- ── ZIP → county (Census 2020 relationship file) ────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000f1');
SELECT tests.assert(public.resolve_zip('98004') #>> '{primary_county,fips}' = '53033', 'ZIP 98004 → King County, WA');
SELECT tests.assert(public.resolve_zip('98004') ->> 'state' = 'WA', 'ZIP 98004 → WA');
SELECT tests.assert(public.resolve_zip('98004-1234') ->> 'zip' = '98004', 'ZIP+4 accepted');
SELECT tests.assert(public.resolve_zip('00000') IS NULL AND public.resolve_zip('abc') IS NULL, 'unknown ZIP resolves to nothing');
SELECT tests.assert(jsonb_array_length(public.resolve_zip('30005') -> 'counties') >= 1, 'multi-county ZIPs list all counties');
SELECT tests.logout();

-- ── Detail read (Phase 5) ───────────────────────────────────────────────────
SELECT tests.login('00000000-0000-0000-0000-0000000000f1');
SELECT tests.assert((SELECT public.get_funding_opportunity(id) #>> '{opportunity,title}' FROM public.funding_opportunities
                      WHERE opportunity_number = 'USDA-RBDG-2027') IS NOT NULL, 'subscriber reads the detail record');
SELECT tests.assert((SELECT NOT (public.get_funding_opportunity(id) -> 'opportunity' ?| ARRAY['search_tsv','dedupe_key','primary_source_id'])
                       FROM public.funding_opportunities WHERE opportunity_number = 'USDA-RBDG-2027'), 'detail hides internal columns');
SELECT tests.assert((SELECT jsonb_array_length(public.get_funding_opportunity(id) -> 'sources') >= 1
                       AND NOT (public.get_funding_opportunity(id) #> '{sources,0}' ? 'raw')
                       FROM public.funding_opportunities WHERE opportunity_number = 'USDA-RBDG-2027'), 'detail lists provenance without raw payloads');
SELECT tests.assert(public.get_funding_opportunity(gen_random_uuid()) IS NULL, 'unknown id returns nothing');
SELECT tests.logout();
SELECT tests.assert(NOT has_function_privilege('anon', 'public.get_funding_opportunity(uuid)', 'EXECUTE')
                    AND NOT has_function_privilege('anon', 'public.resolve_zip(text)', 'EXECUTE'), 'anon cannot read detail or resolve ZIPs');

-- ── Contracts & Projects (Phase 4c) ─────────────────────────────────────────
SELECT tests.assert((SELECT action FROM public.ingest_funding_opportunity('wa-webs', 'webs-1', jsonb_build_object(
  'title', 'Temporary Staffing Services', 'opportunity_number', 'RFP-2026-011', 'provider_name', 'Washington State Lottery',
  'provider_type', 'state_agency', 'category', 'contract', 'solicitation_type', 'rfp', 'close_date', (current_date + 20)::text,
  'questions_due_date', (current_date + 5)::text, 'geo_scope', 'state', 'geo_states', jsonb_build_array('WA'),
  'official_source_url', 'https://pr-webs-vendor.des.wa.gov/Search_BidDetails.aspx?ID=1', 'source_state', 'open',
  'set_asides', jsonb_build_array('inclusion_plan'),
  'eligibility_text', 'Open to vendors registered in WEBS; qualifications are in the solicitation documents.'), '{}'::jsonb, NULL, 'list')) = 'inserted', 'WEBS contract ingests');
SELECT tests.assert((SELECT action FROM public.ingest_funding_opportunity('wa-webs', 'webs-2', jsonb_build_object(
  'title', 'Conference venues', 'opportunity_number', 'RFP-2026-011', 'provider_name', 'Administrative Office of the Courts',
  'category', 'contract', 'source_state', 'open'), '{}'::jsonb, NULL, 'list')) = 'inserted',
  'same solicitation number at a different agency is a different contract');
SELECT tests.assert((SELECT opportunity_kind = 'contract' AND solicitation_type = 'rfp' AND verification_status = 'verified_open'
                       AND questions_due_date IS NOT NULL FROM public.funding_opportunities WHERE title = 'Temporary Staffing Services'),
  'contract kind derived, solicitation facts stored, official source verified');
SELECT tests.login('00000000-0000-0000-0000-0000000000f1');
SELECT tests.assert((public.search_funding_opportunities(_kinds => ARRAY['contract'], _states => ARRAY['WA'])) -> 'items' @> '[{"title":"Temporary Staffing Services","opportunity_kind":"contract","solicitation_type":"rfp"}]',
  'Contracts tab finds the WA solicitation');
SELECT tests.assert(NOT ((public.search_funding_opportunities(_kinds => ARRAY['grant'], _limit => 100)) -> 'items' @> '[{"opportunity_kind":"contract"}]'),
  'Grants tab excludes contracts');
SELECT tests.logout();
