-- Phase 8b: application workspace — compliance matrix, submission plan, human approval gate.
-- Fixture: ada (paid, owns A, nonprofit), ben = grant writer in A, cy = viewer in A, dee (paid, owns D).
SET client_min_messages = warning;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-000000080a01', 'ada@example.com', now()),
  ('00000000-0000-0000-0000-000000080a02', 'ben@example.com', now()),
  ('00000000-0000-0000-0000-000000080a03', 'cy@example.com', now()),
  ('00000000-0000-0000-0000-000000080a04', 'dee@example.com', now());
UPDATE public.profiles SET plan_tier = 'agency', subscription_status = 'active'
 WHERE id IN ('00000000-0000-0000-0000-000000080a01', '00000000-0000-0000-0000-000000080a04');
INSERT INTO public.companies (id, owner_id, name, profile_kind) VALUES
  ('80808080-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000080a01', 'Org A (nonprofit)', 'organization'),
  ('80808080-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000080a04', 'Org D', 'organization');
INSERT INTO public.company_members (company_id, user_id, role) VALUES
  ('80808080-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000080a02', 'grant_writer'),
  ('80808080-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000080a03', 'viewer');
INSERT INTO public.applicant_profiles (company_id, applicant_types, hq_state, states_served, registrations)
VALUES ('80808080-0000-0000-0000-000000000001', ARRAY['nonprofit_501c3'], 'WA', ARRAY['WA'], '{"sam":{"status":"in_progress"}}');
INSERT INTO public.documents (id, company_id, uploaded_by, file_name, storage_path, category)
VALUES ('80808080-d0c0-0000-0000-000000000001', '80808080-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000080a01',
        'irs-letter.pdf', '80808080-0000-0000-0000-000000000001/80808080-d0c0-0000-0000-000000000001/irs-letter.pdf', '501c3');

SELECT public.ingest_funding_opportunity('grants-gov', 'app-1', jsonb_build_object('title', 'Community health worker grant',
  'opportunity_number', 'APP-1', 'provider_name', 'Test Agency', 'category', 'grant', 'close_date', (current_date + 30)::text,
  'applicant_types', jsonb_build_array('nonprofit_501c3'), 'registrations_required', jsonb_build_array('sam'), 'geo_scope', 'national',
  'required_documents', jsonb_build_array('IRS 501(c)(3) determination letter', 'Most recent audited financial statements'),
  'submission_method', 'Email the complete application to grants@testagency.gov', 'application_url', 'https://www.grants.gov/app-1',
  'official_source_url', 'https://www.grants.gov/app-1', 'source_state', 'open'), '{}'::jsonb, NULL, 'list');
SELECT public.ingest_funding_opportunity('grants-gov', 'app-2', jsonb_build_object('title', 'Tribal-only infrastructure grant',
  'opportunity_number', 'APP-2', 'provider_name', 'Test Agency', 'category', 'grant', 'close_date', (current_date + 30)::text,
  'applicant_types', jsonb_build_array('tribal_government'), 'geo_scope', 'national',
  'official_source_url', 'https://www.grants.gov/app-2', 'source_state', 'open'), '{}'::jsonb, NULL, 'list');
CREATE TEMP TABLE t080 (k text PRIMARY KEY, v uuid);
INSERT INTO t080 SELECT 'opp1', id FROM public.funding_opportunities WHERE opportunity_number = 'APP-1';
INSERT INTO t080 SELECT 'opp2', id FROM public.funding_opportunities WHERE opportunity_number = 'APP-2';
GRANT SELECT, INSERT ON t080 TO authenticated;

-- The grant writer starts an application; approval fields cannot be forged on insert.
SELECT tests.login('00000000-0000-0000-0000-000000080a02');
INSERT INTO public.grants (id, company_id, created_by, name, opportunity_id, approved_at, approved_by)
VALUES ('80808080-6000-0000-0000-000000000001', '80808080-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000080a02',
        'Community health worker grant', (SELECT v FROM t080 WHERE k = 'opp1'), now(), '00000000-0000-0000-0000-000000080a02');
SELECT tests.assert((SELECT approved_at IS NULL AND approved_by IS NULL FROM public.grants WHERE id = '80808080-6000-0000-0000-000000000001'),
  'approval cannot be set when creating an application');
INSERT INTO public.grants (id, company_id, created_by, name, opportunity_id)
VALUES ('80808080-6000-0000-0000-000000000002', '80808080-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000080a02',
        'Tribal-only infrastructure grant', (SELECT v FROM t080 WHERE k = 'opp2'));

SELECT public.prepare_application('80808080-6000-0000-0000-000000000001');
CREATE TEMP TABLE t080r AS SELECT requirements r, submission_plan p FROM public.grants WHERE id = '80808080-6000-0000-0000-000000000001';
SELECT tests.assert((SELECT r FROM t080r) @> '[{"id":"elig:registration:sam","status":"open","mandatory":true,"origin":"eligibility"}]',
  'registration in progress is an open mandatory item');
SELECT tests.assert((SELECT r FROM t080r) @> '[{"category":"document","status":"met","origin":"listing","document_id":"80808080-d0c0-0000-0000-000000000001"}]',
  'determination letter matched to the vault document');
SELECT tests.assert((SELECT r FROM t080r) @> '[{"category":"document","status":"open","text":"Most recent audited financial statements"}]',
  'missing financial statements stay open');
SELECT tests.assert((SELECT r FROM t080r) @> '[{"id":"sub:deadline","status":"open","mandatory":true}]', 'deadline item present');
SELECT tests.assert(NOT ((SELECT r FROM t080r) @> '[{"origin":"standard"}]'), 'no generic items when the listing names its documents');
SELECT tests.assert((SELECT p ->> 'method' FROM t080r) = 'email' AND (SELECT p ->> 'email' FROM t080r) = 'grants@testagency.gov',
  'email submission only with an address stated by the official source');
SELECT tests.assert((SELECT p ->> 'email_source_quote' FROM t080r) LIKE '%grants@testagency.gov%', 'the email comes with its source text');

-- The grant writer's own status changes survive a refresh; eligibility items are always recomputed.
UPDATE public.grants SET requirements = (
  SELECT jsonb_agg(CASE WHEN x ->> 'text' = 'Most recent audited financial statements' THEN x || '{"status":"met","note":"FY2025 audit"}'
                        WHEN x ->> 'id' = 'elig:registration:sam' THEN x || '{"status":"met"}' ELSE x END)
    FROM jsonb_array_elements(requirements) x)
 WHERE id = '80808080-6000-0000-0000-000000000001';
SELECT public.prepare_application('80808080-6000-0000-0000-000000000001');
SELECT tests.assert((SELECT requirements FROM public.grants WHERE id = '80808080-6000-0000-0000-000000000001') @>
  '[{"text":"Most recent audited financial statements","status":"met","note":"FY2025 audit"}]', 'user status on a document item kept');
SELECT tests.assert((SELECT requirements FROM public.grants WHERE id = '80808080-6000-0000-0000-000000000001') @>
  '[{"id":"elig:registration:sam","status":"open"}]', 'eligibility item cannot be marked met by hand (recomputed)');

-- Invalid shapes are refused.
DO $$ BEGIN
  BEGIN
    UPDATE public.grants SET requirements = '[{"id":"user:1","text":"x","category":"bogus","status":"open","origin":"user","mandatory":true}]'
     WHERE id = '80808080-6000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: bad requirement accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    UPDATE public.grants SET budget = '{"lines":[{"category":"personnel","amount":-5}]}' WHERE id = '80808080-6000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: negative budget line accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    UPDATE public.grants SET submission_plan = '{"method":"portal","url":"javascript:alert(1)"}' WHERE id = '80808080-6000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: script URL accepted as the submission link';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.approve_application('80808080-6000-0000-0000-000000000001', '{}');
    RAISE EXCEPTION 'ASSERTION FAILED: grant writer approved';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.grants SET approved_at = now() WHERE id = '80808080-6000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: approval written directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
UPDATE public.grants SET budget = '{"lines":[{"category":"personnel","description":"Community health worker (0.5 FTE)","amount":24000,"basis":"0.5 x $48,000"}]}',
       draft_content = '{"statement_of_need":"Draft."}'
 WHERE id = '80808080-6000-0000-0000-000000000001';
SELECT public.prepare_application('80808080-6000-0000-0000-000000000002');
SELECT tests.assert((SELECT requirements FROM public.grants WHERE id = '80808080-6000-0000-0000-000000000002') @>
  '[{"id":"elig:applicant_type","status":"blocked"}]', 'failed mandatory eligibility is blocked');
SELECT tests.assert((SELECT requirements FROM public.grants WHERE id = '80808080-6000-0000-0000-000000000002') @> '[{"origin":"standard","mandatory":false}]',
  'typical items are added, marked not mandatory, when the listing names no documents');
SELECT tests.logout();

SELECT tests.login('00000000-0000-0000-0000-000000080a03');   -- viewer
DO $$ BEGIN
  BEGIN
    PERFORM public.prepare_application('80808080-6000-0000-0000-000000000001');
    RAISE EXCEPTION 'ASSERTION FAILED: viewer prepared an application';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT tests.logout();
SELECT tests.login('00000000-0000-0000-0000-000000080a04');   -- another organization
DO $$ BEGIN
  BEGIN
    PERFORM public.prepare_application('80808080-6000-0000-0000-000000000001');
    RAISE EXCEPTION 'ASSERTION FAILED: outsider prepared an application';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.approve_application('80808080-6000-0000-0000-000000000001', '{}');
    RAISE EXCEPTION 'ASSERTION FAILED: outsider approved an application';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT tests.logout();

-- The owner approves: open mandatory items must be acknowledged one by one; eligibility failures can't be acknowledged away.
SELECT tests.login('00000000-0000-0000-0000-000000080a01');
DO $$ BEGIN
  BEGIN
    PERFORM public.approve_application('80808080-6000-0000-0000-000000000001', '{}');
    RAISE EXCEPTION 'ASSERTION FAILED: approved with unacknowledged open items';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%elig:registration:sam%' THEN RAISE EXCEPTION 'ASSERTION FAILED: open item not named: %', SQLERRM; END IF;
  END;
  BEGIN
    UPDATE public.grants SET requirements = (SELECT jsonb_agg(x || '{"status":"met"}') FROM jsonb_array_elements(requirements) x)
     WHERE id = '80808080-6000-0000-0000-000000000002';
    PERFORM public.approve_application('80808080-6000-0000-0000-000000000002', ARRAY['elig:applicant_type']);
    RAISE EXCEPTION 'ASSERTION FAILED: approved despite a failed mandatory eligibility rule';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM NOT LIKE '%mandatory requirement is not met%' THEN RAISE; END IF;
  END;
END $$;
SELECT public.approve_application('80808080-6000-0000-0000-000000000001', ARRAY['elig:registration:sam', 'sub:deadline']);
SELECT tests.assert((SELECT approved_by FROM public.grants WHERE id = '80808080-6000-0000-0000-000000000001') = '00000000-0000-0000-0000-000000080a01',
  'approval recorded with the approver');
SELECT tests.assert((SELECT approval -> 'acknowledged_open' FROM public.grants WHERE id = '80808080-6000-0000-0000-000000000001') ? 'elig:registration:sam',
  'acknowledged items are recorded');
SELECT tests.logout();

-- Any content change withdraws the approval; stage changes don't.
SELECT tests.login('00000000-0000-0000-0000-000000080a02');
UPDATE public.grants SET stage = 'ready_for_review' WHERE id = '80808080-6000-0000-0000-000000000001';
SELECT tests.assert((SELECT approved_at IS NOT NULL FROM public.grants WHERE id = '80808080-6000-0000-0000-000000000001'), 'stage change keeps approval');
UPDATE public.grants SET draft_content = '{"statement_of_need":"Edited after approval."}' WHERE id = '80808080-6000-0000-0000-000000000001';
SELECT tests.assert((SELECT approved_at IS NULL AND approval IS NULL FROM public.grants WHERE id = '80808080-6000-0000-0000-000000000001'),
  'editing the draft withdraws the approval');
SELECT tests.logout();

SELECT tests.login('00000000-0000-0000-0000-000000080a01');
DO $$ BEGIN
  BEGIN
    UPDATE public.grants SET stage = 'submitted' WHERE id = '80808080-6000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: submitted without a current approval';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT public.approve_application('80808080-6000-0000-0000-000000000001', ARRAY['elig:registration:sam', 'sub:deadline']);
UPDATE public.grants SET stage = 'submitted' WHERE id = '80808080-6000-0000-0000-000000000001';
SELECT tests.assert((SELECT stage = 'submitted' AND submitted_by = '00000000-0000-0000-0000-000000080a01'
                       FROM public.grants WHERE id = '80808080-6000-0000-0000-000000000001'), 'approved package can be marked submitted by a person');
SELECT public.revoke_application_approval('80808080-6000-0000-0000-000000000002');
SELECT tests.logout();

-- Pipeline rows that never used the workspace keep the original gate only.
SELECT tests.login('00000000-0000-0000-0000-000000080a01');
INSERT INTO public.grants (id, company_id, created_by, name, stage)
VALUES ('80808080-6000-0000-0000-000000000003', '80808080-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000080a01', 'Legacy grant', 'ready_for_review');
UPDATE public.grants SET stage = 'submitted' WHERE id = '80808080-6000-0000-0000-000000000003';
SELECT tests.assert((SELECT stage = 'submitted' FROM public.grants WHERE id = '80808080-6000-0000-0000-000000000003'), 'legacy pipeline rows unaffected');
SELECT tests.logout();
