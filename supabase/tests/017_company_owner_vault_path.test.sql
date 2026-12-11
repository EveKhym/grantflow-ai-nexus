-- Hotfix: an admin cannot take ownership of a company, and a member of one
-- company cannot reach another company's vault file through a forged documents row.
BEGIN;
SET client_min_messages = warning;
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-00000000d101', 'own-a@example.invalid', now()),
  ('00000000-0000-0000-0000-00000000d102', 'adm-a@example.invalid', now()),
  ('00000000-0000-0000-0000-00000000d103', 'wri-a@example.invalid', now()),
  ('00000000-0000-0000-0000-00000000d104', 'own-b@example.invalid', now())
  ON CONFLICT DO NOTHING;
INSERT INTO public.profiles (id, plan_tier, subscription_status) VALUES
  ('00000000-0000-0000-0000-00000000d101', 'team', 'active')
  ON CONFLICT (id) DO UPDATE SET plan_tier = EXCLUDED.plan_tier, subscription_status = EXCLUDED.subscription_status;
INSERT INTO public.companies (id, owner_id, name) VALUES
  ('d1d1d1d1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000d101', 'Owner Co A'),
  ('d2d2d2d2-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000d104', 'Owner Co B');
INSERT INTO public.company_members (company_id, user_id, role) VALUES
  ('d1d1d1d1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000d102', 'admin'),
  ('d1d1d1d1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000d103', 'grant_writer')
  ON CONFLICT DO NOTHING;
-- A file in company B's folder with no documents row (e.g. left by a failed upload).
INSERT INTO storage.buckets (id, name) VALUES ('vault', 'vault') ON CONFLICT DO NOTHING;
INSERT INTO storage.objects (bucket_id, name, owner) VALUES
  ('vault', 'd2d2d2d2-0000-0000-0000-000000000001/d2d2d2d2-0000-0000-0000-0000000000f1/tax.pdf', '00000000-0000-0000-0000-00000000d104');
-- A legacy forged row inserted directly (bypassing the new guard) must still be ignored.
INSERT INTO public.documents (id, company_id, uploaded_by, file_name, storage_path, access_level) VALUES
  ('d1d1d1d1-0000-0000-0000-0000000000f9', 'd1d1d1d1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000d103',
   'tax.pdf', 'd2d2d2d2-0000-0000-0000-000000000001/d2d2d2d2-0000-0000-0000-0000000000f1/tax.pdf', 'team_view');
DO $$
DECLARE ok boolean; n int;
BEGIN
  -- 1. Admin cannot make themselves (or anyone) owner.
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d102","role":"authenticated"}', true);
  BEGIN
    UPDATE public.companies SET owner_id = '00000000-0000-0000-0000-00000000d102' WHERE id = 'd1d1d1d1-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'FAIL: admin took ownership';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%owner cannot be changed%' THEN RAISE; END IF;
  END;
  -- Admin can still edit ordinary fields.
  UPDATE public.companies SET name = 'Owner Co A (renamed)' WHERE id = 'd1d1d1d1-0000-0000-0000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: admin could not rename the company'; END IF;
  -- The owner cannot hand the company to someone else either.
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d101","role":"authenticated"}', true);
  BEGIN
    UPDATE public.companies SET owner_id = '00000000-0000-0000-0000-00000000d104' WHERE id = 'd1d1d1d1-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'FAIL: owner moved company into another account';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%owner cannot be changed%' THEN RAISE; END IF;
  END;

  -- 2. A grant writer in A cannot create a documents row pointing into B's folder.
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000d103","role":"authenticated"}', true);
  BEGIN
    INSERT INTO public.documents (company_id, uploaded_by, file_name, storage_path, access_level, file_size) VALUES
      ('d1d1d1d1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000d103', 'x.pdf',
       'd2d2d2d2-0000-0000-0000-000000000001/d2d2d2d2-0000-0000-0000-0000000000f2/x.pdf', 'team_view', 1000);
    RAISE EXCEPTION 'FAIL: forged cross-company path accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%own company''s folder%' THEN RAISE; END IF;
  END;
  -- ...nor repoint an existing row of their own.
  BEGIN
    UPDATE public.documents SET storage_path = 'd2d2d2d2-0000-0000-0000-000000000001/zz/x.pdf'
     WHERE id = 'd1d1d1d1-0000-0000-0000-0000000000f9';
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN RAISE EXCEPTION 'FAIL: path repointed into another company'; END IF;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF;
  END;
  -- Own-folder uploads still work.
  INSERT INTO public.documents (company_id, uploaded_by, file_name, storage_path, access_level, file_size) VALUES
    ('d1d1d1d1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000d103', 'ok.pdf',
     'd1d1d1d1-0000-0000-0000-000000000001/d1d1d1d1-0000-0000-0000-0000000000f3/ok.pdf', 'team_view', 1000);

  -- 3. The forged legacy row does not open B's file to A's members.
  ok := app_private.can_access_vault_object('d2d2d2d2-0000-0000-0000-000000000001/d2d2d2d2-0000-0000-0000-0000000000f1/tax.pdf',
        '00000000-0000-0000-0000-00000000d104', '00000000-0000-0000-0000-00000000d103');
  IF ok THEN RAISE EXCEPTION 'FAIL: forged documents row opened another company''s file'; END IF;
  -- B's owner still can.
  ok := app_private.can_access_vault_object('d2d2d2d2-0000-0000-0000-000000000001/d2d2d2d2-0000-0000-0000-0000000000f1/tax.pdf',
        '00000000-0000-0000-0000-00000000d104', '00000000-0000-0000-0000-00000000d104');
  IF NOT ok THEN RAISE EXCEPTION 'FAIL: owner lost access to own file'; END IF;
END $$;
ROLLBACK;
