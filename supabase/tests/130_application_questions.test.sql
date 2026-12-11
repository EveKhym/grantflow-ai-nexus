-- Application questions: shape validation, word/character limits on final answers, approval needs final answers or an
-- acknowledgement per question, and editing an answer withdraws approval. Viewers can't edit; other organizations can't see.
SET client_min_messages = warning;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-000000130a01', 'q-owner@example.com', now()),
  ('00000000-0000-0000-0000-000000130a02', 'q-viewer@example.com', now()),
  ('00000000-0000-0000-0000-000000130a03', 'q-outsider@example.com', now());
UPDATE public.profiles SET plan_tier = 'team', subscription_status = 'active'
 WHERE id IN ('00000000-0000-0000-0000-000000130a01', '00000000-0000-0000-0000-000000130a03');
INSERT INTO public.companies (id, owner_id, name, profile_kind) VALUES
  ('13013013-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000130a01', 'Q Org', 'organization'),
  ('13013013-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000130a03', 'Other Org', 'organization');
INSERT INTO public.company_members (company_id, user_id, role) VALUES
  ('13013013-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000130a02', 'viewer');

-- Word counting.
SELECT tests.assert(app_private.answer_length('  one two  three ', 'words') = 3, 'three words');
SELECT tests.assert(app_private.answer_length('', 'words') = 0 AND app_private.answer_length(NULL, 'words') = 0, 'empty is zero words');
SELECT tests.assert(app_private.answer_length('abc de', 'characters') = 6, 'characters include spaces');

SELECT tests.login('00000000-0000-0000-0000-000000130a01');
INSERT INTO public.grants (id, company_id, created_by, name, questions)
VALUES ('13013013-6000-0000-0000-000000000001', '13013013-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000130a01', 'Q grant',
  '[{"id":"q:1","question":"Describe the need (100 words maximum).","limit":{"type":"words","value":5},"status":"unanswered","origin":"solicitation"},
    {"id":"q:2","question":"Who will lead the project?","status":"unanswered","origin":"user"}]');

DO $$ BEGIN
  BEGIN
    UPDATE public.grants SET questions = jsonb_set(questions, '{0}', questions -> 0 || '{"answer":"one two three four five six","status":"final"}')
     WHERE id = '13013013-6000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: over-limit answer marked final';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM NOT LIKE '%over its words limit%' THEN RAISE EXCEPTION 'ASSERTION FAILED: wrong message: %', SQLERRM; END IF;
  END;
  BEGIN
    UPDATE public.grants SET questions = jsonb_set(questions, '{1}', questions -> 1 || '{"status":"final"}')
     WHERE id = '13013013-6000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: empty answer marked final';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    UPDATE public.grants SET questions = '[{"id":"q:1","question":"x","status":"draft","origin":"user"}]'
     WHERE id = '13013013-6000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: too-short question accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    UPDATE public.grants SET questions = '[{"id":"q:1","question":"Question one","status":"draft","origin":"user"},{"id":"q:1","question":"Question two","status":"draft","origin":"user"}]'
     WHERE id = '13013013-6000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: duplicate id accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    UPDATE public.grants SET questions = '[{"id":"q:1","question":"Question one","status":"draft","origin":"user","sources":[{"document_id":"../etc"}]}]'
     WHERE id = '13013013-6000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: bad source accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    UPDATE public.grants SET questions = '[{"id":"q:1","question":"Question one","status":"draft","origin":"user","limit":{"type":"pages","value":2}}]'
     WHERE id = '13013013-6000-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: bad limit type accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;

-- Within the limit it can be final.
UPDATE public.grants SET questions = jsonb_set(questions, '{0}', questions -> 0 || '{"answer":"Families need home care.","status":"final"}'),
       prepared_at = now()
 WHERE id = '13013013-6000-0000-0000-000000000001';
SELECT tests.assert((SELECT questions -> 0 ->> 'status' FROM public.grants WHERE id = '13013013-6000-0000-0000-000000000001') = 'final',
  'answer within its limit is final');

-- Approval: q:2 has no final answer and must be acknowledged.
DO $$ BEGIN
  BEGIN
    PERFORM public.approve_application('13013013-6000-0000-0000-000000000001', '{}');
    RAISE EXCEPTION 'ASSERTION FAILED: approved with an unanswered question';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%q:2%' OR SQLERRM LIKE '%q:1%' THEN RAISE EXCEPTION 'ASSERTION FAILED: wrong items named: %', SQLERRM; END IF;
  END;
END $$;
SELECT public.approve_application('13013013-6000-0000-0000-000000000001', ARRAY['q:2']);
SELECT tests.assert((SELECT approved_at IS NOT NULL FROM public.grants WHERE id = '13013013-6000-0000-0000-000000000001'), 'approved after acknowledgement');

-- Editing an answer withdraws the approval.
UPDATE public.grants SET questions = jsonb_set(questions, '{1}', questions -> 1 || '{"answer":"[name of project lead]","status":"draft"}')
 WHERE id = '13013013-6000-0000-0000-000000000001';
SELECT tests.assert((SELECT approved_at IS NULL FROM public.grants WHERE id = '13013013-6000-0000-0000-000000000001'), 'answer edit withdraws approval');
SELECT tests.logout();

-- Viewer can read but not change answers; outsiders see nothing.
SELECT tests.login('00000000-0000-0000-0000-000000130a02');
SELECT tests.assert((SELECT jsonb_array_length(questions) FROM public.grants WHERE id = '13013013-6000-0000-0000-000000000001') = 2, 'viewer reads');
UPDATE public.grants SET questions = '[]' WHERE id = '13013013-6000-0000-0000-000000000001';
SELECT tests.logout();
SELECT tests.assert((SELECT jsonb_array_length(questions) FROM public.grants WHERE id = '13013013-6000-0000-0000-000000000001') = 2, 'viewer could not edit');
SELECT tests.login('00000000-0000-0000-0000-000000130a03');
SELECT tests.assert(NOT EXISTS (SELECT 1 FROM public.grants WHERE id = '13013013-6000-0000-0000-000000000001'), 'outsider sees nothing');
SELECT tests.logout();
