-- Stripe subscription billing (decision A2: Stripe, test mode first).
--   * plan_limits: configurable organizations, team members, AI allowance and storage per plan (platform admins edit).
--   * billing_customers / billing_subscriptions: written only by the stripe-webhook / billing-checkout functions
--     (service role). The profile's plan_tier/subscription_status stay the single entitlement the rest of the app reads.
--   * stripe_apply_subscription: idempotent per Stripe event id, ignores out-of-order events, picks the user's best
--     subscription, writes the profile and the audit log in one transaction (a failure records nothing, so Stripe retries).
--   * entitlement_grants: complimentary access (founder, partners) granted only by a platform admin, audited.
--   * billing_audit_log: every entitlement change, payment failure and limit edit.
--   * Limits enforced in the database: organizations (replaces the hard-coded 1/3/unlimited), team members per
--     organization, vault storage per organization, AI units per organization per day (on top of the per-feature caps).
-- Platform admins (the founder) have the "founder" plan: unlimited, never billed.
-- ROLLBACK: DROP TRIGGER trg_company_members_plan_limit ON public.company_members;
--   DROP TRIGGER trg_documents_storage_limit ON public.documents; re-run section 1 and 4 of
--   20261207120000_phase0_security_hardening.sql (user_has_active_subscription, enforce_company_limit, my_access) and
--   claim_ai_budget from 20261207200000_ai_usage_budget.sql; then DROP the functions and tables created below.

-- ---------------------------------------------------------------------------
-- 1. Plan limits (configurable)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plan_limits (
  plan_tier text PRIMARY KEY CHECK (plan_tier IN ('individual', 'team', 'agency', 'founder')),
  max_organizations integer CHECK (max_organizations IS NULL OR max_organizations >= 0),       -- NULL = unlimited
  max_members_per_org integer CHECK (max_members_per_org IS NULL OR max_members_per_org >= 1), -- includes the owner
  ai_units_per_org_daily integer CHECK (ai_units_per_org_daily IS NULL OR ai_units_per_org_daily >= 0),
  storage_mb_per_org integer CHECK (storage_mb_per_org IS NULL OR storage_mb_per_org >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.plan_limits (plan_tier, max_organizations, max_members_per_org, ai_units_per_org_daily, storage_mb_per_org) VALUES
  ('individual', 1, 2, 30, 1024),
  ('team', 3, 10, 80, 10240),
  ('agency', NULL, 25, 200, 51200),
  ('founder', NULL, NULL, NULL, NULL)
ON CONFLICT (plan_tier) DO NOTHING;
ALTER TABLE public.plan_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plan_limits FROM anon, authenticated;
GRANT SELECT ON public.plan_limits TO authenticated;
GRANT UPDATE (max_organizations, max_members_per_org, ai_units_per_org_daily, storage_mb_per_org) ON public.plan_limits TO authenticated;
GRANT ALL ON public.plan_limits TO service_role;
DROP POLICY IF EXISTS plan_limits_read ON public.plan_limits;
CREATE POLICY plan_limits_read ON public.plan_limits FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS plan_limits_admin_update ON public.plan_limits;
CREATE POLICY plan_limits_admin_update ON public.plan_limits FOR UPDATE TO authenticated
  USING (app_private.is_platform_admin(auth.uid())) WITH CHECK (app_private.is_platform_admin(auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. Audit log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.billing_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  user_id uuid,                -- whose entitlement it concerns (NULL for plan-wide changes)
  actor text NOT NULL,         -- 'stripe', 'system' or the acting user's id
  action text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS billing_audit_log_user_idx ON public.billing_audit_log (user_id, at DESC);
ALTER TABLE public.billing_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.billing_audit_log FROM anon, authenticated;
GRANT SELECT ON public.billing_audit_log TO authenticated;
GRANT ALL ON public.billing_audit_log TO service_role;
DROP POLICY IF EXISTS billing_audit_read ON public.billing_audit_log;
CREATE POLICY billing_audit_read ON public.billing_audit_log FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR app_private.is_platform_admin(auth.uid()));

CREATE OR REPLACE FUNCTION app_private.billing_audit(_user_id uuid, _actor text, _action text, _detail jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.billing_audit_log (user_id, actor, action, detail) VALUES (_user_id, _actor, _action, coalesce(_detail, '{}'::jsonb));
$$;
REVOKE ALL ON FUNCTION app_private.billing_audit(uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.audit_plan_limits()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  PERFORM app_private.billing_audit(NULL, coalesce(auth.uid()::text, 'system'), 'plan_limits.updated',
    jsonb_build_object('plan', NEW.plan_tier, 'before', to_jsonb(OLD) - 'updated_at' - 'updated_by',
                       'after', to_jsonb(NEW) - 'updated_at' - 'updated_by'));
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_private.audit_plan_limits() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_plan_limits_audit ON public.plan_limits;
CREATE TRIGGER trg_plan_limits_audit BEFORE UPDATE ON public.plan_limits FOR EACH ROW EXECUTE FUNCTION app_private.audit_plan_limits();

-- ---------------------------------------------------------------------------
-- 3. Stripe customers and subscriptions (server-owned)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.billing_customers (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  stripe_customer_id text NOT NULL UNIQUE,
  livemode boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.billing_subscriptions (
  stripe_subscription_id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  stripe_customer_id text NOT NULL,
  plan_tier text NOT NULL CHECK (plan_tier IN ('individual', 'team', 'agency', 'none')),
  billing_interval text CHECK (billing_interval IN ('month', 'year')),
  stripe_status text NOT NULL,
  price_id text,
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  livemode boolean NOT NULL DEFAULT false,
  last_event_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS billing_subscriptions_user_idx ON public.billing_subscriptions (user_id);
ALTER TABLE public.billing_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.billing_customers, public.billing_subscriptions FROM anon, authenticated;
GRANT SELECT ON public.billing_customers, public.billing_subscriptions TO authenticated;
GRANT ALL ON public.billing_customers, public.billing_subscriptions TO service_role;
DROP POLICY IF EXISTS billing_customers_read ON public.billing_customers;
CREATE POLICY billing_customers_read ON public.billing_customers FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR app_private.is_platform_admin(auth.uid()));
DROP POLICY IF EXISTS billing_subscriptions_read ON public.billing_subscriptions;
CREATE POLICY billing_subscriptions_read ON public.billing_subscriptions FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR app_private.is_platform_admin(auth.uid()));

-- ---------------------------------------------------------------------------
-- 4. Complimentary entitlements (founder, partners) — platform admins only
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.entitlement_grants (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_tier text NOT NULL CHECK (plan_tier IN ('individual', 'team', 'agency')),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 300),
  expires_at timestamptz,
  granted_by uuid NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.entitlement_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.entitlement_grants FROM anon, authenticated;
GRANT SELECT ON public.entitlement_grants TO authenticated;
GRANT ALL ON public.entitlement_grants TO service_role;
DROP POLICY IF EXISTS entitlement_grants_read ON public.entitlement_grants;
CREATE POLICY entitlement_grants_read ON public.entitlement_grants FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR app_private.is_platform_admin(auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. Effective plan and access
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.tier_rank(_tier text) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _tier WHEN 'founder' THEN 4 WHEN 'agency' THEN 3 WHEN 'team' THEN 2 WHEN 'individual' THEN 1 ELSE 0 END;
$$;

-- The plan whose limits apply to a user: founder (platform admin) > the better of a paid plan in good standing and an
-- unexpired complimentary grant. NULL = no access.
CREATE OR REPLACE FUNCTION app_private.effective_plan(_user_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _paid text; _grant text;
BEGIN
  IF _user_id IS NULL THEN RETURN NULL; END IF;
  IF app_private.is_platform_admin(_user_id) THEN RETURN 'founder'; END IF;
  SELECT CASE WHEN p.subscription_status IN ('active', 'trialing', 'past_due') AND p.plan_tier IN ('individual', 'team', 'agency')
              THEN p.plan_tier END INTO _paid FROM public.profiles p WHERE p.id = _user_id;
  SELECT g.plan_tier INTO _grant FROM public.entitlement_grants g
   WHERE g.user_id = _user_id AND (g.expires_at IS NULL OR g.expires_at > now());
  IF _paid IS NULL THEN RETURN _grant; END IF;
  IF _grant IS NULL THEN RETURN _paid; END IF;
  RETURN CASE WHEN app_private.tier_rank(_grant) > app_private.tier_rank(_paid) THEN _grant ELSE _paid END;
END $$;
REVOKE ALL ON FUNCTION app_private.effective_plan(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.effective_plan(uuid) TO authenticated, service_role;

-- Same signature as before (company_has_access and RLS call it); now also honours complimentary grants.
CREATE OR REPLACE FUNCTION app_private.user_has_active_subscription(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT app_private.effective_plan(_user_id) IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION app_private.plan_limit(_user_id uuid, _what text)
RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _plan text := app_private.effective_plan(_user_id); l public.plan_limits;
BEGIN
  IF _plan IS NULL THEN RETURN 0; END IF;
  SELECT * INTO l FROM public.plan_limits WHERE plan_tier = _plan;
  IF NOT FOUND THEN RETURN 0; END IF;
  RETURN CASE _what WHEN 'organizations' THEN l.max_organizations WHEN 'members' THEN l.max_members_per_org
    WHEN 'ai' THEN l.ai_units_per_org_daily WHEN 'storage_mb' THEN l.storage_mb_per_org END;
END $$;
REVOKE ALL ON FUNCTION app_private.plan_limit(uuid, text) FROM PUBLIC, anon, authenticated;

-- my_access(): same columns; via adds 'grant' for complimentary access.
CREATE OR REPLACE FUNCTION public.my_access()
RETURNS TABLE (plan_tier text, subscription_status text, active boolean, via text, is_platform_admin boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _p record;
  _admin boolean;
  _own boolean;
  _grant text;
  _team boolean;
BEGIN
  IF _uid IS NULL THEN RETURN; END IF;
  SELECT p.plan_tier, p.subscription_status INTO _p FROM public.profiles p WHERE p.id = _uid;
  _admin := app_private.is_platform_admin(_uid);
  _own := coalesce(_p.subscription_status, '') IN ('active', 'trialing', 'past_due');
  SELECT g.plan_tier INTO _grant FROM public.entitlement_grants g WHERE g.user_id = _uid AND (g.expires_at IS NULL OR g.expires_at > now());
  _team := EXISTS (
    SELECT 1 FROM public.company_members m JOIN public.companies c ON c.id = m.company_id
     WHERE m.user_id = _uid AND app_private.user_has_active_subscription(c.owner_id));
  RETURN QUERY SELECT
    CASE WHEN _own THEN coalesce(_p.plan_tier, 'none') WHEN _grant IS NOT NULL THEN _grant ELSE coalesce(_p.plan_tier, 'none') END,
    coalesce(_p.subscription_status, 'inactive'),
    _own OR _grant IS NOT NULL OR _team OR _admin,
    CASE WHEN _own THEN 'own' WHEN _grant IS NOT NULL THEN 'grant' WHEN _team THEN 'team' WHEN _admin THEN 'platform_admin' ELSE NULL END,
    _admin;
END; $$;
REVOKE ALL ON FUNCTION public.my_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_access() TO authenticated;

-- Billing overview for the signed-in user (Settings → Billing).
CREATE OR REPLACE FUNCTION public.my_billing()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _uid uuid := auth.uid(); _plan text; s public.billing_subscriptions; l public.plan_limits; g public.entitlement_grants;
BEGIN
  IF _uid IS NULL THEN RETURN NULL; END IF;
  _plan := app_private.effective_plan(_uid);
  SELECT * INTO s FROM public.billing_subscriptions WHERE user_id = _uid
   ORDER BY (stripe_status IN ('active', 'trialing', 'past_due')) DESC, app_private.tier_rank(plan_tier) DESC, last_event_at DESC LIMIT 1;
  SELECT * INTO l FROM public.plan_limits WHERE plan_tier = _plan;
  SELECT * INTO g FROM public.entitlement_grants WHERE user_id = _uid;
  RETURN jsonb_build_object(
    'effective_plan', _plan,
    'has_customer', EXISTS (SELECT 1 FROM public.billing_customers WHERE user_id = _uid),
    'subscription', CASE WHEN s.stripe_subscription_id IS NULL THEN NULL ELSE jsonb_build_object(
        'plan_tier', s.plan_tier, 'interval', s.billing_interval, 'status', s.stripe_status,
        'current_period_end', s.current_period_end, 'cancel_at_period_end', s.cancel_at_period_end, 'livemode', s.livemode) END,
    'grant', CASE WHEN g.user_id IS NULL THEN NULL ELSE jsonb_build_object('plan_tier', g.plan_tier, 'reason', g.reason, 'expires_at', g.expires_at) END,
    'limits', CASE WHEN l.plan_tier IS NULL THEN NULL ELSE jsonb_build_object(
        'organizations', l.max_organizations, 'members', l.max_members_per_org, 'ai_units_daily', l.ai_units_per_org_daily, 'storage_mb', l.storage_mb_per_org) END,
    'usage', jsonb_build_object('organizations', (SELECT count(*) FROM public.companies WHERE owner_id = _uid))
  );
END $$;
REVOKE ALL ON FUNCTION public.my_billing() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_billing() TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Limits enforced in the database (end-user requests only; jobs and maintenance are exempt)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.enforce_company_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _limit int; _count int;
BEGIN
  IF coalesce(auth.role(), '') NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;
  IF app_private.effective_plan(NEW.owner_id) IS NULL THEN
    RAISE EXCEPTION 'An active plan is needed to add an organization.' USING ERRCODE = 'P0001', HINT = 'plan_limit';
  END IF;
  _limit := app_private.plan_limit(NEW.owner_id, 'organizations');
  IF _limit IS NULL THEN RETURN NEW; END IF;
  SELECT count(*) INTO _count FROM public.companies WHERE owner_id = NEW.owner_id;
  IF _count >= _limit THEN
    RAISE EXCEPTION 'Your % plan allows % organization(s). Upgrade to add more.', app_private.effective_plan(NEW.owner_id), _limit
      USING ERRCODE = 'P0001', HINT = 'plan_limit';
  END IF;
  RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION app_private.enforce_member_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _owner uuid; _limit int; _count int;
BEGIN
  IF coalesce(auth.role(), '') NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.company_id = NEW.company_id AND OLD.user_id = NEW.user_id THEN RETURN NEW; END IF;
  SELECT owner_id INTO _owner FROM public.companies WHERE id = NEW.company_id;
  _limit := app_private.plan_limit(_owner, 'members');
  IF _limit IS NULL THEN RETURN NEW; END IF;
  SELECT 1 + count(*) INTO _count FROM public.company_members WHERE company_id = NEW.company_id AND user_id <> NEW.user_id;
  IF _count + 1 > _limit THEN
    RAISE EXCEPTION 'This organization''s plan allows % team member(s) including the owner. Upgrade to add more.', _limit
      USING ERRCODE = 'P0001', HINT = 'plan_limit';
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION app_private.enforce_member_limit() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_company_members_plan_limit ON public.company_members;
CREATE TRIGGER trg_company_members_plan_limit BEFORE INSERT OR UPDATE ON public.company_members
  FOR EACH ROW EXECUTE FUNCTION app_private.enforce_member_limit();

CREATE OR REPLACE FUNCTION app_private.enforce_storage_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _owner uuid; _limit_mb int; _used bigint;
BEGIN
  IF coalesce(auth.role(), '') NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;
  IF NEW.file_size IS NULL OR NEW.file_size < 0 THEN
    RAISE EXCEPTION 'The file size is required.' USING ERRCODE = '22023';
  END IF;
  SELECT owner_id INTO _owner FROM public.companies WHERE id = NEW.company_id;
  _limit_mb := app_private.plan_limit(_owner, 'storage_mb');
  IF _limit_mb IS NULL THEN RETURN NEW; END IF;
  SELECT coalesce(sum(file_size), 0) INTO _used FROM public.documents WHERE company_id = NEW.company_id;
  IF _used + NEW.file_size > _limit_mb::bigint * 1024 * 1024 THEN
    RAISE EXCEPTION 'This organization has used its % MB of document storage. Remove files or upgrade.', _limit_mb
      USING ERRCODE = 'P0001', HINT = 'plan_limit';
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION app_private.enforce_storage_limit() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_documents_storage_limit ON public.documents;
CREATE TRIGGER trg_documents_storage_limit BEFORE INSERT ON public.documents
  FOR EACH ROW EXECUTE FUNCTION app_private.enforce_storage_limit();

-- AI: the per-feature caps (env) still apply; the plan adds a daily allowance per organization across all features.
CREATE OR REPLACE FUNCTION public.claim_ai_budget(_company_id uuid, _user_id uuid, _feature text, _units integer DEFAULT 1,
  _company_daily_limit integer DEFAULT 20, _global_daily_limit integer DEFAULT 1000)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE _owner uuid; _plan_limit int;
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'claim_ai_budget is restricted to the service role' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ai_budget'));
  IF (SELECT coalesce(sum(units), 0) FROM public.ai_usage_events WHERE created_at > now() - interval '24 hours') + _units > _global_daily_limit THEN
    RETURN false;
  END IF;
  IF _company_id IS NOT NULL THEN
    IF (SELECT coalesce(sum(units), 0) FROM public.ai_usage_events
        WHERE company_id = _company_id AND feature = _feature AND created_at > now() - interval '24 hours') + _units > _company_daily_limit THEN
      RETURN false;
    END IF;
    SELECT owner_id INTO _owner FROM public.companies WHERE id = _company_id;
    _plan_limit := app_private.plan_limit(_owner, 'ai');
    IF _plan_limit IS NOT NULL AND (SELECT coalesce(sum(units), 0) FROM public.ai_usage_events
        WHERE company_id = _company_id AND created_at > now() - interval '24 hours') + _units > _plan_limit THEN
      RETURN false;
    END IF;
  END IF;
  INSERT INTO public.ai_usage_events (company_id, user_id, feature, units) VALUES (_company_id, _user_id, _feature, _units);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_ai_budget(uuid, uuid, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_ai_budget(uuid, uuid, text, integer, integer, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. Stripe → entitlement (service role only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.profile_status_for(_stripe_status text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _stripe_status WHEN 'active' THEN 'active' WHEN 'trialing' THEN 'trialing' WHEN 'past_due' THEN 'past_due'
    WHEN 'canceled' THEN 'canceled' ELSE 'inactive' END;  -- unpaid, incomplete, incomplete_expired, paused → no access
$$;

-- Links a Stripe customer created by billing-checkout to the user (service role).
CREATE OR REPLACE FUNCTION public.stripe_link_customer(_user_id uuid, _customer_id text, _livemode boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon') THEN RAISE EXCEPTION 'service role only' USING ERRCODE = '42501'; END IF;
  IF _customer_id !~ '^cus_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'invalid customer id'; END IF;
  INSERT INTO public.billing_customers (user_id, stripe_customer_id, livemode) VALUES (_user_id, _customer_id, coalesce(_livemode, false))
  ON CONFLICT (user_id) DO NOTHING;
  IF FOUND THEN
    PERFORM app_private.billing_audit(_user_id, 'system', 'customer.linked', jsonb_build_object('customer', _customer_id, 'livemode', _livemode));
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.stripe_link_customer(uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stripe_link_customer(uuid, text, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.stripe_apply_subscription(
  _event_id text, _event_type text, _event_created timestamptz, _customer_id text, _subscription_id text,
  _stripe_status text, _plan_tier text, _interval text, _price_id text, _current_period_end timestamptz,
  _cancel_at_period_end boolean, _livemode boolean, _user_hint uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid;
  _prev public.billing_subscriptions;
  _best public.billing_subscriptions;
  _old record;
  _status text;
  _tier text;
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon') THEN RAISE EXCEPTION 'service role only' USING ERRCODE = '42501'; END IF;
  IF _plan_tier NOT IN ('individual', 'team', 'agency', 'none') OR coalesce(_interval, 'month') NOT IN ('month', 'year')
     OR _subscription_id !~ '^sub_[A-Za-z0-9]+$' OR _customer_id !~ '^cus_[A-Za-z0-9]+$' OR _event_id !~ '^evt_[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'invalid subscription data';
  END IF;
  IF EXISTS (SELECT 1 FROM public.billing_events WHERE provider = 'stripe' AND idempotency_key = _event_id) THEN
    RETURN 'duplicate';
  END IF;

  SELECT user_id INTO _uid FROM public.billing_customers WHERE stripe_customer_id = _customer_id;
  IF _uid IS NULL AND _user_hint IS NOT NULL AND EXISTS (SELECT 1 FROM auth.users WHERE id = _user_hint)
     AND NOT EXISTS (SELECT 1 FROM public.billing_customers WHERE user_id = _user_hint) THEN
    INSERT INTO public.billing_customers (user_id, stripe_customer_id, livemode) VALUES (_user_hint, _customer_id, coalesce(_livemode, false));
    _uid := _user_hint;
  END IF;
  IF _uid IS NULL THEN
    INSERT INTO public.billing_events (provider, idempotency_key, event_type, plan_tier, subscription_status, result)
    VALUES ('stripe', _event_id, _event_type, _plan_tier, _stripe_status, 'unmatched');
    PERFORM app_private.billing_audit(NULL, 'stripe', 'subscription.unmatched', jsonb_build_object('customer', _customer_id, 'subscription', _subscription_id));
    RETURN 'unmatched';
  END IF;

  SELECT * INTO _prev FROM public.billing_subscriptions WHERE stripe_subscription_id = _subscription_id;
  IF FOUND AND _prev.last_event_at > _event_created THEN
    INSERT INTO public.billing_events (provider, idempotency_key, event_type, plan_tier, subscription_status, result)
    VALUES ('stripe', _event_id, _event_type, _plan_tier, _stripe_status, 'stale');
    RETURN 'stale';
  END IF;

  INSERT INTO public.billing_subscriptions AS b (stripe_subscription_id, user_id, stripe_customer_id, plan_tier, billing_interval,
      stripe_status, price_id, current_period_end, cancel_at_period_end, livemode, last_event_at, updated_at)
  VALUES (_subscription_id, _uid, _customer_id, _plan_tier, _interval, _stripe_status, _price_id, _current_period_end,
      coalesce(_cancel_at_period_end, false), coalesce(_livemode, false), _event_created, now())
  ON CONFLICT (stripe_subscription_id) DO UPDATE SET plan_tier = EXCLUDED.plan_tier, billing_interval = EXCLUDED.billing_interval,
      stripe_status = EXCLUDED.stripe_status, price_id = EXCLUDED.price_id, current_period_end = EXCLUDED.current_period_end,
      cancel_at_period_end = EXCLUDED.cancel_at_period_end, livemode = EXCLUDED.livemode, last_event_at = EXCLUDED.last_event_at,
      updated_at = now();

  -- The profile follows the user's best subscription (in good standing first, then the higher plan).
  SELECT * INTO _best FROM public.billing_subscriptions WHERE user_id = _uid
   ORDER BY (stripe_status IN ('active', 'trialing', 'past_due')) DESC, app_private.tier_rank(plan_tier) DESC, last_event_at DESC LIMIT 1;
  _status := app_private.profile_status_for(_best.stripe_status);
  _tier := CASE WHEN _status IN ('active', 'trialing', 'past_due') THEN _best.plan_tier ELSE 'none' END;

  SELECT plan_tier, subscription_status INTO _old FROM public.profiles WHERE id = _uid;
  UPDATE public.profiles SET plan_tier = _tier, subscription_status = _status, subscription_updated_at = now() WHERE id = _uid;

  INSERT INTO public.billing_events (provider, idempotency_key, event_type, plan_tier, subscription_status, result)
  VALUES ('stripe', _event_id, _event_type, _tier, _status, 'applied');
  PERFORM app_private.billing_audit(_uid, 'stripe', 'subscription.' || CASE
      WHEN _old.subscription_status IS DISTINCT FROM _status OR _old.plan_tier IS DISTINCT FROM _tier THEN 'entitlement_changed' ELSE 'synced' END,
    jsonb_build_object('event', _event_type, 'subscription', _subscription_id, 'stripe_status', _stripe_status,
      'from', jsonb_build_object('plan', _old.plan_tier, 'status', _old.subscription_status),
      'to', jsonb_build_object('plan', _tier, 'status', _status),
      'interval', _interval, 'cancel_at_period_end', coalesce(_cancel_at_period_end, false), 'livemode', coalesce(_livemode, false)));
  RETURN 'applied';
END $$;
REVOKE ALL ON FUNCTION public.stripe_apply_subscription(text, text, timestamptz, text, text, text, text, text, text, timestamptz, boolean, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stripe_apply_subscription(text, text, timestamptz, text, text, text, text, text, text, timestamptz, boolean, boolean, uuid) TO service_role;

-- Events that don't change the subscription (payment failed/succeeded, checkout completed): deduped and audited.
CREATE OR REPLACE FUNCTION public.stripe_log_event(_event_id text, _event_type text, _customer_id text, _detail jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _uid uuid;
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon') THEN RAISE EXCEPTION 'service role only' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.billing_events (provider, idempotency_key, event_type, result) VALUES ('stripe', _event_id, _event_type, 'logged')
  ON CONFLICT (provider, idempotency_key) DO NOTHING;
  IF NOT FOUND THEN RETURN 'duplicate'; END IF;
  SELECT user_id INTO _uid FROM public.billing_customers WHERE stripe_customer_id = _customer_id;
  PERFORM app_private.billing_audit(_uid, 'stripe', _event_type, coalesce(_detail, '{}'::jsonb));
  RETURN 'logged';
END $$;
REVOKE ALL ON FUNCTION public.stripe_log_event(text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stripe_log_event(text, text, text, jsonb) TO service_role;

-- ---------------------------------------------------------------------------
-- 8. Complimentary access RPCs (platform admins)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.grant_entitlement(_email text, _plan_tier text, _reason text, _expires_at timestamptz DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _uid uuid;
BEGIN
  IF NOT app_private.is_platform_admin(auth.uid()) THEN RAISE EXCEPTION 'Only a platform admin can grant access' USING ERRCODE = '42501'; END IF;
  IF _plan_tier NOT IN ('individual', 'team', 'agency') THEN RAISE EXCEPTION 'Unknown plan'; END IF;
  IF _expires_at IS NOT NULL AND _expires_at <= now() THEN RAISE EXCEPTION 'The end date must be in the future'; END IF;
  SELECT id INTO _uid FROM auth.users WHERE lower(email) = lower(trim(_email)) AND email_confirmed_at IS NOT NULL LIMIT 1;
  IF _uid IS NULL THEN RETURN 'not_found'; END IF;
  INSERT INTO public.entitlement_grants (user_id, plan_tier, reason, expires_at, granted_by)
  VALUES (_uid, _plan_tier, trim(_reason), _expires_at, auth.uid())
  ON CONFLICT (user_id) DO UPDATE SET plan_tier = EXCLUDED.plan_tier, reason = EXCLUDED.reason, expires_at = EXCLUDED.expires_at,
    granted_by = EXCLUDED.granted_by, granted_at = now();
  PERFORM app_private.billing_audit(_uid, auth.uid()::text, 'grant.set',
    jsonb_build_object('plan', _plan_tier, 'reason', trim(_reason), 'expires_at', _expires_at));
  RETURN 'granted';
END $$;
REVOKE ALL ON FUNCTION public.grant_entitlement(text, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grant_entitlement(text, text, text, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.revoke_entitlement(_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT app_private.is_platform_admin(auth.uid()) THEN RAISE EXCEPTION 'Only a platform admin can revoke access' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.entitlement_grants WHERE user_id = _user_id;
  IF FOUND THEN PERFORM app_private.billing_audit(_user_id, auth.uid()::text, 'grant.revoked', '{}'::jsonb); END IF;
END $$;
REVOKE ALL ON FUNCTION public.revoke_entitlement(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_entitlement(uuid) TO authenticated;

-- Admin list of grants with emails (platform admins only).
CREATE OR REPLACE FUNCTION public.admin_entitlements()
RETURNS TABLE (user_id uuid, email text, plan_tier text, reason text, expires_at timestamptz, granted_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT g.user_id, p.email, g.plan_tier, g.reason, g.expires_at, g.granted_at
    FROM public.entitlement_grants g LEFT JOIN public.profiles p ON p.id = g.user_id
   WHERE app_private.is_platform_admin(auth.uid()) ORDER BY g.granted_at DESC;
$$;
REVOKE ALL ON FUNCTION public.admin_entitlements() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_entitlements() TO authenticated;
