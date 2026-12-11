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
