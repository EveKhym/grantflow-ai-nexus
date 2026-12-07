ALTER TABLE public.companies
  ADD COLUMN profile_data jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.companies.profile_data IS 'Source-backed business profile assistant draft: services, classification recommendations, opportunity targets, sources, and founder-confirmation checklist.';