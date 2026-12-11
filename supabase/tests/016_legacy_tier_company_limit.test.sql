-- Hotfix: an active subscriber with a legacy plan name can add one company profile;
-- a second is refused, and an inactive legacy subscriber gets none.
BEGIN;
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-00000000e101', 'legacy-active@example.invalid'),
  ('00000000-0000-0000-0000-00000000e102', 'legacy-inactive@example.invalid') ON CONFLICT DO NOTHING;
INSERT INTO public.profiles (id, plan_tier, subscription_status) VALUES
  ('00000000-0000-0000-0000-00000000e101', 'pro', 'active'),
  ('00000000-0000-0000-0000-00000000e102', 'pro', 'canceled')
  ON CONFLICT (id) DO UPDATE SET plan_tier = EXCLUDED.plan_tier, subscription_status = EXCLUDED.subscription_status;
DO $$
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000e101","role":"authenticated"}', true);
  INSERT INTO public.companies (owner_id, name) VALUES ('00000000-0000-0000-0000-00000000e101', 'Legacy One');
  BEGIN
    INSERT INTO public.companies (owner_id, name) VALUES ('00000000-0000-0000-0000-00000000e101', 'Legacy Two');
    RAISE EXCEPTION 'FAIL: legacy active subscriber exceeded 1 profile';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%allows 1 company%' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000e102","role":"authenticated"}', true);
  BEGIN
    INSERT INTO public.companies (owner_id, name) VALUES ('00000000-0000-0000-0000-00000000e102', 'Lapsed');
    RAISE EXCEPTION 'FAIL: inactive legacy subscriber created a profile';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF;
  END;
END $$;
ROLLBACK;
