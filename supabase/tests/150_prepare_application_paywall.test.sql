-- prepare_application is refused for an organization without an active plan and
-- still works once the plan is active.
BEGIN;
SET client_min_messages = warning;
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('00000000-0000-0000-0000-000000015001', 'lapsed@example.invalid', now()) ON CONFLICT DO NOTHING;
INSERT INTO public.profiles (id, plan_tier, subscription_status) VALUES ('00000000-0000-0000-0000-000000015001', 'individual', 'canceled')
  ON CONFLICT (id) DO UPDATE SET plan_tier = EXCLUDED.plan_tier, subscription_status = EXCLUDED.subscription_status;
INSERT INTO public.companies (id, owner_id, name) VALUES ('15015015-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000015001', 'Lapsed Co');
INSERT INTO public.grants (id, company_id, created_by, name) VALUES
  ('15015015-0000-0000-0000-0000000000a1', '15015015-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000015001', 'Lapsed grant');
DO $$
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000015001","role":"authenticated"}', true);
  BEGIN
    PERFORM public.prepare_application('15015015-0000-0000-0000-0000000000a1');
    RAISE EXCEPTION 'FAIL: lapsed organization prepared an application';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%active plan%' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE public.profiles SET subscription_status = 'active' WHERE id = '00000000-0000-0000-0000-000000015001';
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000015001","role":"authenticated"}', true);
  PERFORM public.prepare_application('15015015-0000-0000-0000-0000000000a1');
END $$;
ROLLBACK;
