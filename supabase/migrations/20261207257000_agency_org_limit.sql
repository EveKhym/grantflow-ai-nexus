-- Final pricing (founder, 11 Dec 2026): Agency includes up to 10 organization profiles instead of unlimited.
-- Only the default row is changed; a limit a platform admin has already set by hand is left alone.
-- Existing Agency subscribers who already own more than 10 organizations keep them all: the limit only blocks
-- creating new ones (enforce_company_limit runs on INSERT).
-- ROLLBACK: UPDATE public.plan_limits SET max_organizations = NULL WHERE plan_tier = 'agency' AND max_organizations = 10;
UPDATE public.plan_limits
   SET max_organizations = 10, updated_at = now()
 WHERE plan_tier = 'agency' AND max_organizations IS NULL;
