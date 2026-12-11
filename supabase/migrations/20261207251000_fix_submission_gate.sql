-- Fix the "Submitted" step. public.enforce_submission_gate() (20260821192845) still called public.company_role, which
-- 20260821205504 dropped, so moving any grant to Submitted failed with "function does not exist". This redefines it with
-- app_private.company_role; the rules are unchanged (signed-in Owner/Admin/Grant Manager, from Ready for Review).
-- The same body is also defined in 20261207241000; this file exists so the security hotfix can ship it on its own,
-- and it is a harmless repeat on the full branch.
-- ROLLBACK: none needed (restoring the old body would break Submitted again).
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
