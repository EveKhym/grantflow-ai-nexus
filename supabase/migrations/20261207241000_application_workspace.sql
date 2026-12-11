-- Phase 8b: application preparation on the existing pipeline (PROJECT_REQUIREMENTS §9.4, §8.11).
-- The pipeline row (public.grants) becomes the application workspace for grants and contracts alike:
--   * opportunity_id / private_opportunity_id link it to the catalog listing or to the organization's private import;
--   * requirements is the compliance matrix: every requirement with where it came from (eligibility rules, the listing,
--     the solicitation text with a verbatim quote, AI extraction with a quote, or the user), whether it is mandatory, and
--     its status (open / met / not_applicable / blocked) and the vault document that satisfies it;
--   * budget holds user-entered budget lines (Synara never invents amounts); submission_plan holds the official way to
--     apply (portal link or an email address that appears in the official source) and the deadline.
-- Human approval (founder rule: "require final user approval before external submission"):
--   * approve_application() is the only way to record approval. It re-runs the deterministic eligibility rules and refuses
--     when a mandatory requirement fails or the deadline has passed; open mandatory items must be acknowledged one by one.
--   * any later change to drafts, requirements, budget or submission plan withdraws the approval automatically;
--   * a prepared application cannot be marked Submitted without a current approval (in addition to the existing role and
--     Ready-for-Review gate). Synara never submits anything itself.
-- Fix: the original submission gate (enforce_submission_gate, 20260821192845) still called public.company_role, which
-- 20260821205504 dropped, so moving any grant to Submitted raised "function does not exist". It is redefined below with
-- app_private.company_role and otherwise unchanged (covered by supabase/tests/080).
--
-- ROLLBACK:
--   DROP TRIGGER IF EXISTS trg_grants_application_gate ON public.grants; DROP TRIGGER IF EXISTS trg_grants_application_validate ON public.grants;
--   DROP FUNCTION IF EXISTS public.prepare_application(uuid), public.approve_application(uuid, text[]), public.revoke_application_approval(uuid),
--     app_private.application_gate(), app_private.validate_application(), app_private.doc_category_for(text),
--     app_private.application_listing(public.grants), app_private.application_content_hash(public.grants);
--   ALTER TABLE public.grants DROP COLUMN IF EXISTS opportunity_id, DROP COLUMN IF EXISTS private_opportunity_id,
--     DROP COLUMN IF EXISTS application_kind, DROP COLUMN IF EXISTS requirements, DROP COLUMN IF EXISTS budget,
--     DROP COLUMN IF EXISTS submission_plan, DROP COLUMN IF EXISTS prepared_at, DROP COLUMN IF EXISTS approved_by,
--     DROP COLUMN IF EXISTS approved_at, DROP COLUMN IF EXISTS approval;

ALTER TABLE public.grants
  ADD COLUMN IF NOT EXISTS opportunity_id uuid REFERENCES public.funding_opportunities(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS private_opportunity_id uuid REFERENCES public.private_opportunities(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS application_kind text NOT NULL DEFAULT 'grant' CHECK (application_kind IN ('grant', 'contract')),
  ADD COLUMN IF NOT EXISTS requirements jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS budget jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS submission_plan jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS prepared_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approval jsonb;

-- Existing pipeline rows saved from the catalog (source = synara_catalog) get their link.
UPDATE public.grants g SET opportunity_id = o.id, application_kind = o.opportunity_kind
  FROM public.funding_opportunities o
 WHERE g.opportunity_id IS NULL AND g.source = 'synara_catalog'
   AND g.source_opportunity_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   AND o.id = g.source_opportunity_id::uuid;
CREATE UNIQUE INDEX IF NOT EXISTS grants_company_private_opp_uidx ON public.grants (company_id, private_opportunity_id)
  WHERE private_opportunity_id IS NOT NULL;

-- Shape checks for the workspace columns (anything the browser writes is validated here).
CREATE OR REPLACE FUNCTION app_private.validate_application()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  it jsonb;
  ids text[] := '{}';
BEGIN
  IF jsonb_typeof(NEW.requirements) <> 'array' OR jsonb_array_length(NEW.requirements) > 200 THEN
    RAISE EXCEPTION 'requirements must be a list of at most 200 items' USING ERRCODE = '22023';
  END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(NEW.requirements) LOOP
    IF jsonb_typeof(it) <> 'object'
       OR coalesce(it ->> 'id', '') !~ '^[a-z]+:[A-Za-z0-9_:.-]{1,80}$'
       OR length(coalesce(it ->> 'text', '')) NOT BETWEEN 3 AND 1000
       OR coalesce(it ->> 'category', '') NOT IN ('eligibility','registration','document','narrative','form','budget','format','submission','certification','other')
       OR coalesce(it ->> 'status', '') NOT IN ('open','met','not_applicable','blocked')
       OR coalesce(it ->> 'origin', '') NOT IN ('eligibility','listing','document_text','ai','standard','user')
       OR jsonb_typeof(it -> 'mandatory') IS DISTINCT FROM 'boolean'
       OR length(coalesce(it ->> 'quote', '')) > 1200 OR length(coalesce(it ->> 'note', '')) > 1000
       OR (it ? 'document_id' AND it ->> 'document_id' IS NOT NULL AND it ->> 'document_id' !~* '^[0-9a-f-]{36}$') THEN
      RAISE EXCEPTION 'invalid requirement: %', left(it::text, 200) USING ERRCODE = '22023';
    END IF;
    IF (it ->> 'id') = ANY (ids) THEN RAISE EXCEPTION 'duplicate requirement id %', it ->> 'id' USING ERRCODE = '22023'; END IF;
    ids := ids || (it ->> 'id');
  END LOOP;
  IF jsonb_typeof(NEW.budget) <> 'object' OR (NEW.budget ? 'lines' AND (jsonb_typeof(NEW.budget -> 'lines') <> 'array' OR jsonb_array_length(NEW.budget -> 'lines') > 100)) THEN
    RAISE EXCEPTION 'budget lines must be a list of at most 100 items' USING ERRCODE = '22023';
  END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(coalesce(NEW.budget -> 'lines', '[]')) LOOP
    IF jsonb_typeof(it) <> 'object' OR jsonb_typeof(it -> 'amount') IS DISTINCT FROM 'number'
       OR (it ->> 'amount')::numeric NOT BETWEEN 0 AND 1000000000
       OR coalesce(it ->> 'category', '') NOT IN ('personnel','fringe','travel','equipment','supplies','contractual','construction','other','indirect','price')
       OR length(coalesce(it ->> 'description', '')) > 500 OR length(coalesce(it ->> 'basis', '')) > 1000 THEN
      RAISE EXCEPTION 'invalid budget line: %', left(it::text, 200) USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF jsonb_typeof(NEW.submission_plan) <> 'object'
     OR coalesce(NEW.submission_plan ->> 'method', 'unknown') NOT IN ('portal','email','mail','in_person','unknown')
     OR (NEW.submission_plan ->> 'url' IS NOT NULL AND NEW.submission_plan ->> 'url' !~* '^https?://') THEN
    RAISE EXCEPTION 'invalid submission plan' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_grants_application_validate ON public.grants;
CREATE TRIGGER trg_grants_application_validate BEFORE INSERT OR UPDATE OF requirements, budget, submission_plan ON public.grants
  FOR EACH ROW EXECUTE FUNCTION app_private.validate_application();

CREATE OR REPLACE FUNCTION app_private.application_content_hash(g public.grants)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT md5(coalesce(g.draft_content, '{}'::jsonb)::text || '|' || g.requirements::text || '|' || g.budget::text || '|' || g.submission_plan::text);
$$;

-- Approval is server-owned: set only by approve_application, withdrawn by any content change, required for submission.
CREATE OR REPLACE FUNCTION app_private.application_gate()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  approving boolean := coalesce(current_setting('synara.approving', true), '') = 'on';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT approving THEN NEW.approved_by := NULL; NEW.approved_at := NULL; NEW.approval := NULL; END IF;
    RETURN NEW;
  END IF;
  IF NOT approving AND (NEW.approved_by IS DISTINCT FROM OLD.approved_by OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
                        OR NEW.approval IS DISTINCT FROM OLD.approval) THEN
    RAISE EXCEPTION 'Approval is recorded only through approve_application' USING ERRCODE = '42501';
  END IF;
  IF NEW.approved_at IS NOT NULL AND NOT approving
     AND app_private.application_content_hash(NEW) IS DISTINCT FROM app_private.application_content_hash(OLD) THEN
    NEW.approved_by := NULL; NEW.approved_at := NULL; NEW.approval := NULL;   -- edited after approval: approve again
  END IF;
  IF NEW.stage = 'submitted' AND OLD.stage IS DISTINCT FROM 'submitted' AND NEW.prepared_at IS NOT NULL THEN
    IF NEW.approved_at IS NULL OR NEW.approval ->> 'content_hash' IS DISTINCT FROM app_private.application_content_hash(NEW) THEN
      RAISE EXCEPTION 'Approve the final application package before marking it submitted' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_grants_application_gate ON public.grants;
CREATE TRIGGER trg_grants_application_gate BEFORE INSERT OR UPDATE ON public.grants
  FOR EACH ROW EXECUTE FUNCTION app_private.application_gate();

CREATE OR REPLACE FUNCTION public.enforce_submission_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.app_role;
BEGIN
  IF NEW.stage = 'submitted' AND OLD.stage IS DISTINCT FROM 'submitted' THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'Only a signed-in Owner, Admin or Grant Manager can submit a grant';
    END IF;
    r := app_private.company_role(NEW.company_id, auth.uid());
    IF r IS NULL OR r NOT IN ('owner','admin','grant_manager') THEN
      RAISE EXCEPTION 'Your role cannot move a grant to Submitted. Ask an Owner, Admin or Grant Manager.';
    END IF;
    IF OLD.stage <> 'ready_for_review' THEN
      RAISE EXCEPTION 'A grant must pass through Ready for Review before it can be Submitted';
    END IF;
    NEW.submitted_by := auth.uid();
    NEW.submitted_at := now();
    IF NEW.submission_date IS NULL THEN
      NEW.submission_date := current_date;
    END IF;
  END IF;
  RETURN NEW;
END; $$;
REVOKE EXECUTE ON FUNCTION public.enforce_submission_gate() FROM PUBLIC, anon, authenticated;

-- Which vault category is likely to satisfy a required document (a suggestion the user confirms; never a fabrication).
CREATE OR REPLACE FUNCTION app_private.doc_category_for(_text text)
RETURNS public.doc_category LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN _text ~* '501\s*\(?c\)?\s*\(?3\)?|determination letter|tax[- ]exempt' THEN '501c3'
    WHEN _text ~* '\mW-?9\M|\mEIN\M|employer identification' THEN 'ein'
    WHEN _text ~* 'business licen[cs]e|\mUBI\M|state licen[cs]e|licen[cs]e to do business' THEN 'business_license'
    WHEN _text ~* 'audit|financial statement|balance sheet|990|profit and loss' THEN 'financial_statement'
    WHEN _text ~* 'insurance|certificate of liability|\mCOI\M' THEN 'insurance'
    WHEN _text ~* 'budget' THEN 'budget'
    WHEN _text ~* 'resume|r[ée]sum[ée]|\mCV\M|biograph|key personnel' THEN 'founder_bio'
    WHEN _text ~* 'certif' THEN 'certification'
    WHEN _text ~* 'annual report|impact report|outcomes report' THEN 'impact_report'
    ELSE NULL END::public.doc_category;
$$;

-- The listing behind an application, in the catalog's shape (catalog row, or the private import seen as one).
CREATE OR REPLACE FUNCTION app_private.application_listing(g public.grants)
RETURNS public.funding_opportunities LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce(
    (SELECT o FROM public.funding_opportunities o WHERE o.id = g.opportunity_id),
    (SELECT app_private.private_as_catalog_row(p) FROM public.private_opportunities p WHERE p.id = g.private_opportunity_id AND p.company_id = g.company_id));
$$;

-- Build or refresh the deterministic part of the compliance matrix and the submission plan.
-- Eligibility items are always recomputed; listing and document items keep the user's status and document; AI and
-- user items are kept as they are.
CREATE OR REPLACE FUNCTION public.prepare_application(_grant_id uuid)
RETURNS public.grants
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  g public.grants;
  o public.funding_opportunities;
  p public.private_opportunities;
  e jsonb;
  ck jsonb;
  d text;
  q jsonb;
  items jsonb := '[]'::jsonb;
  prev jsonb;
  doc uuid;
  cat public.doc_category;
  kind text;
  email text;
  email_quote text;
  plan jsonb;
  it jsonb;
BEGIN
  SELECT * INTO g FROM public.grants WHERE id = _grant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
  IF auth.uid() IS NULL OR coalesce(app_private.company_role(g.company_id, auth.uid())::text, '') NOT IN ('owner','admin','grant_manager','grant_writer') THEN
    RAISE EXCEPTION 'Your role cannot prepare applications for this organization' USING ERRCODE = '42501';
  END IF;
  o := app_private.application_listing(g);
  SELECT * INTO p FROM public.private_opportunities WHERE id = g.private_opportunity_id AND company_id = g.company_id;
  kind := coalesce(o.opportunity_kind, g.application_kind);
  prev := coalesce((SELECT jsonb_object_agg(x ->> 'id', x) FROM jsonb_array_elements(g.requirements) x), '{}'::jsonb);

  -- 1. Eligibility and registrations (deterministic; a failed mandatory check blocks approval).
  IF o.id IS NOT NULL THEN
    e := app_private.assess_eligibility_for(g.company_id, o);
    FOR ck IN SELECT * FROM jsonb_array_elements(coalesce(e -> 'checks', '[]')) LOOP
      items := items || jsonb_build_object(
        'id', 'elig:' || regexp_replace(ck ->> 'key', '[^A-Za-z0-9_:.-]', '_', 'g'),
        'text', (ck ->> 'label') || coalesce(': ' || (ck ->> 'detail'), ''),
        'category', CASE WHEN ck ->> 'key' LIKE 'registration:%' THEN 'registration' WHEN ck ->> 'key' LIKE 'set_aside:%' THEN 'certification' ELSE 'eligibility' END,
        'mandatory', (ck ->> 'status') IN ('fail','action_needed','needs_confirmation','pass') AND (ck ->> 'key') NOT IN ('naics','fee'),
        'status', CASE ck ->> 'status' WHEN 'pass' THEN 'met' WHEN 'fail' THEN 'blocked' WHEN 'not_applicable' THEN 'not_applicable'
                                       WHEN 'info' THEN 'not_applicable' ELSE 'open' END,
        'origin', 'eligibility', 'action_url', ck ->> 'action_url');
    END LOOP;
  END IF;

  -- 2. Documents the listing names.
  FOREACH d IN ARRAY coalesce(o.required_documents, '{}') LOOP
    cat := app_private.doc_category_for(d);
    doc := NULL;
    IF cat IS NOT NULL THEN
      SELECT id INTO doc FROM public.documents WHERE company_id = g.company_id AND category = cat ORDER BY created_at DESC LIMIT 1;
    END IF;
    it := jsonb_build_object('id', 'doc:' || left(md5(lower(d)), 12), 'text', left(d, 1000), 'category', 'document', 'mandatory', true,
      'status', CASE WHEN doc IS NOT NULL THEN 'met' ELSE 'open' END, 'origin', 'listing', 'document_id', doc,
      'note', CASE WHEN doc IS NOT NULL THEN 'A vault document of this type is on file; confirm it is current.' END);
    IF prev ? (it ->> 'id') THEN
      it := it || jsonb_strip_nulls(jsonb_build_object('status', prev #>> ARRAY[it ->> 'id', 'status'], 'document_id', prev #>> ARRAY[it ->> 'id', 'document_id'],
                                                       'note', prev #>> ARRAY[it ->> 'id', 'note']));
    END IF;
    items := items || it;
  END LOOP;

  -- 3. Requirements found in a private import's solicitation text (each with its verbatim quote).
  IF p.id IS NOT NULL THEN
    FOR q IN SELECT * FROM jsonb_array_elements(p.requirements) LOOP
      it := jsonb_build_object('id', 'src:' || left(md5(lower(q ->> 'text')), 12), 'text', left(q ->> 'text', 1000),
        'category', CASE WHEN q ->> 'category' IN ('eligibility','registration','document','narrative','form','budget','format','submission','certification') THEN q ->> 'category' ELSE 'other' END,
        'mandatory', coalesce((q ->> 'mandatory')::boolean, true), 'status', 'open', 'origin', 'document_text', 'quote', left(q ->> 'quote', 1200));
      IF prev ? (it ->> 'id') THEN
        it := it || jsonb_strip_nulls(jsonb_build_object('status', prev #>> ARRAY[it ->> 'id', 'status'], 'document_id', prev #>> ARRAY[it ->> 'id', 'document_id'],
                                                         'note', prev #>> ARRAY[it ->> 'id', 'note']));
      END IF;
      IF NOT items @> jsonb_build_array(jsonb_build_object('id', it ->> 'id')) THEN items := items || it; END IF;
    END LOOP;
  END IF;

  -- 4. Deadline.
  IF o.close_date IS NOT NULL THEN
    items := items || jsonb_build_object('id', 'sub:deadline', 'category', 'submission', 'mandatory', true, 'origin', 'listing',
      'text', 'Submit by ' || to_char(o.close_date, 'FMMonth FMDD, YYYY') || coalesce(' at ' || to_char(o.close_time, 'FMHH12:MI AM'), '')
              || coalesce(' (' || o.close_timezone || ')', '') || ' through the official channel.',
      'status', CASE WHEN o.close_date < current_date THEN 'blocked' WHEN prev #>> '{sub:deadline,status}' = 'met' THEN 'met' ELSE 'open' END);
  END IF;

  -- 5. Standard package items, clearly marked as typical (not stated by the funder) and not mandatory.
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(items) x WHERE x ->> 'origin' IN ('listing','document_text') AND x ->> 'category' = 'document') THEN
    FOR d IN SELECT unnest(CASE WHEN kind = 'contract'
               THEN ARRAY['Completed and signed bid or proposal forms included in the solicitation',
                          'Pricing in the format the solicitation requires',
                          'Proof of insurance, if the solicitation requires it']
               ELSE ARRAY['Project narrative following the funder''s instructions',
                          'Project budget and budget justification',
                          'Organization documents the funder asks for (for example a determination letter or financial statements)'] END) LOOP
      it := jsonb_build_object('id', 'std:' || left(md5(d), 10), 'text', d, 'category', 'document', 'mandatory', false, 'origin', 'standard',
        'status', coalesce(prev #>> ARRAY['std:' || left(md5(d), 10), 'status'], 'open'),
        'note', 'Typical for this kind of application; confirm in the official instructions.');
      items := items || it;
    END LOOP;
  END IF;

  -- 6. Keep AI-extracted and user-added items.
  items := items || coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(g.requirements) x
                               WHERE x ->> 'origin' IN ('ai','user')
                                 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(items) y WHERE y ->> 'id' = x ->> 'id')), '[]'::jsonb);

  -- Submission plan: the official link, and an email address only when the official source states it.
  email := coalesce(p.submission_email, substring(coalesce(o.submission_method, '') || ' ' || coalesce(o.application_instructions, '') FROM '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}'));
  email_quote := CASE WHEN p.id IS NOT NULL THEN p.evidence ->> 'submission_email'
                      WHEN email IS NOT NULL THEN left(coalesce(o.submission_method, '') || ' ' || coalesce(o.application_instructions, ''), 600) END;
  plan := jsonb_strip_nulls(jsonb_build_object(
    'method', CASE WHEN p.submission_method IS NOT NULL THEN p.submission_method
                   WHEN email IS NOT NULL AND coalesce(o.submission_method, '') ~* 'e-?mail' THEN 'email'
                   WHEN o.application_url IS NOT NULL THEN 'portal' ELSE 'unknown' END,
    'url', coalesce(o.application_url, o.official_source_url),
    'official_source_url', o.official_source_url,
    'email', CASE WHEN email_quote IS NOT NULL AND position(lower(email) IN lower(email_quote)) > 0 THEN lower(email) END,
    'email_source_quote', CASE WHEN email_quote IS NOT NULL AND position(lower(email) IN lower(email_quote)) > 0 THEN email_quote END,
    'instructions', left(o.application_instructions, 2000),
    'deadline', o.close_date, 'deadline_time', o.close_time, 'deadline_timezone', o.close_timezone,
    'link_checked', CASE WHEN p.id IS NOT NULL THEN p.link_status = 'ok' ELSE o.link_ok END,
    'listing_status', CASE WHEN p.id IS NOT NULL THEN 'imported_by_you' ELSE o.verification_status END));

  UPDATE public.grants SET requirements = items, submission_plan = plan, prepared_at = now(), application_kind = kind,
         application_url = coalesce(application_url, plan ->> 'url'), deadline = coalesce(deadline, o.close_date)
   WHERE id = _grant_id RETURNING * INTO g;
  RETURN g;
END $$;
REVOKE ALL ON FUNCTION public.prepare_application(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prepare_application(uuid) TO authenticated;

-- Record a human approval of the final package. Owner, Admin or Grant Manager only.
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

CREATE OR REPLACE FUNCTION public.revoke_application_approval(_grant_id uuid)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE cid uuid;
BEGIN
  SELECT company_id INTO cid FROM public.grants WHERE id = _grant_id;
  IF cid IS NULL OR auth.uid() IS NULL OR coalesce(app_private.company_role(cid, auth.uid())::text, '') NOT IN ('owner','admin','grant_manager') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('synara.approving', 'on', true);
  UPDATE public.grants SET approved_by = NULL, approved_at = NULL, approval = NULL WHERE id = _grant_id;
  PERFORM set_config('synara.approving', 'off', true);
END $$;
REVOKE ALL ON FUNCTION public.revoke_application_approval(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_application_approval(uuid) TO authenticated;
