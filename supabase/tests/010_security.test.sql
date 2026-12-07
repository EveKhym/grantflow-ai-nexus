-- Phase 0 security regression tests. Runs inside one transaction (rolled back).
-- Fixture:
--   alice  — paid (team plan), owns company A
--   bob    — unpaid, owns company B (created before enforcement, as in production)
--   vic    — viewer in A;  wes — grant_writer in A;  ada — admin in A
--   eve    — signed up, unverified email
SET client_min_messages = warning;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'alice@example.com', now()),
  ('00000000-0000-0000-0000-00000000000b', 'bob@example.com',   now()),
  ('00000000-0000-0000-0000-0000000000c1', 'vic@example.com',   now()),
  ('00000000-0000-0000-0000-0000000000c2', 'wes@example.com',   now()),
  ('00000000-0000-0000-0000-0000000000c3', 'ada@example.com',   now()),
  ('00000000-0000-0000-0000-0000000000e0', 'eve@example.com',   NULL);

UPDATE public.profiles SET plan_tier = 'team', subscription_status = 'active'
 WHERE id = '00000000-0000-0000-0000-00000000000a';

INSERT INTO public.companies (id, owner_id, name) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Company A'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'Company B');
INSERT INTO public.company_members (company_id, user_id, role) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'viewer'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c2', 'grant_writer'),
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c3', 'admin');
INSERT INTO public.grants (id, company_id, created_by, name) VALUES
  ('aaaaaaaa-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Grant A'),
  ('bbbbbbbb-0000-0000-0000-0000000000b1', 'bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'Grant B');
INSERT INTO storage.buckets (id, name) VALUES ('vault', 'vault') ON CONFLICT DO NOTHING;
INSERT INTO public.documents (id, company_id, uploaded_by, file_name, storage_path, access_level) VALUES
  ('aaaaaaaa-0000-0000-0000-0000000000d1', 'aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a',
   'ein.pdf', 'aaaaaaaa-0000-0000-0000-000000000001/aaaaaaaa-0000-0000-0000-0000000000d1/ein.pdf', 'owner_only'),
  ('aaaaaaaa-0000-0000-0000-0000000000d2', 'aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a',
   'program.pdf', 'aaaaaaaa-0000-0000-0000-000000000001/aaaaaaaa-0000-0000-0000-0000000000d2/program.pdf', 'team_view');
INSERT INTO storage.objects (bucket_id, name, owner) VALUES
  ('vault', 'aaaaaaaa-0000-0000-0000-000000000001/aaaaaaaa-0000-0000-0000-0000000000d1/ein.pdf', '00000000-0000-0000-0000-00000000000a'),
  ('vault', 'aaaaaaaa-0000-0000-0000-000000000001/aaaaaaaa-0000-0000-0000-0000000000d2/program.pdf', '00000000-0000-0000-0000-00000000000a');

-- S1: a user cannot grant themselves a subscription -------------------------
SELECT tests.login('00000000-0000-0000-0000-00000000000b');
DO $$ BEGIN
  BEGIN
    UPDATE public.profiles SET subscription_status = 'active', plan_tier = 'agency'
     WHERE id = '00000000-0000-0000-0000-00000000000b';
    RAISE EXCEPTION 'ASSERTION FAILED: S1 billing self-update was allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
-- …but may still edit their display name
UPDATE public.profiles SET display_name = 'Bobby' WHERE id = '00000000-0000-0000-0000-00000000000b';
SELECT tests.logout();
SELECT tests.assert((SELECT subscription_status FROM public.profiles WHERE id = '00000000-0000-0000-0000-00000000000b') = 'inactive', 'S1 status unchanged');
SELECT tests.assert((SELECT display_name FROM public.profiles WHERE id = '00000000-0000-0000-0000-00000000000b') = 'Bobby', 'S1 display_name editable');

-- Tenant isolation baseline ---------------------------------------------------
SELECT tests.login('00000000-0000-0000-0000-00000000000b');
SELECT tests.assert((SELECT count(*) FROM public.grants WHERE company_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 0, 'bob cannot read company A grants');
SELECT tests.assert((SELECT count(*) FROM public.companies WHERE id = 'aaaaaaaa-0000-0000-0000-000000000001') = 0, 'bob cannot read company A');
SELECT tests.assert((SELECT count(*) FROM storage.objects) = 0, 'bob cannot list company A vault objects');
SELECT tests.assert((SELECT count(*) FROM public.company_directory('aaaaaaaa-0000-0000-0000-000000000001')) = 0, 'bob cannot read company A directory');

-- S5: unpaid owner can read own data but cannot write ------------------------
SELECT tests.assert((SELECT count(*) FROM public.grants WHERE company_id = 'bbbbbbbb-0000-0000-0000-000000000001') = 1, 'unpaid owner can still read own grants');
DO $$ BEGIN
  BEGIN
    INSERT INTO public.grants (company_id, created_by, name)
    VALUES ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'Sneaky');
    RAISE EXCEPTION 'ASSERTION FAILED: S5 unpaid insert allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.companies (owner_id, name) VALUES ('00000000-0000-0000-0000-00000000000b', 'Another');
    RAISE EXCEPTION 'ASSERTION FAILED: S5 unpaid company creation allowed';
  EXCEPTION WHEN OTHERS THEN  -- RLS (42501) or plan-limit trigger (P0001), both are a block
    IF SQLERRM LIKE 'ASSERTION FAILED%' THEN RAISE; END IF;
  END;
END $$;
SELECT tests.logout();

-- S4: viewer sees team_view object, not owner_only ---------------------------
SELECT tests.login('00000000-0000-0000-0000-0000000000c1');
SELECT tests.assert((SELECT count(*) FROM storage.objects WHERE bucket_id = 'vault') = 1, 'S4 viewer sees exactly one vault object');
SELECT tests.assert(NOT EXISTS (SELECT 1 FROM storage.objects WHERE name LIKE '%ein.pdf'), 'S4 viewer cannot see owner_only object');
SELECT tests.assert((SELECT count(*) FROM public.documents) = 1, 'viewer sees only permitted document rows');

-- S6: viewer is read-only ------------------------------------------------------
UPDATE public.grants SET name = 'hacked' WHERE id = 'aaaaaaaa-0000-0000-0000-0000000000a1';
DO $$ BEGIN
  BEGIN
    INSERT INTO public.tasks (company_id, created_by, title)
    VALUES ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 't');
    RAISE EXCEPTION 'ASSERTION FAILED: S6 viewer created task';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, owner)
    VALUES ('vault', 'aaaaaaaa-0000-0000-0000-000000000001/x/y.pdf', '00000000-0000-0000-0000-0000000000c1');
    RAISE EXCEPTION 'ASSERTION FAILED: S6 viewer uploaded to vault';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT tests.logout();
SELECT tests.assert((SELECT name FROM public.grants WHERE id = 'aaaaaaaa-0000-0000-0000-0000000000a1') = 'Grant A', 'S6 viewer update had no effect');

-- Writer (inherits alice's paid plan, decision D3) can work ------------------
SELECT tests.login('00000000-0000-0000-0000-0000000000c2');
INSERT INTO public.grants (company_id, created_by, name)
VALUES ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c2', 'Writer grant');
UPDATE public.grants SET notes = 'drafting' WHERE id = 'aaaaaaaa-0000-0000-0000-0000000000a1';
INSERT INTO storage.objects (bucket_id, name, owner)
VALUES ('vault', 'aaaaaaaa-0000-0000-0000-000000000001/aaaaaaaa-0000-0000-0000-0000000000d9/new.pdf', '00000000-0000-0000-0000-0000000000c2');
SELECT tests.assert(EXISTS (SELECT 1 FROM storage.objects WHERE name LIKE '%new.pdf'), 'uploader sees own in-flight object');
DELETE FROM storage.objects WHERE name LIKE '%new.pdf';  -- cleanup of failed upload allowed
SELECT tests.assert((SELECT a.active AND a.via = 'team' FROM public.my_access() a), 'writer has team-inherited access');
SELECT tests.logout();
SELECT tests.assert((SELECT notes FROM public.grants WHERE id = 'aaaaaaaa-0000-0000-0000-0000000000a1') = 'drafting', 'writer update applied');
SELECT tests.assert(NOT EXISTS (SELECT 1 FROM storage.objects WHERE name LIKE '%new.pdf'), 'uploader removed orphan object');

-- S6: admin cannot mint owners or admins; owner can add admin ---------------
SELECT tests.login('00000000-0000-0000-0000-0000000000c3');
DO $$ BEGIN
  BEGIN
    INSERT INTO public.company_members (company_id, user_id, role)
    VALUES ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'owner');
    RAISE EXCEPTION 'ASSERTION FAILED: admin added an owner';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.add_company_member('aaaaaaaa-0000-0000-0000-000000000001', 'bob@example.com', 'admin');
    RAISE EXCEPTION 'ASSERTION FAILED: admin added an admin';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
-- Team invite now works (was broken by profiles RLS)
SELECT tests.assert(public.add_company_member('aaaaaaaa-0000-0000-0000-000000000001', 'BOB@example.com', 'reviewer') = 'added', 'admin invites existing user');
SELECT tests.assert(public.add_company_member('aaaaaaaa-0000-0000-0000-000000000001', 'nobody@example.com', 'viewer') = 'not_found', 'invite of unknown email');
SELECT tests.assert((SELECT count(*) FROM public.company_directory('aaaaaaaa-0000-0000-0000-000000000001')) = 5, 'directory lists owner + 4 members');
SELECT tests.assert((SELECT email FROM public.company_directory('aaaaaaaa-0000-0000-0000-000000000001') WHERE role = 'owner') = 'alice@example.com', 'directory shows owner email');
DO $$ BEGIN
  BEGIN
    UPDATE public.company_members SET role = 'admin' WHERE user_id = '00000000-0000-0000-0000-0000000000c1';
    RAISE EXCEPTION 'ASSERTION FAILED: admin promoted a member to admin';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT tests.logout();
SELECT tests.assert((SELECT role FROM public.company_members WHERE user_id = '00000000-0000-0000-0000-0000000000c1') = 'viewer', 'admin cannot promote to admin');

SELECT tests.login('00000000-0000-0000-0000-00000000000a');
SELECT tests.assert(public.add_company_member('aaaaaaaa-0000-0000-0000-000000000001', 'vic@example.com', 'admin') = 'added', 'owner can promote to admin');
-- Plan limit: team plan = 3 companies (alice owns 1)
INSERT INTO public.companies (owner_id, name) VALUES ('00000000-0000-0000-0000-00000000000a', 'A2'), ('00000000-0000-0000-0000-00000000000a', 'A3');
DO $$ BEGIN
  BEGIN
    INSERT INTO public.companies (owner_id, name) VALUES ('00000000-0000-0000-0000-00000000000a', 'A4');
    RAISE EXCEPTION 'ASSERTION FAILED: plan limit not enforced';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'ASSERTION FAILED%' THEN RAISE; END IF;
  END;
END $$;
SELECT tests.logout();

-- S7: billing entry point ------------------------------------------------------
SET ROLE service_role;
SELECT tests.assert(public.apply_billing_event('ghl', 'k1', 'paid', 'Eve@Example.com', 'individual', 'active') = 'pending', 'unverified email stays pending');
SELECT tests.assert(public.apply_billing_event('ghl', 'k1', 'paid', 'eve@example.com', 'individual', 'active') = 'duplicate', 'replay rejected');
SELECT tests.assert(public.apply_billing_event('ghl', 'k2', 'paid', 'b_b@example.com', 'agency', 'active') = 'pending', 'no LIKE-wildcard matching');
SELECT tests.assert(public.apply_billing_event('ghl', 'k3', 'paid', 'bob@example.com', 'individual', 'active') = 'applied', 'verified email applied');
RESET ROLE;
SELECT tests.assert((SELECT subscription_status FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000e0') = 'inactive', 'eve not activated before verification');
UPDATE auth.users SET email_confirmed_at = now() WHERE id = '00000000-0000-0000-0000-0000000000e0';
SELECT tests.assert((SELECT subscription_status FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000e0') = 'active', 'eve activated on verification');
SELECT tests.assert(NOT EXISTS (SELECT 1 FROM public.pending_subscriptions WHERE email = 'eve@example.com'), 'pending consumed');

SELECT tests.login('00000000-0000-0000-0000-00000000000b');
DO $$ BEGIN
  BEGIN
    PERFORM public.apply_billing_event('ghl', 'x', 'paid', 'bob@example.com', 'agency', 'active');
    RAISE EXCEPTION 'ASSERTION FAILED: user called apply_billing_event';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- S3: cron secret is not readable or verifiable by users -----------------------
DO $$ BEGIN
  BEGIN
    PERFORM public.verify_cron_secret('x');
    RAISE EXCEPTION 'ASSERTION FAILED: user called verify_cron_secret';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM app_private.cron_secret;
    RAISE EXCEPTION 'ASSERTION FAILED: user read cron secret';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT tests.logout();
SELECT tests.assert(public.verify_cron_secret((SELECT secret FROM app_private.cron_secret)), 'correct secret verifies');
SELECT tests.assert(NOT public.verify_cron_secret('wrong-secret-wrong-secret-wrong-secret'), 'wrong secret rejected');
SELECT tests.assert((SELECT count(*) FROM cron.job WHERE command LIKE '%x-cron-secret%') >= 4, 'the original four HTTP cron jobs send the secret');
SELECT tests.assert(NOT EXISTS (SELECT 1 FROM cron.job WHERE command LIKE '%net.http_post%' AND command NOT LIKE '%x-cron-secret%'),
  'every HTTP cron job sends the secret');
