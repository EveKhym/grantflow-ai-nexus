-- AI match review (stage 2): the database only accepts bounded, outcome-free reviews of matches that passed the
-- deterministic rules, never changes tier/eligibility/score, and clears reviews when a match is later excluded.
-- Uses listings M1/M2/M7 from 040. Fixture: rey (paid) owns Org R; matches are written as the deterministic job would.
SET client_min_messages = warning;
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000009a1', 'rey@example.com', now());
UPDATE public.profiles SET plan_tier = 'agency', subscription_status = 'active' WHERE id = '00000000-0000-0000-0000-0000000009a1';
INSERT INTO public.companies (id, owner_id, name) VALUES ('99999999-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000009a1', 'Org R');
INSERT INTO public.applicant_profiles (company_id, applicant_types, hq_state, services_summary, planned_services)
VALUES ('99999999-0000-0000-0000-0000000000a1', '{small_business}', 'WA', 'In-home respite care', 'Adult day center');
CREATE TEMP TABLE rid AS SELECT opportunity_number AS n, id FROM public.funding_opportunities WHERE opportunity_number IN ('M1', 'M2', 'M7');
INSERT INTO public.profile_matches (company_id, opportunity_id, score, tier, eligibility, reasons, actions, status)
SELECT '99999999-0000-0000-0000-0000000000a1', id,
       CASE n WHEN 'M2' THEN 58 WHEN 'M1' THEN 30 ELSE 50 END,
       CASE n WHEN 'M2' THEN 'good_possibility' WHEN 'M1' THEN 'partner' ELSE 'not_eligible' END,
       CASE n WHEN 'M7' THEN 'not_eligible' ELSE 'needs_review' END, '["Related terms: respite"]', '[]',
       CASE n WHEN 'M1' THEN 'dismissed' ELSE 'new' END
  FROM rid;

-- Work list: only the pursuable, non-dismissed match, with planned services labelled as not current.
SELECT public.matches_for_ai_review(8, 200) AS wl \gset
SELECT tests.assert((SELECT jsonb_array_length(c -> 'matches') = 1 AND c -> 'matches' -> 0 ->> 'title' LIKE 'Respite care and in-home%'
                            AND c -> 'profile' ->> 'planned_services_not_current' = 'Adult day center'
                       FROM jsonb_array_elements(:'wl'::jsonb) c WHERE c ->> 'company_id' = '99999999-0000-0000-0000-0000000000a1'),
  'work list holds only the eligible-path, non-dismissed match');

-- Rules enforced by the database
SELECT public.record_ai_review('99999999-0000-0000-0000-0000000000a1', (SELECT id FROM rid WHERE n = 'M2'),
  '{"relevance":"strong","explanation":"The listing funds in-home respite care, which you provide today.","evidence":["respite care providers"],"adjust":25,"model":"m"}');
SELECT tests.assert((SELECT ai_adjust = 10 AND score = 58 AND tier = 'good_possibility' AND eligibility = 'needs_review'
                            AND ai_review ->> 'relevance' = 'strong' AND ai_reviewed_at IS NOT NULL
                       FROM public.profile_matches WHERE company_id = '99999999-0000-0000-0000-0000000000a1' AND opportunity_id = (SELECT id FROM rid WHERE n = 'M2')),
  'adjustment clamped to +10; score, tier and eligibility unchanged');
SELECT public.record_ai_review('99999999-0000-0000-0000-0000000000a1', (SELECT id FROM rid WHERE n = 'M2'),
  '{"relevance":"weak","explanation":"Mostly about something else entirely here.","evidence":["x"],"adjust":7}');
SELECT tests.assert((SELECT ai_adjust FROM public.profile_matches WHERE company_id = '99999999-0000-0000-0000-0000000000a1' AND opportunity_id = (SELECT id FROM rid WHERE n = 'M2')) = 0,
  'a weak verdict cannot raise the ranking');
DO $$ BEGIN
  PERFORM public.record_ai_review('99999999-0000-0000-0000-0000000000a1', (SELECT id FROM rid WHERE n = 'M7'),
    '{"relevance":"strong","explanation":"Perfect fit for your respite services.","evidence":["Respite care"],"adjust":10}');
  RAISE EXCEPTION 'ASSERTION FAILED: AI reviewed a match excluded by a mandatory requirement';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  PERFORM public.record_ai_review('99999999-0000-0000-0000-0000000000a1', (SELECT id FROM rid WHERE n = 'M2'),
    '{"relevance":"strong","explanation":"You are guaranteed to be funded by this program.","evidence":["respite"],"adjust":10}');
  RAISE EXCEPTION 'ASSERTION FAILED: outcome promise stored';
EXCEPTION WHEN invalid_parameter_value THEN NULL; END $$;
DO $$ BEGIN
  PERFORM public.record_ai_review('99999999-0000-0000-0000-0000000000a1', (SELECT id FROM rid WHERE n = 'M2'),
    '{"relevance":"eligible","explanation":"Some explanation text here.","adjust":0}');
  RAISE EXCEPTION 'ASSERTION FAILED: invalid relevance stored';
EXCEPTION WHEN invalid_parameter_value THEN NULL; END $$;

-- Reviewed matches leave the work list until the listing changes.
SELECT tests.assert(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.matches_for_ai_review(8, 200)) c WHERE c ->> 'company_id' = '99999999-0000-0000-0000-0000000000a1'),
  'reviewed match not re-reviewed');
-- (one transaction: now() is fixed, so date the review an hour back, then change the listing)
UPDATE public.profile_matches SET ai_reviewed_at = now() - interval '1 hour' WHERE company_id = '99999999-0000-0000-0000-0000000000a1';
UPDATE public.funding_opportunities SET summary = summary || ' Updated.' WHERE id = (SELECT id FROM rid WHERE n = 'M2');
SELECT tests.assert(EXISTS (SELECT 1 FROM jsonb_array_elements(public.matches_for_ai_review(8, 200)) c WHERE c ->> 'company_id' = '99999999-0000-0000-0000-0000000000a1'),
  'changed listing is reviewed again');

-- A later deterministic exclusion wipes the AI review at once.
UPDATE public.profile_matches SET tier = 'not_eligible', eligibility = 'not_eligible'
 WHERE company_id = '99999999-0000-0000-0000-0000000000a1' AND opportunity_id = (SELECT id FROM rid WHERE n = 'M2');
SELECT tests.assert((SELECT ai_review IS NULL AND ai_adjust IS NULL AND ai_reviewed_at IS NULL FROM public.profile_matches
                      WHERE company_id = '99999999-0000-0000-0000-0000000000a1' AND opportunity_id = (SELECT id FROM rid WHERE n = 'M2')),
  'exclusion clears the AI review');

-- Members can't write AI fields or call the reviewer functions.
SELECT tests.login('00000000-0000-0000-0000-0000000009a1');
DO $$ BEGIN
  UPDATE public.profile_matches SET ai_adjust = 10 WHERE company_id = '99999999-0000-0000-0000-0000000000a1';
  RAISE EXCEPTION 'ASSERTION FAILED: member wrote ai_adjust';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  PERFORM public.record_ai_review('99999999-0000-0000-0000-0000000000a1', (SELECT id FROM public.funding_opportunities WHERE opportunity_number = 'M2'), '{}');
  RAISE EXCEPTION 'ASSERTION FAILED: member recorded a review';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT tests.logout();
SELECT tests.assert(NOT has_function_privilege('authenticated', 'public.matches_for_ai_review(integer, integer)', 'EXECUTE')
                AND NOT has_function_privilege('anon', 'public.record_ai_review(uuid, uuid, jsonb)', 'EXECUTE'), 'reviewer functions are service-role only');
SELECT tests.assert((SELECT schedule FROM cron.job WHERE jobname = 'match-review') = '55 * * * *'
                AND (SELECT command FROM cron.job WHERE jobname = 'match-review') LIKE '%functions/v1/match-review%x-cron-secret%',
  'review runs at :55, after briefing prep (:50)');
