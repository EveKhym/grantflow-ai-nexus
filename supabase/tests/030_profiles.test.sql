-- Phase 6: applicant profiles, official codes, readiness catalog, deterministic eligibility. One transaction, rolled back.
-- Fixture: olive (paid, owns Org H "home care" and Ind I "individual"); nate (paid, owns Org N); vera = viewer in Org H.
SET client_min_messages = warning;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-0000000006a1', 'olive@example.com', now()),
  ('00000000-0000-0000-0000-0000000006a2', 'nate@example.com', now()),
  ('00000000-0000-0000-0000-0000000006a3', 'vera@example.com', now());
UPDATE public.profiles SET plan_tier = 'agency', subscription_status = 'active'
 WHERE id IN ('00000000-0000-0000-0000-0000000006a1', '00000000-0000-0000-0000-0000000006a2');
INSERT INTO public.companies (id, owner_id, name, profile_kind) VALUES
  ('66666666-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000006a1', 'Org H (home care)', 'organization'),
  ('66666666-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000006a1', 'Olive (individual)', 'individual'),
  ('66666666-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000006a2', 'Org N', 'organization');
INSERT INTO public.company_members (company_id, user_id, role) VALUES
  ('66666666-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000006a3', 'viewer');

-- Reference data loaded from the official lists
SELECT tests.assert((SELECT count(*) FROM public.ref_naics WHERE level = 6) > 1000, 'NAICS 2022 six-digit codes loaded');
SELECT tests.assert((SELECT title FROM public.ref_naics WHERE code = '621610') = 'Home Health Care Services', 'NAICS title without trilateral marker');
SELECT tests.assert((SELECT count(*) FROM public.ref_psc) > 3000, 'PSC codes loaded');
SELECT tests.assert((SELECT count(*) FROM public.registration_catalog WHERE official_url ~ '^https://') >= 14, 'readiness catalog with official links');

-- Owner creates profiles for each of their organizations; codes are validated against official lists
SELECT tests.login('00000000-0000-0000-0000-0000000006a1');
INSERT INTO public.applicant_profiles (company_id, applicant_types, hq_state, hq_county_fips, hq_city, states_served, naics_codes,
  ownership, registrations, field_provenance)
VALUES ('66666666-0000-0000-0000-000000000001', ARRAY['small_business','for_profit'], 'WA', '53033', 'Bellevue', ARRAY['WA'],
  ARRAY['621610','624120'], ARRAY['women_owned'], '{"sam":{"status":"none"},"state_vendor":{"status":"active"}}',
  '{"naics_codes":{"source":"founder","confirmed":true}}');
INSERT INTO public.applicant_profiles (company_id, applicant_types, hq_state, states_served)
VALUES ('66666666-0000-0000-0000-000000000002', ARRAY['individual','artist'], 'WA', ARRAY['WA']);
DO $$ BEGIN
  BEGIN
    UPDATE public.applicant_profiles SET naics_codes = ARRAY['999999'] WHERE company_id = '66666666-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: invented NAICS code accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    UPDATE public.applicant_profiles SET naics_codes = ARRAY['6216'] WHERE company_id = '66666666-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: 4-digit industry group accepted as a NAICS code';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    UPDATE public.applicant_profiles SET psc_codes = ARRAY['ZZZZ'] WHERE company_id = '66666666-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: invented PSC accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    UPDATE public.applicant_profiles SET registrations = '{"sam":{"status":"maybe"}}' WHERE company_id = '66666666-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: bad registration status accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
UPDATE public.applicant_profiles SET psc_codes = ARRAY['Q201'] WHERE company_id = '66666666-0000-0000-0000-000000000001';
SELECT tests.assert((SELECT psc_codes FROM public.applicant_profiles WHERE company_id = '66666666-0000-0000-0000-000000000001') = ARRAY['Q201'], 'official PSC accepted');
SELECT tests.assert((SELECT count(*) FROM public.applicant_profiles) = 2, 'owner sees both of their profiles');
DO $$ BEGIN
  BEGIN
    INSERT INTO public.applicant_profiles (company_id) VALUES ('66666666-0000-0000-0000-000000000003');
    RAISE EXCEPTION 'ASSERTION FAILED: profile created for someone else''s organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT tests.logout();

-- Isolation: another subscriber can't read; a viewer can read but not edit
SELECT tests.login('00000000-0000-0000-0000-0000000006a2');
SELECT tests.assert((SELECT count(*) FROM public.applicant_profiles) = 0, 'other subscriber cannot read profiles');
SELECT tests.logout();
SELECT tests.login('00000000-0000-0000-0000-0000000006a3');
SELECT tests.assert((SELECT count(*) FROM public.applicant_profiles) = 1, 'viewer reads their organization profile only');
UPDATE public.applicant_profiles SET hq_city = 'Hacked' WHERE company_id = '66666666-0000-0000-0000-000000000001';
SELECT tests.logout();
SELECT tests.assert((SELECT hq_city FROM public.applicant_profiles WHERE company_id = '66666666-0000-0000-0000-000000000001') = 'Bellevue', 'viewer cannot edit');

-- Authoritative code recommendations
SELECT tests.login('00000000-0000-0000-0000-0000000006a1');
SELECT tests.assert((public.recommend_classification_codes('home health care aide services for seniors') -> 'naics') @> '[{"code":"621610"}]',
  'home care description → NAICS 621610');
SELECT tests.assert((public.recommend_classification_codes('temporary staffing agency') -> 'naics') @> '[{"code":"561320"}]',
  'staffing description → NAICS 561320');
SELECT tests.assert(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.recommend_classification_codes('screen printing promotional products uniforms', 25) -> 'naics') x
                                 WHERE NOT EXISTS (SELECT 1 FROM public.ref_naics n WHERE n.code = x ->> 'code')), 'every recommendation is an official code');
-- Ranking quality on a real founder description: the right industries first, no one-word noise, no R&D PSC codes
SELECT tests.assert((SELECT jsonb_agg(x ->> 'code') FROM jsonb_array_elements((public.recommend_classification_codes(
  'non-medical home care, personal care, companionship, homemaker services, respite care, dementia care, in-home care for elderly and persons with disabilities', 3)) -> 'naics') x)
  @> '["624120","621610"]', 'home care description ranks elderly/disability services and home health care in the top 3');
SELECT tests.assert(NOT ((public.recommend_classification_codes(
  'non-medical home care, personal care, companionship, respite care, dementia care', 25)) -> 'naics') @> '[{"code":"561730"}]',
  'one shared word ("care") does not recommend Landscaping Services');
SELECT tests.assert(NOT EXISTS (SELECT 1 FROM jsonb_array_elements((public.recommend_classification_codes(
  'caregiver training, transitional housing, community development', 25)) -> 'psc') x WHERE x ->> 'code' ~ '^A'),
  'R&D PSC codes are not offered for a non-research description');
SELECT tests.assert((public.recommend_classification_codes('non-medical personal care and adult day care') -> 'psc') @> '[{"code":"R401"}]',
  'PSC R401 personal care (non-medical) is recommended');
SELECT tests.logout();

-- Opportunities for eligibility (service role)
SELECT public.ingest_funding_opportunity('grants-gov', 'elig-1', jsonb_build_object('title', 'Women-owned home care growth grant',
  'opportunity_number', 'ELIG-1', 'provider_name', 'Test Agency', 'category', 'grant', 'close_date', (current_date + 30)::text,
  'applicant_types', jsonb_build_array('small_business'), 'ownership_requirements', jsonb_build_array('women_owned'),
  'registrations_required', jsonb_build_array('sam'), 'geo_scope', 'national', 'eligibility_text', 'Small businesses.',
  'official_source_url', 'https://www.grants.gov/x', 'source_state', 'open'), '{}'::jsonb, NULL, 'list');
SELECT public.ingest_funding_opportunity('grants-gov', 'elig-2', jsonb_build_object('title', 'Nonprofit-only capacity grant',
  'opportunity_number', 'ELIG-2', 'provider_name', 'Test Agency', 'category', 'grant', 'close_date', (current_date + 30)::text,
  'applicant_types', jsonb_build_array('nonprofit_501c3'), 'geo_scope', 'state', 'geo_states', jsonb_build_array('OR'),
  'eligibility_text', 'Oregon nonprofits.', 'official_source_url', 'https://www.grants.gov/y', 'source_state', 'open'), '{}'::jsonb, NULL, 'list');
SELECT public.ingest_funding_opportunity('wa-webs', 'elig-3', jsonb_build_object('title', 'In-home personal care services',
  'opportunity_number', 'ELIG-3', 'provider_name', 'Social and Health Services, Department of', 'category', 'contract',
  'close_date', (current_date + 14)::text, 'naics_codes', jsonb_build_array('621610'), 'set_asides', jsonb_build_array('wosb'),
  'registrations_required', jsonb_build_array('state_vendor'), 'geo_scope', 'state', 'geo_states', jsonb_build_array('WA'),
  'eligibility_text', 'WEBS vendors.', 'official_source_url', 'https://pr-webs-vendor.des.wa.gov/z', 'source_state', 'open'), '{}'::jsonb, NULL, 'list');
SELECT public.ingest_funding_opportunity('grants-gov', 'elig-4', jsonb_build_object('title', 'Artist relief for individuals',
  'opportunity_number', 'ELIG-4', 'provider_name', 'Test Agency', 'category', 'grant', 'is_rolling', true,
  'applicant_types', jsonb_build_array('individual','artist'), 'geo_scope', 'national', 'eligibility_text', 'Artists.',
  'official_source_url', 'https://www.grants.gov/w', 'source_state', 'open'), '{}'::jsonb, NULL, 'list');

SELECT tests.login('00000000-0000-0000-0000-0000000006a1');
-- Org H × women-owned grant: eligible, but SAM.gov must be registered first
SELECT tests.assert((SELECT public.assess_eligibility('66666666-0000-0000-0000-000000000001', id) ->> 'overall' FROM public.funding_opportunities WHERE opportunity_number = 'ELIG-1') = 'eligible_with_actions',
  'home care org: eligible once SAM.gov is registered');
SELECT tests.assert((SELECT public.assess_eligibility('66666666-0000-0000-0000-000000000001', id) -> 'checks' FROM public.funding_opportunities WHERE opportunity_number = 'ELIG-1')
  @> '[{"key":"registration:sam","status":"action_needed","action_url":"https://sam.gov/content/entity-registration"},{"key":"ownership:women_owned","status":"pass"}]',
  'missing registration links to the official destination');
-- Org H × Oregon nonprofit grant: two mandatory failures
SELECT tests.assert((SELECT public.assess_eligibility('66666666-0000-0000-0000-000000000001', id) ->> 'overall' FROM public.funding_opportunities WHERE opportunity_number = 'ELIG-2') = 'not_eligible',
  'for-profit in WA is not eligible for an Oregon nonprofit grant');
-- Org H × WOSB-set-aside contract: NAICS matches, but the set-aside needs SBA WOSB certification
SELECT tests.assert((SELECT public.assess_eligibility('66666666-0000-0000-0000-000000000001', id) -> 'checks' FROM public.funding_opportunities WHERE opportunity_number = 'ELIG-3')
  @> '[{"key":"naics","status":"pass"},{"key":"set_aside:wosb","status":"fail"},{"key":"registration:state_vendor","status":"pass"}]',
  'women-owned is not the same as SBA WOSB-certified');
-- Individual profile × individual grant: eligible without any business profile
SELECT tests.assert((SELECT public.assess_eligibility('66666666-0000-0000-0000-000000000002', id) ->> 'overall' FROM public.funding_opportunities WHERE opportunity_number = 'ELIG-4') = 'eligible',
  'individual applicant is eligible without a business');
SELECT tests.assert((SELECT public.assess_eligibility('66666666-0000-0000-0000-000000000002', id) ->> 'overall' FROM public.funding_opportunities WHERE opportunity_number = 'ELIG-1') = 'not_eligible',
  'individual is not eligible for a small-business grant');
-- Unconfirmed AI suggestions don't count (D19)
UPDATE public.applicant_profiles SET field_provenance = '{"naics_codes":{"source":"ai_suggestion","confirmed":false}}' WHERE company_id = '66666666-0000-0000-0000-000000000001';
SELECT tests.assert((SELECT public.assess_eligibility('66666666-0000-0000-0000-000000000001', id) -> 'checks' FROM public.funding_opportunities WHERE opportunity_number = 'ELIG-3')
  @> '[{"key":"naics","status":"needs_confirmation"}]', 'unconfirmed AI-suggested NAICS codes are ignored');
SELECT tests.logout();

-- Another subscriber can't assess someone else's organization
SELECT tests.login('00000000-0000-0000-0000-0000000006a2');
SELECT tests.assert((SELECT public.assess_eligibility('66666666-0000-0000-0000-000000000001', id) FROM public.funding_opportunities WHERE opportunity_number = 'ELIG-1') IS NULL,
  'outsider gets no assessment of another subscriber''s organization');
SELECT tests.logout();
SELECT tests.assert(NOT has_function_privilege('anon', 'public.assess_eligibility(uuid, uuid)', 'EXECUTE')
                AND NOT has_function_privilege('anon', 'public.recommend_classification_codes(text, integer)', 'EXECUTE'), 'anon has no access');

-- AI cost controls
SELECT tests.assert(public.claim_ai_budget('66666666-0000-0000-0000-000000000001', NULL, 'profile_assistant', 1, 2, 1000), 'first AI call within budget');
SELECT tests.assert(public.claim_ai_budget('66666666-0000-0000-0000-000000000001', NULL, 'profile_assistant', 1, 2, 1000), 'second AI call within budget');
SELECT tests.assert(NOT public.claim_ai_budget('66666666-0000-0000-0000-000000000001', NULL, 'profile_assistant', 1, 2, 1000), 'third call over the per-organization budget');
SELECT tests.assert(NOT public.claim_ai_budget('66666666-0000-0000-0000-000000000003', NULL, 'matching', 1, 100, 2), 'platform-wide daily cap applies');
SELECT tests.login('00000000-0000-0000-0000-0000000006a1');
DO $$ BEGIN
  BEGIN PERFORM public.claim_ai_budget('66666666-0000-0000-0000-000000000001', NULL, 'profile_assistant', 1, 1000, 100000);
    RAISE EXCEPTION 'ASSERTION FAILED: subscriber can claim AI budget';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT tests.assert((SELECT count(*) FROM public.ai_usage_events) = 2, 'owner sees their organization usage only');
SELECT tests.logout();
