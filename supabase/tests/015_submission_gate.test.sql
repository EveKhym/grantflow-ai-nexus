-- Hotfix: the Submitted step works for a Grant Manager+ from Ready for Review, and is refused otherwise.
BEGIN;
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-00000000f001', 'owner-sg@example.invalid'),
  ('00000000-0000-0000-0000-00000000f002', 'viewer-sg@example.invalid') ON CONFLICT DO NOTHING;
INSERT INTO public.companies (id, owner_id, name) VALUES ('f0f0f0f0-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000f001', 'Gate Co');
INSERT INTO public.company_members (company_id, user_id, role) VALUES
  ('f0f0f0f0-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000f002', 'viewer') ON CONFLICT DO NOTHING;
INSERT INTO public.grants (id, company_id, created_by, name, stage) VALUES
  ('f0f0f0f0-0000-0000-0000-0000000000a1', 'f0f0f0f0-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000f001', 'G1', 'ready_for_review'),
  ('f0f0f0f0-0000-0000-0000-0000000000a2', 'f0f0f0f0-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000f001', 'G2', 'drafting_application');
DO $$
DECLARE ok boolean;
BEGIN
  -- viewer refused
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000f002","role":"authenticated"}', true);
  BEGIN
    UPDATE public.grants SET stage = 'submitted' WHERE id = 'f0f0f0f0-0000-0000-0000-0000000000a1';
    RAISE EXCEPTION 'FAIL: viewer could submit';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FAIL%' OR SQLERRM LIKE '%does not exist%' THEN RAISE; END IF;
  END;
  -- owner: skipping Ready for Review refused
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000f001","role":"authenticated"}', true);
  BEGIN
    UPDATE public.grants SET stage = 'submitted' WHERE id = 'f0f0f0f0-0000-0000-0000-0000000000a2';
    RAISE EXCEPTION 'FAIL: skipped Ready for Review';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%Ready for Review%' THEN RAISE; END IF;
  END;
  -- owner from Ready for Review: accepted, stamped
  UPDATE public.grants SET stage = 'submitted' WHERE id = 'f0f0f0f0-0000-0000-0000-0000000000a1';
  SELECT submitted_by = '00000000-0000-0000-0000-00000000f001' AND submitted_at IS NOT NULL INTO ok
    FROM public.grants WHERE id = 'f0f0f0f0-0000-0000-0000-0000000000a1';
  IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAIL: submission not stamped'; END IF;
END $$;
ROLLBACK;
