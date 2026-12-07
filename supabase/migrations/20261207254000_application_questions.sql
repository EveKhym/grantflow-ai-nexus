-- Application question-and-answer workflow (grant applications and contract proposals).
-- Each application gets a list of questions from the solicitation (or entered by the team), each with an optional word or
-- character limit, an answer, and the documents the answer drew on. The database validates the shape and refuses to mark
-- an answer final while it is over its limit. Answers are part of the approved content: editing one after approval
-- withdraws the approval, as for drafts, requirements and budget.
--   question item: { id, question, guidance?, limit?: {type: 'words'|'characters', value}, answer?, status: unanswered|draft|final,
--                    origin: solicitation|listing|user|template, quote?, missing?: text[], sources?: [{document_id, file_name}],
--                    ai?: boolean, updated_at? }
-- Existing approvals stay valid: the content hash only includes questions when there are any.
-- ROLLBACK:
--   DROP TRIGGER IF EXISTS trg_grants_questions_validate ON public.grants; DROP FUNCTION IF EXISTS app_private.validate_questions();
--   DROP FUNCTION IF EXISTS app_private.answer_length(text, text);
--   restore public.approve_application from 20261207241000 (drops the question acknowledgement);
--   restore app_private.application_content_hash from 20261207241000; ALTER TABLE public.grants DROP COLUMN IF EXISTS questions;

ALTER TABLE public.grants ADD COLUMN IF NOT EXISTS questions jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Words are whitespace-separated runs; characters include spaces (the usual funder convention).
CREATE OR REPLACE FUNCTION app_private.answer_length(_answer text, _type text)
RETURNS int LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN _type = 'words'
    THEN coalesce(array_length(regexp_split_to_array(btrim(coalesce(_answer, ''), E' \t\r\n'), E'\\s+'), 1), 0)
         - CASE WHEN btrim(coalesce(_answer, ''), E' \t\r\n') = '' THEN 1 ELSE 0 END
    ELSE char_length(coalesce(_answer, '')) END;
$$;

CREATE OR REPLACE FUNCTION app_private.validate_questions()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  q jsonb;
  ids text[] := '{}';
  lim jsonb;
BEGIN
  IF jsonb_typeof(NEW.questions) <> 'array' OR jsonb_array_length(NEW.questions) > 100 THEN
    RAISE EXCEPTION 'questions must be a list of at most 100 items' USING ERRCODE = '22023';
  END IF;
  FOR q IN SELECT * FROM jsonb_array_elements(NEW.questions) LOOP
    lim := q -> 'limit';
    IF jsonb_typeof(q) <> 'object'
       OR coalesce(q ->> 'id', '') !~ '^q:[A-Za-z0-9_.-]{1,60}$'
       OR char_length(coalesce(q ->> 'question', '')) NOT BETWEEN 3 AND 2000
       OR char_length(coalesce(q ->> 'guidance', '')) > 2000
       OR char_length(coalesce(q ->> 'answer', '')) > 20000
       OR char_length(coalesce(q ->> 'quote', '')) > 1200
       OR coalesce(q ->> 'status', '') NOT IN ('unanswered', 'draft', 'final')
       OR coalesce(q ->> 'origin', '') NOT IN ('solicitation', 'listing', 'user', 'template')
       OR (q ? 'ai' AND jsonb_typeof(q -> 'ai') <> 'boolean')
       OR (q ? 'missing' AND (jsonb_typeof(q -> 'missing') <> 'array' OR jsonb_array_length(q -> 'missing') > 30))
       OR (q ? 'sources' AND (jsonb_typeof(q -> 'sources') <> 'array' OR jsonb_array_length(q -> 'sources') > 20
           OR EXISTS (SELECT 1 FROM jsonb_array_elements(q -> 'sources') s
                       WHERE coalesce(s ->> 'document_id', '') !~* '^[0-9a-f-]{36}$')))
       OR (lim IS NOT NULL AND jsonb_typeof(lim) <> 'null' AND (
             jsonb_typeof(lim) <> 'object' OR coalesce(lim ->> 'type', '') NOT IN ('words', 'characters')
             OR jsonb_typeof(lim -> 'value') IS DISTINCT FROM 'number' OR (lim ->> 'value')::numeric NOT BETWEEN 1 AND 100000)) THEN
      RAISE EXCEPTION 'invalid question: %', left(q::text, 200) USING ERRCODE = '22023';
    END IF;
    IF (q ->> 'id') = ANY (ids) THEN RAISE EXCEPTION 'duplicate question id %', q ->> 'id' USING ERRCODE = '22023'; END IF;
    ids := ids || (q ->> 'id');
    IF q ->> 'status' = 'final' AND btrim(coalesce(q ->> 'answer', '')) = '' THEN
      RAISE EXCEPTION 'An empty answer can''t be marked final' USING ERRCODE = '22023';
    END IF;
    IF q ->> 'status' = 'final' AND lim IS NOT NULL AND jsonb_typeof(lim) = 'object'
       AND app_private.answer_length(q ->> 'answer', lim ->> 'type') > (lim ->> 'value')::numeric THEN
      RAISE EXCEPTION 'The answer to "%" is over its % limit (%), so it can''t be marked final', left(q ->> 'question', 80),
        lim ->> 'type', lim ->> 'value' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_grants_questions_validate ON public.grants;
CREATE TRIGGER trg_grants_questions_validate BEFORE INSERT OR UPDATE OF questions ON public.grants
  FOR EACH ROW EXECUTE FUNCTION app_private.validate_questions();

-- Questions join the approved content. Unchanged hash for applications without questions, so current approvals hold.
CREATE OR REPLACE FUNCTION app_private.application_content_hash(g public.grants)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT md5(coalesce(g.draft_content, '{}'::jsonb)::text || '|' || g.requirements::text || '|' || g.budget::text || '|' || g.submission_plan::text
    || CASE WHEN coalesce(g.questions, '[]'::jsonb) = '[]'::jsonb THEN '' ELSE '|' || g.questions::text END);
$$;

-- Approval also needs every question answered and marked final, or acknowledged one by one (ids q:…), like open
-- mandatory requirements. Otherwise identical to 20261207241000.
CREATE OR REPLACE FUNCTION public.approve_application(_grant_id uuid, _acknowledged text[] DEFAULT '{}')
RETURNS public.grants
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  g public.grants;
  o public.funding_opportunities;
  e jsonb;
  open_items text[];
  failed text;
BEGIN
  SELECT * INTO g FROM public.grants WHERE id = _grant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
  IF auth.uid() IS NULL OR coalesce(app_private.company_role(g.company_id, auth.uid())::text, '') NOT IN ('owner','admin','grant_manager') THEN
    RAISE EXCEPTION 'Only an Owner, Admin or Grant Manager can approve an application' USING ERRCODE = '42501';
  END IF;
  IF g.prepared_at IS NULL THEN RAISE EXCEPTION 'Prepare the application first' USING ERRCODE = '22023'; END IF;
  o := app_private.application_listing(g);
  IF o.id IS NOT NULL THEN
    e := app_private.assess_eligibility_for(g.company_id, o);
    IF e ->> 'overall' = 'not_eligible' THEN
      SELECT string_agg(c ->> 'label', '; ') INTO failed FROM jsonb_array_elements(e -> 'checks') c WHERE c ->> 'status' = 'fail';
      RAISE EXCEPTION 'A mandatory requirement is not met: %', failed USING ERRCODE = '22023';
    END IF;
    IF o.close_date < current_date THEN RAISE EXCEPTION 'The deadline has passed' USING ERRCODE = '22023'; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(g.requirements) x WHERE x ->> 'status' = 'blocked') THEN
    RAISE EXCEPTION 'Blocked requirements: %', (SELECT string_agg(x ->> 'text', '; ') FROM jsonb_array_elements(g.requirements) x WHERE x ->> 'status' = 'blocked')
      USING ERRCODE = '22023';
  END IF;
  SELECT array_agg(x ->> 'id') INTO open_items FROM jsonb_array_elements(g.requirements) x
   WHERE (x ->> 'mandatory')::boolean AND x ->> 'status' = 'open' AND NOT (x ->> 'id') = ANY (coalesce(_acknowledged, '{}'));
  IF open_items IS NOT NULL THEN
    RAISE EXCEPTION 'Open mandatory requirements need your acknowledgement: %', array_to_string(open_items, ', ') USING ERRCODE = 'P0001',
      DETAIL = array_to_string(open_items, ',');
  END IF;
  SELECT array_agg(x ->> 'id') INTO open_items FROM jsonb_array_elements(coalesce(g.questions, '[]'::jsonb)) x
   WHERE x ->> 'status' IS DISTINCT FROM 'final' AND NOT (x ->> 'id') = ANY (coalesce(_acknowledged, '{}'));
  IF open_items IS NOT NULL THEN
    RAISE EXCEPTION 'Questions without a final answer need your acknowledgement: %', array_to_string(open_items, ', ') USING ERRCODE = 'P0001',
      DETAIL = array_to_string(open_items, ',');
  END IF;
  PERFORM set_config('synara.approving', 'on', true);
  UPDATE public.grants SET approved_by = auth.uid(), approved_at = now(),
         approval = jsonb_build_object('content_hash', app_private.application_content_hash(g), 'acknowledged_open', coalesce(_acknowledged, '{}'),
                                       'eligibility_overall', e ->> 'overall', 'approved_at', now())
   WHERE id = _grant_id RETURNING * INTO g;
  PERFORM set_config('synara.approving', 'off', true);
  RETURN g;
END $$;
REVOKE ALL ON FUNCTION public.approve_application(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_application(uuid, text[]) TO authenticated;
