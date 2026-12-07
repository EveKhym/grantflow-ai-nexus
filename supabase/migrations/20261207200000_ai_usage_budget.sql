-- AI cost controls (PROJECT_REQUIREMENTS §9.5): every AI call is recorded, and edge functions check per-organization and
-- platform-wide daily budgets (via claim_ai_budget) before calling the AI gateway.
--
-- ROLLBACK: DROP FUNCTION IF EXISTS public.claim_ai_budget(uuid, uuid, text, integer, integer, integer); DROP TABLE IF EXISTS public.ai_usage_events;

CREATE TABLE IF NOT EXISTS public.ai_usage_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  feature text NOT NULL CHECK (feature IN ('profile_assistant','matching','application_prep','extraction','briefing','other')),
  units integer NOT NULL DEFAULT 1 CHECK (units > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_events_company_idx ON public.ai_usage_events (company_id, feature, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_usage_events_created_idx ON public.ai_usage_events (created_at DESC);
ALTER TABLE public.ai_usage_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_usage_events FROM anon, authenticated;
GRANT SELECT ON public.ai_usage_events TO authenticated;
GRANT ALL ON public.ai_usage_events TO service_role;
DROP POLICY IF EXISTS ai_usage_events_read ON public.ai_usage_events;
CREATE POLICY ai_usage_events_read ON public.ai_usage_events FOR SELECT TO authenticated
  USING (app_private.is_company_member(company_id, auth.uid()) OR app_private.is_platform_admin(auth.uid()));

-- Atomically checks both daily budgets and records the usage. Returns false (and records nothing) when over budget.
CREATE OR REPLACE FUNCTION public.claim_ai_budget(_company_id uuid, _user_id uuid, _feature text, _units integer DEFAULT 1,
  _company_daily_limit integer DEFAULT 20, _global_daily_limit integer DEFAULT 1000)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'claim_ai_budget is restricted to the service role' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ai_budget'));
  IF (SELECT coalesce(sum(units), 0) FROM public.ai_usage_events WHERE created_at > now() - interval '24 hours') + _units > _global_daily_limit THEN
    RETURN false;
  END IF;
  IF _company_id IS NOT NULL AND (SELECT coalesce(sum(units), 0) FROM public.ai_usage_events
      WHERE company_id = _company_id AND feature = _feature AND created_at > now() - interval '24 hours') + _units > _company_daily_limit THEN
    RETURN false;
  END IF;
  INSERT INTO public.ai_usage_events (company_id, user_id, feature, units) VALUES (_company_id, _user_id, _feature, _units);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_ai_budget(uuid, uuid, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_ai_budget(uuid, uuid, text, integer, integer, integer) TO service_role;
