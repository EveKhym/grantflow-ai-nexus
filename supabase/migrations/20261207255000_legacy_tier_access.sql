-- Keep access for subscribers whose plan name predates Stripe billing.
-- Before 20261207252000, any profile with subscription_status active/trialing/past_due had access whatever its plan_tier
-- (for example 'none' set by hand, or an older plan name). 20261207252000 recognised only individual/team/agency, which
-- would have cut such subscribers off (and given them 0 MB of storage). They now count as Individual, the lowest paid plan,
-- until Stripe (or an admin grant) gives them a plan. Nobody who had access before loses it.
-- ROLLBACK: re-run the app_private.effective_plan definition from 20261207252000.

CREATE OR REPLACE FUNCTION app_private.effective_plan(_user_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _paid text; _grant text;
BEGIN
  IF _user_id IS NULL THEN RETURN NULL; END IF;
  IF app_private.is_platform_admin(_user_id) THEN RETURN 'founder'; END IF;
  SELECT CASE WHEN p.subscription_status IN ('active', 'trialing', 'past_due')
              THEN CASE WHEN p.plan_tier IN ('individual', 'team', 'agency') THEN p.plan_tier ELSE 'individual' END END
    INTO _paid FROM public.profiles p WHERE p.id = _user_id;
  SELECT g.plan_tier INTO _grant FROM public.entitlement_grants g
   WHERE g.user_id = _user_id AND (g.expires_at IS NULL OR g.expires_at > now());
  IF _paid IS NULL THEN RETURN _grant; END IF;
  IF _grant IS NULL THEN RETURN _paid; END IF;
  RETURN CASE WHEN app_private.tier_rank(_grant) > app_private.tier_rank(_paid) THEN _grant ELSE _paid END;
END $$;
REVOKE ALL ON FUNCTION app_private.effective_plan(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.effective_plan(uuid) TO authenticated, service_role;
