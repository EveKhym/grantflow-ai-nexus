-- Phase 4b: non-federal source categories (PROJECT_REQUIREMENTS §8.4, §8.16 release gate).
--   * ca-grants-portal: California's official grants dataset (state).
--   * curated-corporate / curated-individual: programs curated from providers' official pages and
--     re-confirmed automatically against those pages (record_official_page_check).
--   * Candidate sources registered with honest statuses (blocked / not reviewed / prohibited) so the
--     coverage dashboard shows real coverage and what is pending.
--
-- ROLLBACK:
--   DROP FUNCTION IF EXISTS public.record_official_page_check(uuid, boolean, integer, jsonb);
--   DELETE FROM public.funding_sources WHERE slug IN ('ca-grants-portal','curated-corporate','curated-individual',
--     'curated-foundation','fedex-small-business-grant','hello-alice-grants','grantwatch','candid-foundation-directory','instrumentl');

-- Official-page confirmation for lead-trust sources (D10). Only a passing check confirms a listing;
-- a failing one withdraws the confirmation so the listing falls back to "Verification pending".
CREATE OR REPLACE FUNCTION public.record_official_page_check(_opportunity_id uuid, _ok boolean, _http_status integer DEFAULT NULL,
  _details jsonb DEFAULT '{}'::jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'record_official_page_check is restricted to the service role' USING ERRCODE = '42501';
  END IF;
  UPDATE public.funding_opportunities
     SET last_verified_at = CASE WHEN _ok THEN now() ELSE NULL END,
         verified_by = CASE WHEN _ok THEN 'automated:official-page' ELSE NULL END
   WHERE id = _opportunity_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'opportunity not found' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.opportunity_verification_checks (opportunity_id, check_type, result, http_status, details, checked_by)
  VALUES (_opportunity_id, 'official_page', CASE WHEN _ok THEN 'pass' ELSE 'fail' END, _http_status, coalesce(_details, '{}'::jsonb),
          'automated:official-page');
END;
$$;
REVOKE ALL ON FUNCTION public.record_official_page_check(uuid, boolean, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_official_page_check(uuid, boolean, integer, jsonb) TO service_role;

INSERT INTO public.funding_sources (slug, name, category, access_method, trust_level, homepage_url, endpoint_url, terms_url,
  jurisdiction_states, licensing_status, licensing_notes, licensing_reviewed_at, technical_status, technical_notes,
  ingestion_enabled, schedule, cost_notes)
VALUES
  ('ca-grants-portal', 'California Grants Portal (State of California)', 'state', 'public_dataset', 'official',
   'https://www.grants.ca.gov', 'https://data.ca.gov/dataset/california-grants-portal', 'https://data.ca.gov/dataset/california-grants-portal',
   '{CA}', 'public_domain',
   'Published daily by the California State Library on data.ca.gov; license "Other (Public Domain)". State agencies post their own grants. The published CSV is used; robots.txt disallows the /api/ path, so the datastore API is not used.',
   now(), 'ok', 'CSV download returned HTTP 200 (2,041 rows; 156 active or forecasted) on 2026-12-07.', true, 'daily', 'Free'),
  ('curated-corporate', 'Curated corporate and small-business programs (official pages)', 'corporate', 'official_page', 'lead',
   NULL, NULL, NULL, '{}', 'permitted_by_terms',
   'Facts summarized by Synara from each provider''s public official page, with links back to the original; no page content is republished. Each page is fetched at most once a day and only where robots.txt allows.',
   now(), 'ok', 'Official pages verified reachable on 2026-12-07.', true, 'daily', 'Free'),
  ('curated-individual', 'Curated individual funding programs (official pages)', 'individual', 'official_page', 'lead',
   NULL, NULL, NULL, '{}', 'permitted_by_terms',
   'Same method as curated-corporate: official-page facts with links, robots.txt respected, at most daily checks.',
   now(), 'ok', 'Official pages verified reachable on 2026-12-07.', true, 'daily', 'Free'),
  ('curated-foundation', 'Curated private and community foundation programs (official pages)', 'foundation', 'official_page', 'lead',
   NULL, NULL, NULL, '{}', 'permitted_by_terms',
   'Same method as curated-corporate. No programs curated yet.', now(), 'not_tested', 'Awaiting curation of verified foundation programs.', false, 'daily', 'Free'),
  ('fedex-small-business-grant', 'FedEx Small Business Grant Contest', 'corporate', 'official_page', 'lead',
   'https://www.fedex.com/en-us/small-business/grant-contest.html', NULL, NULL, '{}', 'not_reviewed', NULL, NULL,
   'blocked', 'Official page returns an access-denied page to automated requests (2026-12-07). Manual curation only.', false, 'manual', 'Free'),
  ('hello-alice-grants', 'Hello Alice grant listings', 'corporate', 'official_page', 'lead',
   'https://www.helloalice.com/grants', NULL, NULL, '{}', 'not_reviewed', 'Terms of use not yet reviewed for automated access or redistribution.', NULL,
   'blocked', 'Returned HTTP 429 (rate limited) to automated requests on 2026-12-07.', false, 'manual', 'Free'),
  ('grantwatch', 'GrantWatch (commercial database)', 'commercial_database', 'licensed_database', 'lead',
   'https://www.grantwatch.com', NULL, NULL, '{}', 'not_reviewed',
   'Commercial database. No license held; subscriber access does not grant redistribution rights. Not ingested (founder checklist C5).', NULL,
   'not_tested', NULL, false, 'manual', 'Paid subscription; not purchased'),
  ('candid-foundation-directory', 'Candid Foundation Directory (commercial database)', 'commercial_database', 'licensed_database', 'lead',
   'https://candid.org', NULL, NULL, '{}', 'not_reviewed',
   'Commercial API requires a paid license that allows redistribution. Not ingested (founder checklist C5, D).', NULL,
   'requires_credentials', NULL, false, 'manual', 'Paid subscription; not purchased'),
  ('instrumentl', 'Instrumentl (commercial database)', 'commercial_database', 'licensed_database', 'lead',
   'https://www.instrumentl.com', NULL, NULL, '{}', 'not_reviewed',
   'Commercial platform; no public API or redistribution license known. Not ingested (founder checklist C5).', NULL,
   'not_tested', NULL, false, 'manual', 'Paid subscription; not purchased')
ON CONFLICT (slug) DO NOTHING;
