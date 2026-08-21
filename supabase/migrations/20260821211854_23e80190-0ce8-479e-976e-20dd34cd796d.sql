-- 1. Subscription fields on profiles (billing state owned by GoHighLevel)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS plan_tier text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS subscription_status text NOT NULL DEFAULT 'inactive',
  ADD COLUMN IF NOT EXISTS subscription_updated_at timestamptz;

-- 2. Required niche/focus on companies
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS niche text;

-- 3. Platform (internal team) admins
CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.platform_admins TO authenticated;
GRANT ALL ON public.platform_admins TO service_role;
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_admins_select_self ON public.platform_admins;
CREATE POLICY platform_admins_select_self ON public.platform_admins
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION app_private.is_platform_admin(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app_private AS $$
  SELECT EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = _user_id);
$$;

-- 4. Platform admins can read all orgs / grants / profiles for the accountability dashboard
DROP POLICY IF EXISTS companies_select_platform_admin ON public.companies;
CREATE POLICY companies_select_platform_admin ON public.companies
  FOR SELECT TO authenticated USING (app_private.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS grants_select_platform_admin ON public.grants;
CREATE POLICY grants_select_platform_admin ON public.grants
  FOR SELECT TO authenticated USING (app_private.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS profiles_select_platform_admin ON public.profiles;
CREATE POLICY profiles_select_platform_admin ON public.profiles
  FOR SELECT TO authenticated USING (app_private.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS opp_matches_select_platform_admin ON public.opportunity_matches;
CREATE POLICY opp_matches_select_platform_admin ON public.opportunity_matches
  FOR SELECT TO authenticated USING (app_private.is_platform_admin(auth.uid()));