-- prepare_application checked the caller's role but not that the organization
-- has an active plan, unlike every other subscriber action. Move the existing
-- function into app_private unchanged and put a public wrapper in front of it
-- that checks access first. Same signature, so the app needs no change.
--
-- ROLLBACK:
--   DROP FUNCTION public.prepare_application(uuid);
--   ALTER FUNCTION app_private.prepare_application_core(uuid) SET SCHEMA public;
--   ALTER FUNCTION public.prepare_application_core(uuid) RENAME TO prepare_application;
--   GRANT EXECUTE ON FUNCTION public.prepare_application(uuid) TO authenticated;
ALTER FUNCTION public.prepare_application(uuid) RENAME TO prepare_application_core;
ALTER FUNCTION public.prepare_application_core(uuid) SET SCHEMA app_private;
REVOKE ALL ON FUNCTION app_private.prepare_application_core(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.prepare_application(_grant_id uuid)
RETURNS public.grants
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _company uuid;
BEGIN
  SELECT company_id INTO _company FROM public.grants WHERE id = _grant_id;
  IF _company IS NOT NULL AND NOT app_private.company_has_access(_company) THEN
    RAISE EXCEPTION 'An active plan is needed to prepare applications.' USING ERRCODE = '42501';
  END IF;
  RETURN app_private.prepare_application_core(_grant_id);
END; $$;
REVOKE ALL ON FUNCTION public.prepare_application(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prepare_application(uuid) TO authenticated;
