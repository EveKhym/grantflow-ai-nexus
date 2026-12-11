-- Final pricing: Agency allows 10 organization profiles (was unlimited); Team Plus stays at 3, Individual at 1.
SET client_min_messages = warning;
SELECT tests.assert((SELECT max_organizations FROM public.plan_limits WHERE plan_tier = 'agency') = 10, 'agency default is 10 organizations');
SELECT tests.assert((SELECT max_organizations FROM public.plan_limits WHERE plan_tier = 'team') = 3, 'team plus stays at 3');
SELECT tests.assert((SELECT max_organizations FROM public.plan_limits WHERE plan_tier = 'founder') IS NULL, 'founder stays unlimited');

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('00000000-0000-0000-0000-000000160a01', 'agency160@example.com', now());
INSERT INTO public.profiles (id, email) VALUES ('00000000-0000-0000-0000-000000160a01', 'agency160@example.com') ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET plan_tier = 'agency', subscription_status = 'active' WHERE id = '00000000-0000-0000-0000-000000160a01';

SELECT tests.login('00000000-0000-0000-0000-000000160a01');
DO $$ BEGIN
  FOR i IN 1..10 LOOP
    INSERT INTO public.companies (owner_id, name) VALUES ('00000000-0000-0000-0000-000000160a01', 'Client ' || i);
  END LOOP;
  BEGIN INSERT INTO public.companies (owner_id, name) VALUES ('00000000-0000-0000-0000-000000160a01', 'Client 11');
    RAISE EXCEPTION 'ASSERTION FAILED: agency created an 11th organization'; EXCEPTION WHEN raise_exception THEN NULL; END;
END $$;
SELECT tests.logout();
SELECT tests.assert((SELECT count(*) FROM public.companies WHERE owner_id = '00000000-0000-0000-0000-000000160a01') = 10, 'agency owns exactly 10');
