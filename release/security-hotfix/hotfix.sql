-- =============================================================================
-- Phase 0 security hardening (audit findings S1, S3, S4, S5, S6, S7 + team invites)
--
-- Additive and data-preserving: replaces policies/functions/triggers only; adds
-- three tables (app_private.cron_secret, public.billing_events) and indexes.
-- No existing rows are modified or deleted.
--
-- Rollback (manual, if ever needed): re-run the policy definitions from
-- 20260821205504_*.sql, drop the objects created below, and restore the four
-- cron jobs from 20260821190945/191537/192508/192845. Not recommended: it
-- re-opens the vulnerabilities documented in PROJECT_AUDIT.md §11.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Role ranking + access helpers (app_private, SECURITY DEFINER)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.role_rank(_role public.app_role)
RETURNS int LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE _role
    WHEN 'owner' THEN 6 WHEN 'admin' THEN 5 WHEN 'grant_manager' THEN 4
    WHEN 'grant_writer' THEN 3 WHEN 'reviewer' THEN 2 WHEN 'viewer' THEN 1
    ELSE 0 END;
$$;

CREATE OR REPLACE FUNCTION app_private.has_min_role(_company_id uuid, _user_id uuid, _min public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(app_private.role_rank(app_private.company_role(_company_id, _user_id)), 0)
         >= app_private.role_rank(_min);
$$;

-- Subscription statuses that grant access ('past_due' = payment-retry grace period).
CREATE OR REPLACE FUNCTION app_private.user_has_active_subscription(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = _user_id AND p.subscription_status IN ('active', 'trialing', 'past_due')
  ) OR app_private.is_platform_admin(_user_id);
$$;

-- A company is "paid up" when its owner's subscription is active (interim model,
-- decision D3: teammates inherit the owner's plan until Phase 3 adds accounts).
CREATE OR REPLACE FUNCTION app_private.company_has_access(_company_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.companies c
    WHERE c.id = _company_id AND app_private.user_has_active_subscription(c.owner_id)
  ) OR app_private.is_platform_admin(auth.uid());
$$;

-- Vault object access: resolve the object to its documents row and apply the
-- document's access level. Objects with no documents row (an upload in flight
-- or an orphan) are visible only to company admins and to the uploader.
CREATE OR REPLACE FUNCTION app_private.can_access_vault_object(_name text, _owner uuid, _user_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _doc_id uuid;
  _company text := split_part(_name, '/', 1);
BEGIN
  IF _company !~* '^[0-9a-f-]{36}$' THEN RETURN false; END IF;
  SELECT id INTO _doc_id FROM public.documents WHERE storage_path = _name LIMIT 1;
  IF _doc_id IS NOT NULL THEN
    RETURN app_private.can_access_document(_doc_id, _user_id);
  END IF;
  RETURN app_private.is_company_admin(_company::uuid, _user_id)
      OR (_owner IS NOT NULL AND _owner = _user_id AND app_private.is_company_member(_company::uuid, _user_id));
END; $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_private TO authenticated, service_role;

CREATE INDEX IF NOT EXISTS idx_documents_storage_path ON public.documents (storage_path);

-- ---------------------------------------------------------------------------
-- 2. S1 — billing columns on profiles are server-owned
-- ---------------------------------------------------------------------------
REVOKE INSERT, UPDATE ON public.profiles FROM authenticated, anon;
GRANT INSERT (id, email, display_name, avatar_url) ON public.profiles TO authenticated;
GRANT UPDATE (display_name, avatar_url) ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION app_private.guard_profile_billing()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.plan_tier := 'none';
      NEW.subscription_status := 'inactive';
      NEW.subscription_updated_at := NULL;
    ELSIF NEW.plan_tier IS DISTINCT FROM OLD.plan_tier
       OR NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
       OR NEW.subscription_updated_at IS DISTINCT FROM OLD.subscription_updated_at
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Billing and identity fields can only be changed by the billing system'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_profiles_guard_billing ON public.profiles;
-- Name sorts after trg_profiles_apply_pending_sub; both are BEFORE triggers.
CREATE TRIGGER trg_profiles_guard_billing
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION app_private.guard_profile_billing();

-- S7 (part) — a pending subscription only attaches to a *verified* email.
CREATE OR REPLACE FUNCTION public.apply_pending_subscription()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = NEW.id AND u.email_confirmed_at IS NOT NULL) THEN
    RETURN NEW;
  END IF;
  SELECT * INTO p FROM public.pending_subscriptions WHERE lower(email) = lower(coalesce(NEW.email, ''));
  IF FOUND THEN
    NEW.plan_tier := p.plan_tier;
    NEW.subscription_status := p.subscription_status;
    NEW.subscription_updated_at := now();
    DELETE FROM public.pending_subscriptions WHERE email = p.email;
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.apply_pending_subscription() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.on_email_confirmed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p record;
BEGIN
  SELECT * INTO p FROM public.pending_subscriptions WHERE lower(email) = lower(coalesce(NEW.email, ''));
  IF FOUND THEN
    UPDATE public.profiles
       SET plan_tier = p.plan_tier, subscription_status = p.subscription_status,
           subscription_updated_at = now()
     WHERE id = NEW.id;
    DELETE FROM public.pending_subscriptions WHERE email = p.email;
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION app_private.on_email_confirmed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_email_confirmed ON auth.users;
CREATE TRIGGER on_auth_user_email_confirmed
  AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW
  WHEN (OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL)
  EXECUTE FUNCTION app_private.on_email_confirmed();

-- ---------------------------------------------------------------------------
-- 3. S7 — billing event ledger + single server-side entry point for webhooks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.billing_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  idempotency_key text NOT NULL,
  event_type text,
  email text,
  plan_tier text,
  subscription_status text,
  result text,
  received_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_events_provider_key UNIQUE (provider, idempotency_key)
);
ALTER TABLE public.billing_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.billing_events FROM anon, authenticated;
GRANT ALL ON public.billing_events TO service_role;
DROP POLICY IF EXISTS billing_events_platform_admin ON public.billing_events;
CREATE POLICY billing_events_platform_admin ON public.billing_events
  FOR SELECT TO authenticated USING (app_private.is_platform_admin(auth.uid()));
GRANT SELECT ON public.billing_events TO authenticated;

CREATE OR REPLACE FUNCTION public.apply_billing_event(
  _provider text, _idempotency_key text, _event_type text,
  _email text, _plan_tier text, _status text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _norm text := lower(trim(_email));
  _uid uuid;
  _result text;
BEGIN
  IF _plan_tier NOT IN ('individual', 'team', 'agency', 'none')
     OR _status NOT IN ('active', 'trialing', 'past_due', 'canceled', 'inactive') THEN
    RAISE EXCEPTION 'invalid plan or status';
  END IF;

  INSERT INTO public.billing_events (provider, idempotency_key, event_type, email, plan_tier, subscription_status)
  VALUES (_provider, _idempotency_key, _event_type, _norm, _plan_tier, _status)
  ON CONFLICT (provider, idempotency_key) DO NOTHING;
  IF NOT FOUND THEN RETURN 'duplicate'; END IF;

  -- Exact (case-insensitive) match against a VERIFIED auth account only.
  SELECT u.id INTO _uid FROM auth.users u
   WHERE lower(u.email) = _norm AND u.email_confirmed_at IS NOT NULL
   LIMIT 1;

  IF _uid IS NULL THEN
    INSERT INTO public.pending_subscriptions (email, plan_tier, subscription_status, updated_at)
    VALUES (_norm, _plan_tier, _status, now())
    ON CONFLICT (email) DO UPDATE
      SET plan_tier = EXCLUDED.plan_tier, subscription_status = EXCLUDED.subscription_status, updated_at = now();
    _result := 'pending';
  ELSE
    UPDATE public.profiles
       SET plan_tier = _plan_tier, subscription_status = _status, subscription_updated_at = now()
     WHERE id = _uid;
    _result := 'applied';
  END IF;

  UPDATE public.billing_events SET result = _result
   WHERE provider = _provider AND idempotency_key = _idempotency_key;
  RETURN _result;
END; $$;
REVOKE ALL ON FUNCTION public.apply_billing_event(text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_billing_event(text, text, text, text, text, text) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. S5 + S6 — role matrix and subscription enforced on write paths
--    Reads stay available to members so lapsed customers can still see and
--    export their own data.
-- ---------------------------------------------------------------------------
-- companies: creating one requires an active subscription (+ plan limit trigger)
DROP POLICY IF EXISTS companies_insert_owner ON public.companies;
CREATE POLICY companies_insert_owner ON public.companies FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = owner_id AND app_private.user_has_active_subscription(auth.uid()));
DROP POLICY IF EXISTS companies_update_admin ON public.companies;
CREATE POLICY companies_update_admin ON public.companies FOR UPDATE TO authenticated
  USING (app_private.is_company_admin(id, auth.uid()))
  WITH CHECK (app_private.is_company_admin(id, auth.uid()) AND app_private.company_has_access(id));

CREATE OR REPLACE FUNCTION app_private.enforce_company_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _tier text;
  _limit int;
  _count int;
BEGIN
  -- Applies to end-user API requests only (JWT role authenticated/anon);
  -- service-role jobs and direct database maintenance are exempt. Note: inside
  -- a SECURITY DEFINER function current_user is the owner, so use the JWT role.
  IF coalesce(auth.role(), '') NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;
  IF app_private.is_platform_admin(NEW.owner_id) THEN RETURN NEW; END IF;
  SELECT plan_tier INTO _tier FROM public.profiles WHERE id = NEW.owner_id;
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
DROP TRIGGER IF EXISTS trg_companies_plan_limit ON public.companies;
CREATE TRIGGER trg_companies_plan_limit BEFORE INSERT ON public.companies
  FOR EACH ROW EXECUTE FUNCTION app_private.enforce_company_limit();

-- company_members: admins manage members; only the owner may grant/alter Admin;
-- nobody can be added as 'owner' through membership (ownership = companies.owner_id).
DROP POLICY IF EXISTS members_insert_admin ON public.company_members;
CREATE POLICY members_insert_admin ON public.company_members FOR INSERT TO authenticated
  WITH CHECK (
    app_private.is_company_admin(company_id, auth.uid())
    AND role <> 'owner'
    AND (role <> 'admin' OR app_private.company_role(company_id, auth.uid()) = 'owner')
  );
DROP POLICY IF EXISTS members_update_admin ON public.company_members;
CREATE POLICY members_update_admin ON public.company_members FOR UPDATE TO authenticated
  USING (
    app_private.is_company_admin(company_id, auth.uid())
    AND (role NOT IN ('admin', 'owner') OR app_private.company_role(company_id, auth.uid()) = 'owner')
  )
  WITH CHECK (
    app_private.is_company_admin(company_id, auth.uid())
    AND role <> 'owner'
    AND (role <> 'admin' OR app_private.company_role(company_id, auth.uid()) = 'owner')
  );
DROP POLICY IF EXISTS members_delete_admin ON public.company_members;
CREATE POLICY members_delete_admin ON public.company_members FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()  -- anyone may leave a company
    OR (app_private.is_company_admin(company_id, auth.uid())
        AND (role NOT IN ('admin', 'owner') OR app_private.company_role(company_id, auth.uid()) = 'owner'))
  );

-- grants: writers+ create; reviewers+ edit (reviewers annotate drafts); viewers read-only
DROP POLICY IF EXISTS grants_insert_member ON public.grants;
CREATE POLICY grants_insert_member ON public.grants FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND app_private.has_min_role(company_id, auth.uid(), 'grant_writer')
    AND app_private.company_has_access(company_id)
  );
DROP POLICY IF EXISTS grants_update_member ON public.grants;
CREATE POLICY grants_update_member ON public.grants FOR UPDATE TO authenticated
  USING (app_private.has_min_role(company_id, auth.uid(), 'reviewer'))
  WITH CHECK (
    app_private.has_min_role(company_id, auth.uid(), 'reviewer')
    AND app_private.company_has_access(company_id)
  );

-- tasks: writers+ create/edit; an assignee may update their own task
DROP POLICY IF EXISTS tasks_insert_member ON public.tasks;
CREATE POLICY tasks_insert_member ON public.tasks FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND app_private.has_min_role(company_id, auth.uid(), 'grant_writer')
    AND app_private.company_has_access(company_id)
  );
DROP POLICY IF EXISTS tasks_update_member ON public.tasks;
CREATE POLICY tasks_update_member ON public.tasks FOR UPDATE TO authenticated
  USING (
    app_private.has_min_role(company_id, auth.uid(), 'grant_writer')
    OR (assigned_to = auth.uid() AND app_private.is_company_member(company_id, auth.uid()))
  )
  WITH CHECK (
    (app_private.has_min_role(company_id, auth.uid(), 'grant_writer')
     OR (assigned_to = auth.uid() AND app_private.is_company_member(company_id, auth.uid())))
    AND app_private.company_has_access(company_id)
  );

-- documents: writers+ upload; admins manage
DROP POLICY IF EXISTS docs_insert_member ON public.documents;
CREATE POLICY docs_insert_member ON public.documents FOR INSERT TO authenticated
  WITH CHECK (
    uploaded_by = auth.uid()
    AND app_private.has_min_role(company_id, auth.uid(), 'grant_writer')
    AND app_private.company_has_access(company_id)
  );
DROP POLICY IF EXISTS docs_update_admin ON public.documents;
CREATE POLICY docs_update_admin ON public.documents FOR UPDATE TO authenticated
  USING (app_private.is_company_admin(company_id, auth.uid()))
  WITH CHECK (app_private.is_company_admin(company_id, auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. S4 — storage policies honour per-document access levels
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS vault_select ON storage.objects;
CREATE POLICY vault_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'vault' AND app_private.can_access_vault_object(name, owner, auth.uid()));

DROP POLICY IF EXISTS vault_insert ON storage.objects;
CREATE POLICY vault_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'vault'
    AND split_part(name, '/', 1) ~* '^[0-9a-f-]{36}$'
    AND app_private.has_min_role((split_part(name, '/', 1))::uuid, auth.uid(), 'grant_writer')
    AND app_private.company_has_access((split_part(name, '/', 1))::uuid)
  );

DROP POLICY IF EXISTS vault_update ON storage.objects;
CREATE POLICY vault_update ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'vault'
    AND split_part(name, '/', 1) ~* '^[0-9a-f-]{36}$'
    AND app_private.is_company_admin((split_part(name, '/', 1))::uuid, auth.uid())
  );

DROP POLICY IF EXISTS vault_delete ON storage.objects;
CREATE POLICY vault_delete ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'vault'
    AND split_part(name, '/', 1) ~* '^[0-9a-f-]{36}$'
    AND (
      app_private.is_company_admin((split_part(name, '/', 1))::uuid, auth.uid())
      -- uploader may remove their own object while no documents row references it
      OR (owner = auth.uid() AND NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.storage_path = name))
    )
  );

-- ---------------------------------------------------------------------------
-- 6. Team invites + member directory (profiles RLS hides other users' rows)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.add_company_member(_company_id uuid, _email text, _role public.app_role)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _caller uuid := auth.uid();
  _caller_role public.app_role := app_private.company_role(_company_id, auth.uid());
  _uid uuid;
BEGIN
  IF _caller IS NULL OR app_private.role_rank(_caller_role) < app_private.role_rank('admin') THEN
    RAISE EXCEPTION 'Only an Owner or Admin can add team members' USING ERRCODE = '42501';
  END IF;
  IF _role = 'owner' THEN
    RAISE EXCEPTION 'Ownership cannot be assigned through team membership' USING ERRCODE = '42501';
  END IF;
  IF _role = 'admin' AND _caller_role <> 'owner' THEN
    RAISE EXCEPTION 'Only the Owner can add an Admin' USING ERRCODE = '42501';
  END IF;

  SELECT id INTO _uid FROM auth.users WHERE lower(email) = lower(trim(_email)) LIMIT 1;
  IF _uid IS NULL THEN RETURN 'not_found'; END IF;
  IF EXISTS (SELECT 1 FROM public.companies WHERE id = _company_id AND owner_id = _uid) THEN
    RETURN 'already_owner';
  END IF;

  INSERT INTO public.company_members (company_id, user_id, role, invited_email)
  VALUES (_company_id, _uid, _role, lower(trim(_email)))
  ON CONFLICT (company_id, user_id) DO UPDATE SET role = EXCLUDED.role;
  RETURN 'added';
END; $$;
REVOKE ALL ON FUNCTION public.add_company_member(uuid, text, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_company_member(uuid, text, public.app_role) TO authenticated;

CREATE OR REPLACE FUNCTION public.company_directory(_company_id uuid)
RETURNS TABLE (user_id uuid, display_name text, email text, role public.app_role, member_id uuid, joined_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.owner_id, p.display_name, p.email, 'owner'::public.app_role, NULL::uuid, c.created_at
    FROM public.companies c LEFT JOIN public.profiles p ON p.id = c.owner_id
   WHERE c.id = _company_id AND app_private.is_company_member(_company_id, auth.uid())
  UNION ALL
  SELECT m.user_id, p.display_name, coalesce(p.email, m.invited_email), m.role, m.id, m.created_at
    FROM public.company_members m LEFT JOIN public.profiles p ON p.id = m.user_id
   WHERE m.company_id = _company_id AND app_private.is_company_member(_company_id, auth.uid());
$$;
REVOKE ALL ON FUNCTION public.company_directory(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_directory(uuid) TO authenticated;

-- Effective access for the signed-in user (own plan, inherited via a paid
-- company, or internal staff). Drives the client-side gate; RLS stays the
-- enforcement point.
CREATE OR REPLACE FUNCTION public.my_access()
RETURNS TABLE (plan_tier text, subscription_status text, active boolean, via text, is_platform_admin boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _p record;
  _admin boolean;
  _team boolean;
BEGIN
  IF _uid IS NULL THEN RETURN; END IF;
  SELECT p.plan_tier, p.subscription_status INTO _p FROM public.profiles p WHERE p.id = _uid;
  _admin := app_private.is_platform_admin(_uid);
  _team := EXISTS (
    SELECT 1 FROM public.company_members m JOIN public.companies c ON c.id = m.company_id
     WHERE m.user_id = _uid AND app_private.user_has_active_subscription(c.owner_id));
  RETURN QUERY SELECT
    coalesce(_p.plan_tier, 'none'),
    coalesce(_p.subscription_status, 'inactive'),
    (coalesce(_p.subscription_status, '') IN ('active', 'trialing', 'past_due')) OR _team OR _admin,
    CASE WHEN coalesce(_p.subscription_status, '') IN ('active', 'trialing', 'past_due') THEN 'own'
         WHEN _team THEN 'team' WHEN _admin THEN 'platform_admin' ELSE NULL END,
    _admin;
END; $$;
REVOKE ALL ON FUNCTION public.my_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_access() TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. S3 — cron → edge function authentication (decision D4)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_private.cron_secret (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON app_private.cron_secret FROM PUBLIC, anon, authenticated;
INSERT INTO app_private.cron_secret (id, secret)
VALUES (1, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.verify_cron_secret(_secret text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(length(_secret), 0) >= 32
     AND EXISTS (SELECT 1 FROM app_private.cron_secret WHERE id = 1 AND secret = _secret);
$$;
REVOKE ALL ON FUNCTION public.verify_cron_secret(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_cron_secret(text) TO service_role;

-- Reschedule the four jobs so each call carries the secret (read at run time).
DO $$
DECLARE
  _base text := 'https://cespjhumhcutpqhnkbmk.supabase.co/functions/v1/';
  _jobs text[][] := ARRAY[
    ARRAY['grants-gov-daily-sync',  '0 8 * * *',    'grants-gov-sync'],
    ARRAY['grants-extract-worker',  '*/5 * * * *',  'grants-extract'],
    ARRAY['grants-automatch-worker','*/10 * * * *', 'grants-automatch'],
    ARRAY['deadline-alerts-daily',  '0 13 * * *',   'deadline-alerts']
  ];
  _j text[];
BEGIN
  FOREACH _j SLICE 1 IN ARRAY _jobs LOOP
    PERFORM cron.unschedule(_j[1]) WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = _j[1]);
    PERFORM cron.schedule(_j[1], _j[2], format($cmd$
      SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', (SELECT secret FROM app_private.cron_secret WHERE id = 1)),
        body := '{"trigger":"cron"}'::jsonb
      );
    $cmd$, _base || _j[3]));
  END LOOP;
END $$;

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

-- Hotfix: two tenant-isolation gaps found in the pre-launch security review.
--
-- 1. A company admin (not the owner) could run
--      UPDATE companies SET owner_id = auth.uid()
--    because companies_update_admin allows admins to update every column. The
--    admin became owner and the real owner lost all access. Owner and id are now
--    fixed for end-user requests; service-role maintenance is unaffected.
--
-- 2. Vault access looked up documents by storage_path alone, then authorised
--    against that row's company. A member of company A could insert a documents
--    row pointing at company B's file path and read B's file. Paths are always
--    '<company_id>/<document_id>/<file name>', so:
--      - new or changed documents rows from end users must use their own
--        company's folder (existing rows are not touched or re-validated);
--      - vault access only honours a documents row whose company matches the
--        folder the file is in.
--
-- No data is changed.
-- ROLLBACK:
--   DROP TRIGGER IF EXISTS trg_companies_identity_guard ON public.companies;
--   DROP TRIGGER IF EXISTS trg_documents_path_guard ON public.documents;
--   DROP FUNCTION IF EXISTS app_private.guard_company_identity();
--   DROP FUNCTION IF EXISTS app_private.guard_document_path();
--   and re-run can_access_vault_object from 20261207120000_phase0_security_hardening.sql.

CREATE OR REPLACE FUNCTION app_private.guard_company_identity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon')
     AND (NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.id IS DISTINCT FROM OLD.id) THEN
    RAISE EXCEPTION 'A company''s owner cannot be changed here.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION app_private.guard_company_identity() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_companies_identity_guard ON public.companies;
CREATE TRIGGER trg_companies_identity_guard BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION app_private.guard_company_identity();

CREATE OR REPLACE FUNCTION app_private.guard_document_path()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon')
     AND NEW.storage_path IS NOT NULL
     AND lower(split_part(NEW.storage_path, '/', 1)) IS DISTINCT FROM NEW.company_id::text THEN
    RAISE EXCEPTION 'Document files must be stored in their own company''s folder.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION app_private.guard_document_path() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_documents_path_guard ON public.documents;
CREATE TRIGGER trg_documents_path_guard BEFORE INSERT OR UPDATE OF storage_path, company_id ON public.documents
  FOR EACH ROW EXECUTE FUNCTION app_private.guard_document_path();

CREATE OR REPLACE FUNCTION app_private.can_access_vault_object(_name text, _owner uuid, _user_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _doc_id uuid;
  _company text := lower(split_part(_name, '/', 1));
BEGIN
  IF _company !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN false; END IF;
  -- Only a documents row in the same company as the file's folder decides access.
  SELECT id INTO _doc_id FROM public.documents
   WHERE storage_path = _name AND company_id = _company::uuid
   ORDER BY created_at LIMIT 1;
  IF _doc_id IS NOT NULL THEN
    RETURN app_private.can_access_document(_doc_id, _user_id);
  END IF;
  RETURN app_private.is_company_admin(_company::uuid, _user_id)
      OR (_owner IS NOT NULL AND _owner = _user_id AND app_private.is_company_member(_company::uuid, _user_id));
END; $$;
REVOKE ALL ON FUNCTION app_private.can_access_vault_object(text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.can_access_vault_object(text, uuid, uuid) TO authenticated, service_role;
