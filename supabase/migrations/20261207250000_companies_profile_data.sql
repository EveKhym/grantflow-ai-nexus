-- Mirrors the column Lovable added on main through drizzle/migrations/0000_add_business_profile_review.sql,
-- so this migration chain (and the local test database) matches production. IF NOT EXISTS makes it a no-op
-- where the column already exists.
-- ROLLBACK: nothing to undo here (the column belongs to the Lovable change); do not drop it.
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS profile_data jsonb NOT NULL DEFAULT '{}'::jsonb;
COMMENT ON COLUMN public.companies.profile_data IS 'Source-backed business profile assistant draft: services, classification recommendations, opportunity targets, sources, and founder-confirmation checklist.';
