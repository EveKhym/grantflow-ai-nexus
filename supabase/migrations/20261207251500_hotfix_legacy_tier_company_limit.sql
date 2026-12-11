-- Hotfix: subscribers whose plan_tier predates the individual/team/agency names
-- (for example 'pro' from the earlier billing provider) and whose subscription is
-- still active were given an organization limit of 0 by enforce_company_limit, so
-- they could not add a company profile. Treat an unrecognised tier on an active,
-- trialing or past_due subscription as 'individual' (1 profile), matching how the
-- full release's effective_plan treats legacy tiers. No data is changed.
--
-- ROLLBACK: re-run the enforce_company_limit definition from
-- 20261207120000_phase0_security_hardening.sql.
CREATE OR REPLACE FUNCTION app_private.enforce_company_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _tier text;
  _status text;
  _limit int;
  _count int;
BEGIN
  IF coalesce(auth.role(), '') NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;
  IF app_private.is_platform_admin(NEW.owner_id) THEN RETURN NEW; END IF;
  SELECT plan_tier, subscription_status INTO _tier, _status FROM public.profiles WHERE id = NEW.owner_id;
  IF coalesce(_tier, 'none') NOT IN ('individual', 'team', 'agency', 'none')
     AND coalesce(_status, '') IN ('active', 'trialing', 'past_due') THEN
    _tier := 'individual';
  END IF;
  _limit := CASE _tier WHEN 'individual' THEN 1 WHEN 'team' THEN 3 WHEN 'agency' THEN NULL ELSE 0 END;
  IF _limit IS NULL THEN RETURN NEW; END IF;
  SELECT count(*) INTO _count FROM public.companies WHERE owner_id = NEW.owner_id;
  IF _count >= _limit THEN
    RAISE EXCEPTION 'Your % plan allows % company profile(s). Upgrade to add more.', coalesce(_tier, 'current'), _limit
      USING ERRCODE = 'P0001', HINT = 'plan_limit';
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION app_private.enforce_company_limit() FROM PUBLIC, anon, authenticated;
