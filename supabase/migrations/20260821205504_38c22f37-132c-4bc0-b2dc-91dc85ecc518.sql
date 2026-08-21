CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
REVOKE ALL ON SCHEMA app_private FROM anon;
GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.company_role(_company_id uuid, _user_id uuid)
RETURNS public.app_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.companies WHERE id = _company_id AND owner_id = _user_id)
      THEN 'owner'::public.app_role
    ELSE (SELECT role FROM public.company_members WHERE company_id = _company_id AND user_id = _user_id LIMIT 1)
  END;
$$;

CREATE OR REPLACE FUNCTION app_private.is_company_member(_company_id uuid, _user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.companies WHERE id = _company_id AND owner_id = _user_id
    UNION
    SELECT 1 FROM public.company_members WHERE company_id = _company_id AND user_id = _user_id
  );
$$;

CREATE OR REPLACE FUNCTION app_private.is_company_admin(_company_id uuid, _user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT app_private.company_role(_company_id, _user_id) IN ('owner','admin');
$$;

CREATE OR REPLACE FUNCTION app_private.can_access_document(_doc_id uuid, _user_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  d RECORD;
  r public.app_role;
BEGIN
  SELECT * INTO d FROM public.documents WHERE id = _doc_id;
  IF d IS NULL THEN RETURN false; END IF;
  r := app_private.company_role(d.company_id, _user_id);
  IF r IS NULL THEN RETURN false; END IF;
  IF d.access_level = 'no_access' AND r <> 'owner' THEN RETURN false; END IF;
  IF d.access_level = 'owner_only' AND r <> 'owner' THEN RETURN false; END IF;
  IF d.access_level = 'admin_only' AND r NOT IN ('owner','admin') THEN RETURN false; END IF;
  IF d.access_level = 'grant_writer' AND r NOT IN ('owner','admin','grant_manager','grant_writer') THEN RETURN false; END IF;
  RETURN true;
END; $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_private TO authenticated, service_role;

DROP POLICY IF EXISTS activity_insert_member ON public.activity_log;
CREATE POLICY activity_insert_member ON public.activity_log FOR INSERT TO authenticated
  WITH CHECK (app_private.is_company_member(company_id, auth.uid()) AND actor_id = auth.uid());
DROP POLICY IF EXISTS activity_select_member ON public.activity_log;
CREATE POLICY activity_select_member ON public.activity_log FOR SELECT TO authenticated
  USING (app_private.is_company_member(company_id, auth.uid()));

DROP POLICY IF EXISTS companies_select_member ON public.companies;
CREATE POLICY companies_select_member ON public.companies FOR SELECT TO authenticated
  USING (app_private.is_company_member(id, auth.uid()));
DROP POLICY IF EXISTS companies_update_admin ON public.companies;
CREATE POLICY companies_update_admin ON public.companies FOR UPDATE TO authenticated
  USING (app_private.is_company_admin(id, auth.uid()));

DROP POLICY IF EXISTS members_delete_admin ON public.company_members;
CREATE POLICY members_delete_admin ON public.company_members FOR DELETE TO authenticated
  USING (app_private.is_company_admin(company_id, auth.uid()));
DROP POLICY IF EXISTS members_insert_admin ON public.company_members;
CREATE POLICY members_insert_admin ON public.company_members FOR INSERT TO authenticated
  WITH CHECK (app_private.is_company_admin(company_id, auth.uid()));
DROP POLICY IF EXISTS members_select_member ON public.company_members;
CREATE POLICY members_select_member ON public.company_members FOR SELECT TO authenticated
  USING (app_private.is_company_member(company_id, auth.uid()));
DROP POLICY IF EXISTS members_update_admin ON public.company_members;
CREATE POLICY members_update_admin ON public.company_members FOR UPDATE TO authenticated
  USING (app_private.is_company_admin(company_id, auth.uid()));

DROP POLICY IF EXISTS docs_delete_admin ON public.documents;
CREATE POLICY docs_delete_admin ON public.documents FOR DELETE TO authenticated
  USING (app_private.is_company_admin(company_id, auth.uid()));
DROP POLICY IF EXISTS docs_insert_member ON public.documents;
CREATE POLICY docs_insert_member ON public.documents FOR INSERT TO authenticated
  WITH CHECK (app_private.is_company_member(company_id, auth.uid()) AND uploaded_by = auth.uid());
DROP POLICY IF EXISTS docs_select_permitted ON public.documents;
CREATE POLICY docs_select_permitted ON public.documents FOR SELECT TO authenticated
  USING (app_private.can_access_document(id, auth.uid()));
DROP POLICY IF EXISTS docs_update_admin ON public.documents;
CREATE POLICY docs_update_admin ON public.documents FOR UPDATE TO authenticated
  USING (app_private.is_company_admin(company_id, auth.uid()));

DROP POLICY IF EXISTS grants_delete_admin ON public.grants;
CREATE POLICY grants_delete_admin ON public.grants FOR DELETE TO authenticated
  USING (app_private.is_company_admin(company_id, auth.uid()));
DROP POLICY IF EXISTS grants_insert_member ON public.grants;
CREATE POLICY grants_insert_member ON public.grants FOR INSERT TO authenticated
  WITH CHECK (app_private.is_company_member(company_id, auth.uid()) AND created_by = auth.uid());
DROP POLICY IF EXISTS grants_select_member ON public.grants;
CREATE POLICY grants_select_member ON public.grants FOR SELECT TO authenticated
  USING (app_private.is_company_member(company_id, auth.uid()));
DROP POLICY IF EXISTS grants_update_member ON public.grants;
CREATE POLICY grants_update_member ON public.grants FOR UPDATE TO authenticated
  USING (app_private.is_company_member(company_id, auth.uid()));

DROP POLICY IF EXISTS notif_select_member ON public.notification_log;
CREATE POLICY notif_select_member ON public.notification_log FOR SELECT TO authenticated
  USING (company_id IS NOT NULL AND app_private.is_company_member(company_id, auth.uid()));

DROP POLICY IF EXISTS opp_matches_select_member ON public.opportunity_matches;
CREATE POLICY opp_matches_select_member ON public.opportunity_matches FOR SELECT TO authenticated
  USING (app_private.is_company_member(company_id, auth.uid()));

DROP POLICY IF EXISTS tasks_delete_admin ON public.tasks;
CREATE POLICY tasks_delete_admin ON public.tasks FOR DELETE TO authenticated
  USING (app_private.is_company_admin(company_id, auth.uid()));
DROP POLICY IF EXISTS tasks_insert_member ON public.tasks;
CREATE POLICY tasks_insert_member ON public.tasks FOR INSERT TO authenticated
  WITH CHECK (app_private.is_company_member(company_id, auth.uid()) AND created_by = auth.uid());
DROP POLICY IF EXISTS tasks_select_member ON public.tasks;
CREATE POLICY tasks_select_member ON public.tasks FOR SELECT TO authenticated
  USING (app_private.is_company_member(company_id, auth.uid()));
DROP POLICY IF EXISTS tasks_update_member ON public.tasks;
CREATE POLICY tasks_update_member ON public.tasks FOR UPDATE TO authenticated
  USING (app_private.is_company_member(company_id, auth.uid()));

DROP POLICY IF EXISTS vault_select ON storage.objects;
CREATE POLICY vault_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'vault' AND app_private.is_company_member(((storage.foldername(name))[1])::uuid, auth.uid()));
DROP POLICY IF EXISTS vault_insert ON storage.objects;
CREATE POLICY vault_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'vault' AND app_private.is_company_member(((storage.foldername(name))[1])::uuid, auth.uid()));
DROP POLICY IF EXISTS vault_update ON storage.objects;
CREATE POLICY vault_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'vault' AND app_private.is_company_admin(((storage.foldername(name))[1])::uuid, auth.uid()));
DROP POLICY IF EXISTS vault_delete ON storage.objects;
CREATE POLICY vault_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'vault' AND app_private.is_company_admin(((storage.foldername(name))[1])::uuid, auth.uid()));

DROP FUNCTION IF EXISTS public.can_access_document(uuid, uuid);
DROP FUNCTION IF EXISTS public.is_company_admin(uuid, uuid);
DROP FUNCTION IF EXISTS public.is_company_member(uuid, uuid);
DROP FUNCTION IF EXISTS public.company_role(uuid, uuid);

DROP POLICY IF EXISTS sync_jobs_select_authenticated ON public.sync_jobs;
REVOKE ALL ON public.sync_jobs FROM authenticated;
REVOKE ALL ON public.sync_jobs FROM anon;
GRANT ALL ON public.sync_jobs TO service_role;

REVOKE ALL ON public.grant_opportunities_raw FROM authenticated;
REVOKE ALL ON public.grant_opportunities_raw FROM anon;
GRANT SELECT (
  id, source, opportunity_id, opportunity_number, title, agency, agency_code,
  description, posted_date, close_date, archive_date, award_floor, award_ceiling,
  eligible_applicant_types, funding_categories, cfda_numbers, opp_status, source_url,
  extracted_funder, eligibility_categories, summary, created_at
) ON public.grant_opportunities_raw TO authenticated;
GRANT ALL ON public.grant_opportunities_raw TO service_role;