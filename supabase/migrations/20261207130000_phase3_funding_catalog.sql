-- Phase 3: multi-source funding catalog foundation (PROJECT_REQUIREMENTS.md §8, decisions D7–D12).
--
-- Additive only. Existing tables (grant_opportunities_raw, opportunity_matches, grants) are untouched;
-- the legacy Grants.gov staging rows are copied into the new catalog by a backfill at the end.
--
-- ROLLBACK (manual, if ever required):
--   SELECT cron.unschedule('catalog-status-refresh-daily') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'catalog-status-refresh-daily');
--   DROP FUNCTION IF EXISTS public.search_funding_opportunities, public.ingest_funding_opportunity, public.ingest_funding_opportunities, public.close_unseen_source_items,
--     public.record_source_run, public.claim_source_lease, public.record_link_check, public.submit_opportunity_report, public.submit_opportunity_lead CASCADE;
--   DROP TABLE IF EXISTS public.opportunity_leads, public.opportunity_reports, public.opportunity_flags,
--     public.opportunity_verification_checks, public.opportunity_source_records, public.funding_opportunities,
--     public.funding_sources, public.feature_flags CASCADE;
--   DROP FUNCTION IF EXISTS app_private.compute_opportunity_state, app_private.opportunity_before_write,
--     app_private.assess_opportunity_legitimacy, app_private.opportunity_after_write, app_private.refresh_opportunity_statuses,
--     app_private.map_grants_gov_applicant_type, app_private.opportunity_dedupe_key, app_private.recompute_legitimacy_risk,
--     app_private.flags_after_write, app_private.rate_limit_user_submissions, app_private.backfill_catalog_from_grants_gov_raw CASCADE;

-- ---------------------------------------------------------------------------
-- Controlled vocabularies (kept as immutable SQL functions so CHECK constraints and code share them)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.applicant_type_vocab() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY[
    'small_business','for_profit','startup','entrepreneur','nonprofit_501c3','nonprofit_other','faith_based',
    'individual','independent_professional','artist','researcher','student','government_contractor','consultant_agency',
    'state_government','county_government','city_government','special_district','school_district',
    'public_higher_ed','private_higher_ed','tribal_government','tribal_organization','public_housing_authority',
    'unrestricted','other'
  ]::text[]
$$;

CREATE OR REPLACE FUNCTION app_private.us_state_vocab() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD',
    'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX',
    'UT','VT','VA','WA','WV','WI','WY','PR','GU','VI','AS','MP']::text[]
$$;

CREATE OR REPLACE FUNCTION app_private.registration_vocab() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['ein','sam','uei','cage','grants_gov','login_gov','aor','state_business_registration','business_license',
    'professional_license','state_vendor','local_vendor','irs_501c3','wosb','edwosb','mbe','vosb','sdvosb','sdb','sba_8a',
    'hubzone','dbe','era_commons','research_gov']::text[]
$$;

CREATE OR REPLACE FUNCTION app_private.ownership_vocab() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['women_owned','minority_owned','black_owned','hispanic_owned','asian_owned','native_owned','veteran_owned',
    'service_disabled_veteran_owned','lgbtq_owned','disability_owned','rural','low_income_community']::text[]
$$;

-- ---------------------------------------------------------------------------
-- Feature flags (scholarships ships off — D12)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.feature_flags (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,62}$'),
  enabled boolean NOT NULL DEFAULT false,
  description text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.feature_flags FROM anon, authenticated;
GRANT SELECT ON public.feature_flags TO authenticated;
GRANT ALL ON public.feature_flags TO service_role;
DROP POLICY IF EXISTS feature_flags_read ON public.feature_flags;
CREATE POLICY feature_flags_read ON public.feature_flags FOR SELECT TO authenticated USING (true);
INSERT INTO public.feature_flags (key, enabled, description) VALUES
  ('scholarships', false, 'Scholarship module (PROJECT_REQUIREMENTS §8.12). Off until launched.')
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Source registry (§8.3, §8.4, D8)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.funding_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('federal','state','local','tribal','corporate','foundation','nonprofit',
    'individual','commercial_database','web_search','user_submitted','provider_submitted')),
  access_method text NOT NULL CHECK (access_method IN ('official_api','public_dataset','rss','official_page',
    'web_search_api','licensed_database','newsletter','csv_import','user_url','official_pdf','provider_submission')),
  trust_level text NOT NULL DEFAULT 'lead' CHECK (trust_level IN ('official','lead')),
  homepage_url text CHECK (homepage_url IS NULL OR homepage_url ~* '^https?://'),
  endpoint_url text CHECK (endpoint_url IS NULL OR endpoint_url ~* '^https?://'),
  terms_url text CHECK (terms_url IS NULL OR terms_url ~* '^https?://'),
  jurisdiction_states text[] NOT NULL DEFAULT '{}' CHECK (jurisdiction_states <@ app_private.us_state_vocab()),
  licensing_status text NOT NULL DEFAULT 'not_reviewed' CHECK (licensing_status IN ('not_reviewed','public_domain',
    'permitted_by_terms','licensed','restricted','prohibited')),
  licensing_notes text,
  licensing_reviewed_at timestamptz,
  technical_status text NOT NULL DEFAULT 'not_tested' CHECK (technical_status IN ('not_tested','ok','requires_credentials','blocked')),
  technical_notes text,
  required_secret text CHECK (required_secret IS NULL OR required_secret ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  ingestion_enabled boolean NOT NULL DEFAULT false,
  schedule text NOT NULL DEFAULT 'daily' CHECK (schedule IN ('hourly','daily','weekly','manual')),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_cursor jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_run_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  last_run_stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  consecutive_failures integer NOT NULL DEFAULT 0,
  lease_until timestamptz,
  cost_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- D8: automated ingestion only for licensed + technically working sources.
  CONSTRAINT funding_sources_ingestion_gate CHECK (
    NOT ingestion_enabled
    OR (licensing_status IN ('public_domain','permitted_by_terms','licensed') AND technical_status = 'ok')
  )
);
ALTER TABLE public.funding_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.funding_sources FROM anon, authenticated;
-- Subscribers may see which sources exist (transparency, §8.15) but not config, cursors or errors.
GRANT SELECT (id, slug, name, category, access_method, trust_level, homepage_url, jurisdiction_states,
  ingestion_enabled, last_success_at) ON public.funding_sources TO authenticated;
GRANT ALL ON public.funding_sources TO service_role;
DROP POLICY IF EXISTS funding_sources_read ON public.funding_sources;
CREATE POLICY funding_sources_read ON public.funding_sources FOR SELECT TO authenticated USING (true);

-- ---------------------------------------------------------------------------
-- Canonical opportunity catalog (§8.6, §8.7, D7, D9, D11)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.funding_opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(title) BETWEEN 3 AND 500),
  opportunity_number text,
  provider_name text,
  provider_type text NOT NULL DEFAULT 'unknown' CHECK (provider_type IN ('federal_agency','state_agency','local_government',
    'tribal_government','corporation','foundation','nonprofit','association','university','financial_institution','other','unknown')),
  provider_website text CHECK (provider_website IS NULL OR provider_website ~* '^https?://'),
  category text NOT NULL DEFAULT 'grant' CHECK (category IN ('grant','cooperative_agreement','loan','contract',
    'prize_competition','fellowship','scholarship','tax_credit','in_kind','personal_assistance','other')),
  funding_categories text[] NOT NULL DEFAULT '{}',
  cfda_numbers text[] NOT NULL DEFAULT '{}',
  summary text,
  official_source_url text CHECK (official_source_url IS NULL OR official_source_url ~* '^https?://'),
  application_url text CHECK (application_url IS NULL OR application_url ~* '^https?://'),
  application_instructions text,
  submission_method text,
  official_documents jsonb NOT NULL DEFAULT '[]'::jsonb,
  amount_min numeric CHECK (amount_min IS NULL OR amount_min >= 0),
  amount_max numeric CHECK (amount_max IS NULL OR amount_max >= 0),
  total_funding numeric CHECK (total_funding IS NULL OR total_funding >= 0),
  expected_awards integer CHECK (expected_awards IS NULL OR expected_awards >= 0),
  open_date date,
  close_date date,
  close_time time,
  close_timezone text,
  is_rolling boolean NOT NULL DEFAULT false,
  geo_scope text NOT NULL DEFAULT 'unknown' CHECK (geo_scope IN ('national','multi_state','state','county','city',
    'region','tribal','unknown')),
  geo_states text[] NOT NULL DEFAULT '{}' CHECK (geo_states <@ app_private.us_state_vocab()),
  geo_county_fips text[] NOT NULL DEFAULT '{}',
  geo_cities text[] NOT NULL DEFAULT '{}',
  geo_zips text[] NOT NULL DEFAULT '{}',
  geo_notes text,
  applicant_types text[] NOT NULL DEFAULT '{}' CHECK (applicant_types <@ app_private.applicant_type_vocab()),
  eligibility_text text,
  industries text[] NOT NULL DEFAULT '{}',
  naics_codes text[] NOT NULL DEFAULT '{}',
  business_age_requirement text,
  revenue_requirement text,
  employee_requirement text,
  ownership_requirements text[] NOT NULL DEFAULT '{}' CHECK (ownership_requirements <@ app_private.ownership_vocab()),
  certifications_required text[] NOT NULL DEFAULT '{}',
  registrations_required text[] NOT NULL DEFAULT '{}' CHECK (registrations_required <@ app_private.registration_vocab()),
  required_documents text[] NOT NULL DEFAULT '{}',
  application_questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  eligible_expenses text,
  ineligible_expenses text,
  matching_required boolean,
  matching_details text,
  application_fee numeric CHECK (application_fee IS NULL OR application_fee >= 0),
  application_fee_notes text,
  membership_required boolean,
  membership_details text,
  award_restrictions text,
  reporting_requirements text,
  notification_timeline text,
  contact_name text,
  contact_email text,
  contact_phone text,
  faq_url text CHECK (faq_url IS NULL OR faq_url ~* '^https?://'),
  -- D11: per-field 'unknown' | 'not_published' | 'not_applicable'; requirement → {url, section, page}
  field_notes jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(field_notes) = 'object'),
  requirement_citations jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(requirement_citations) = 'object'),
  -- Source-reported lifecycle; verification_status is DERIVED (never written directly — D9).
  source_state text NOT NULL DEFAULT 'unknown' CHECK (source_state IN ('open','forecasted','closed','archived','withdrawn','unknown')),
  verification_status text NOT NULL DEFAULT 'verification_pending' CHECK (verification_status IN ('verified_open','upcoming',
    'rolling','verification_pending','incomplete_information','deadline_changed','closed','expired','withdrawn','unable_to_verify')),
  status_reason text,
  last_verified_at timestamptz,
  verified_by text,
  last_link_check_at timestamptz,
  link_ok boolean,
  link_http_status integer,
  previous_close_date date,
  deadline_changed_at timestamptz,
  completeness_score integer NOT NULL DEFAULT 0 CHECK (completeness_score BETWEEN 0 AND 100),
  completeness_missing text[] NOT NULL DEFAULT '{}',
  legitimacy_risk text NOT NULL DEFAULT 'none' CHECK (legitimacy_risk IN ('none','low','medium','high')),
  dedupe_key text,
  primary_source_id uuid REFERENCES public.funding_sources(id) ON DELETE SET NULL,
  is_sample boolean NOT NULL DEFAULT false,
  search_tsv tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(provider_name, '') || ' ' || coalesce(opportunity_number, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(summary, '') || ' ' || coalesce(eligibility_text, '')), 'C')
  ) STORED,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT funding_opportunities_amount_range CHECK (amount_min IS NULL OR amount_max IS NULL OR amount_min <= amount_max)
);
CREATE UNIQUE INDEX IF NOT EXISTS funding_opportunities_dedupe_key_uidx ON public.funding_opportunities (dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS funding_opportunities_tsv_idx ON public.funding_opportunities USING gin (search_tsv);
CREATE INDEX IF NOT EXISTS funding_opportunities_status_close_idx ON public.funding_opportunities (verification_status, close_date);
CREATE INDEX IF NOT EXISTS funding_opportunities_geo_states_idx ON public.funding_opportunities USING gin (geo_states);
CREATE INDEX IF NOT EXISTS funding_opportunities_applicant_types_idx ON public.funding_opportunities USING gin (applicant_types);
CREATE INDEX IF NOT EXISTS funding_opportunities_industries_idx ON public.funding_opportunities USING gin (industries);

ALTER TABLE public.funding_opportunities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.funding_opportunities FROM anon, authenticated;
GRANT SELECT ON public.funding_opportunities TO authenticated;
GRANT ALL ON public.funding_opportunities TO service_role;
DROP POLICY IF EXISTS funding_opportunities_read ON public.funding_opportunities;
CREATE POLICY funding_opportunities_read ON public.funding_opportunities FOR SELECT TO authenticated USING (true);

-- Provenance: every source that reported an opportunity (dedupe across sources, §8.17 #11)
CREATE TABLE IF NOT EXISTS public.opportunity_source_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES public.funding_opportunities(id) ON DELETE CASCADE,
  source_id uuid NOT NULL REFERENCES public.funding_sources(id) ON DELETE CASCADE,
  external_id text NOT NULL CHECK (length(external_id) BETWEEN 1 AND 300),
  source_url text CHECK (source_url IS NULL OR source_url ~* '^https?://'),
  content_hash text,           -- hash of the latest listing payload
  detail_hash text,            -- hash of the latest detail payload (adapters with a separate detail call)
  detail_fetched_at timestamptz,
  raw jsonb NOT NULL DEFAULT '{}'::jsonb,   -- {"list": ..., "detail": ...} as received from the source
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  last_changed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT opportunity_source_records_source_external_key UNIQUE (source_id, external_id)
);
CREATE INDEX IF NOT EXISTS opportunity_source_records_opp_idx ON public.opportunity_source_records (opportunity_id);
ALTER TABLE public.opportunity_source_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.opportunity_source_records FROM anon, authenticated;
GRANT SELECT (id, opportunity_id, source_id, external_id, source_url, first_seen_at, last_seen_at, last_changed_at)
  ON public.opportunity_source_records TO authenticated;
GRANT ALL ON public.opportunity_source_records TO service_role;
DROP POLICY IF EXISTS opportunity_source_records_read ON public.opportunity_source_records;
CREATE POLICY opportunity_source_records_read ON public.opportunity_source_records FOR SELECT TO authenticated USING (true);

-- Verification evidence (§8.7)
CREATE TABLE IF NOT EXISTS public.opportunity_verification_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES public.funding_opportunities(id) ON DELETE CASCADE,
  check_type text NOT NULL CHECK (check_type IN ('official_api','official_page','link_check','deadline_check',
    'duplicate_check','legitimacy_check','admin_review','pre_preparation_recheck','pre_submission_recheck')),
  result text NOT NULL CHECK (result IN ('pass','fail','warning','error')),
  http_status integer,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  checked_by text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS opportunity_verification_checks_opp_idx ON public.opportunity_verification_checks (opportunity_id, checked_at DESC);
ALTER TABLE public.opportunity_verification_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.opportunity_verification_checks FROM anon, authenticated;
GRANT SELECT ON public.opportunity_verification_checks TO authenticated;
GRANT ALL ON public.opportunity_verification_checks TO service_role;
DROP POLICY IF EXISTS opportunity_verification_checks_read ON public.opportunity_verification_checks;
CREATE POLICY opportunity_verification_checks_read ON public.opportunity_verification_checks FOR SELECT TO authenticated USING (true);

-- Legitimacy flags (§8.8). 'disclosed_application_fee' is informational: legitimate fees are disclosed, not condemned.
CREATE TABLE IF NOT EXISTS public.opportunity_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES public.funding_opportunities(id) ON DELETE CASCADE,
  flag text NOT NULL CHECK (flag IN ('suspicious_provider','government_impersonation','guaranteed_award',
    'banking_credentials_request','suspicious_fee','unverified_payment_request','broken_link','inconsistent_deadline',
    'recycled_expired_listing','disclosed_application_fee')),
  severity text NOT NULL CHECK (severity IN ('info','low','medium','high')),
  details text,
  origin text NOT NULL CHECK (origin IN ('automated','admin','user_report')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS opportunity_flags_open_uidx ON public.opportunity_flags (opportunity_id, flag) WHERE resolved_at IS NULL;
ALTER TABLE public.opportunity_flags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.opportunity_flags FROM anon, authenticated;
GRANT SELECT ON public.opportunity_flags TO authenticated;
GRANT ALL ON public.opportunity_flags TO service_role;
DROP POLICY IF EXISTS opportunity_flags_read ON public.opportunity_flags;
CREATE POLICY opportunity_flags_read ON public.opportunity_flags FOR SELECT TO authenticated USING (true);

-- Report Incorrect Information (§8.15)
CREATE TABLE IF NOT EXISTS public.opportunity_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES public.funding_opportunities(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('wrong_deadline','wrong_amount','broken_link','wrong_eligibility',
    'closed_or_expired','duplicate','suspected_scam','wrong_provider','other')),
  details text CHECK (details IS NULL OR length(details) <= 2000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','resolved','rejected')),
  resolution_notes text,
  resolved_by uuid REFERENCES auth.users(id),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS opportunity_reports_status_idx ON public.opportunity_reports (status, created_at);
ALTER TABLE public.opportunity_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.opportunity_reports FROM anon, authenticated;
GRANT SELECT ON public.opportunity_reports TO authenticated;
GRANT UPDATE (status, resolution_notes, resolved_by, resolved_at) ON public.opportunity_reports TO authenticated;
GRANT ALL ON public.opportunity_reports TO service_role;
DROP POLICY IF EXISTS opportunity_reports_read ON public.opportunity_reports;
CREATE POLICY opportunity_reports_read ON public.opportunity_reports FOR SELECT TO authenticated
  USING (reporter_id = auth.uid() OR app_private.is_platform_admin(auth.uid()));
DROP POLICY IF EXISTS opportunity_reports_admin_update ON public.opportunity_reports;
CREATE POLICY opportunity_reports_admin_update ON public.opportunity_reports FOR UPDATE TO authenticated
  USING (app_private.is_platform_admin(auth.uid())) WITH CHECK (app_private.is_platform_admin(auth.uid()));

-- User-submitted opportunity URLs (§8.3) — leads only, verified before entering the catalog.
CREATE TABLE IF NOT EXISTS public.opportunity_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submitted_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  url text NOT NULL CHECK (url ~* '^https?://' AND length(url) <= 2000),
  title text CHECK (title IS NULL OR length(title) <= 300),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','verifying','accepted','rejected','duplicate')),
  opportunity_id uuid REFERENCES public.funding_opportunities(id) ON DELETE SET NULL,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
ALTER TABLE public.opportunity_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.opportunity_leads FROM anon, authenticated;
GRANT SELECT ON public.opportunity_leads TO authenticated;
GRANT UPDATE (status, opportunity_id, review_notes, reviewed_at) ON public.opportunity_leads TO authenticated;
GRANT ALL ON public.opportunity_leads TO service_role;
DROP POLICY IF EXISTS opportunity_leads_read ON public.opportunity_leads;
CREATE POLICY opportunity_leads_read ON public.opportunity_leads FOR SELECT TO authenticated
  USING (submitted_by = auth.uid() OR app_private.is_platform_admin(auth.uid()));
DROP POLICY IF EXISTS opportunity_leads_admin_update ON public.opportunity_leads;
CREATE POLICY opportunity_leads_admin_update ON public.opportunity_leads FOR UPDATE TO authenticated
  USING (app_private.is_platform_admin(auth.uid())) WITH CHECK (app_private.is_platform_admin(auth.uid()));

-- ---------------------------------------------------------------------------
-- Deterministic state: completeness + verification status (D9)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.compute_opportunity_state(o public.funding_opportunities)
RETURNS public.funding_opportunities
LANGUAGE plpgsql STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  tz text := coalesce(o.close_timezone, 'Etc/GMT+12'); -- unknown timezone: latest US-relevant offset, never expire early
  today date;
  missing text[] := '{}';
  total int := 15;
  note text;
  core_incomplete boolean;
BEGIN
  today := (now() AT TIME ZONE tz)::date;

  -- Completeness: a field counts when it has a value, or when the source states it is not published / not applicable.
  -- 'unknown' never counts.
  IF o.provider_name IS NULL THEN missing := missing || 'provider'::text; END IF;
  IF o.official_source_url IS NULL THEN missing := missing || 'official_source_url'::text; END IF;
  FOR note IN SELECT unnest(ARRAY['application_url','summary','amount','deadline','open_date','geography','applicant_types',
      'eligibility','required_documents','application_instructions','contact','application_fee','matching']) LOOP
    CONTINUE WHEN coalesce(o.field_notes ->> note, '') IN ('not_published', 'not_applicable');
    IF (note = 'application_url' AND o.application_url IS NULL)
       OR (note = 'summary' AND o.summary IS NULL)
       OR (note = 'amount' AND o.amount_min IS NULL AND o.amount_max IS NULL AND o.total_funding IS NULL)
       OR (note = 'deadline' AND o.close_date IS NULL AND NOT o.is_rolling)
       OR (note = 'open_date' AND o.open_date IS NULL)
       OR (note = 'geography' AND o.geo_scope = 'unknown')
       OR (note = 'applicant_types' AND cardinality(o.applicant_types) = 0)
       OR (note = 'eligibility' AND o.eligibility_text IS NULL)
       OR (note = 'required_documents' AND cardinality(o.required_documents) = 0)
       OR (note = 'application_instructions' AND o.application_instructions IS NULL)
       OR (note = 'contact' AND o.contact_email IS NULL AND o.contact_phone IS NULL AND o.contact_name IS NULL)
       OR (note = 'application_fee' AND o.application_fee IS NULL)
       OR (note = 'matching' AND o.matching_required IS NULL)
    THEN
      missing := missing || note;
    END IF;
  END LOOP;
  o.completeness_missing := missing;
  o.completeness_score := round(100.0 * (total - cardinality(missing)) / total);

  core_incomplete := o.provider_name IS NULL
    OR o.official_source_url IS NULL
    OR ('deadline' = ANY(missing))
    OR (cardinality(o.applicant_types) = 0 AND o.eligibility_text IS NULL);

  -- Verification status — first matching rule wins. A reachable page alone never makes an opportunity "open".
  IF o.source_state = 'withdrawn' THEN
    o.verification_status := 'withdrawn'; o.status_reason := 'The provider withdrew this opportunity.';
  ELSIF o.source_state IN ('closed', 'archived') THEN
    o.verification_status := 'closed'; o.status_reason := 'The source reports this opportunity as closed.';
  ELSIF o.close_date IS NOT NULL AND o.close_date < today AND NOT o.is_rolling THEN
    o.verification_status := 'expired'; o.status_reason := format('The published deadline (%s) has passed.', o.close_date);
  ELSIF o.link_ok IS FALSE THEN
    o.verification_status := 'unable_to_verify';
    o.status_reason := format('The official link failed its last check (HTTP %s).', coalesce(o.link_http_status::text, 'no response'));
  ELSIF o.last_verified_at IS NULL THEN
    o.verification_status := 'verification_pending'; o.status_reason := 'Not yet confirmed with the original provider.';
  ELSIF o.last_verified_at < now() - interval '45 days' THEN
    o.verification_status := 'verification_pending'; o.status_reason := 'Last confirmation is older than 45 days; re-verification is due.';
  ELSIF o.deadline_changed_at IS NOT NULL AND o.deadline_changed_at > now() - interval '14 days' THEN
    o.verification_status := 'deadline_changed';
    o.status_reason := format('Deadline changed from %s to %s.', coalesce(o.previous_close_date::text, 'unknown'), coalesce(o.close_date::text, 'unknown'));
  ELSIF o.source_state = 'forecasted' OR (o.open_date IS NOT NULL AND o.open_date > today) THEN
    o.verification_status := 'upcoming'; o.status_reason := 'Announced but not yet accepting applications.';
  ELSIF core_incomplete THEN
    o.verification_status := 'incomplete_information'; o.status_reason := 'Key details (provider, official link, deadline or eligibility) are not available.';
  ELSIF o.is_rolling THEN
    o.verification_status := 'rolling'; o.status_reason := 'Applications are accepted on a rolling basis.';
  ELSE
    o.verification_status := 'verified_open'; o.status_reason := 'Confirmed with the provider and accepting applications.';
  END IF;
  RETURN o;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.opportunity_dedupe_key(_number text, _title text, _provider text, _close date)
RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN nullif(btrim(coalesce(_number, '')), '') IS NOT NULL
      THEN 'num:' || lower(regexp_replace(_number, '[^A-Za-z0-9]', '', 'g'))
    ELSE 'tpd:' || md5(
      lower(regexp_replace(coalesce(_title, ''), '[^A-Za-z0-9]', '', 'g')) || '|' ||
      lower(regexp_replace(coalesce(_provider, ''), '[^A-Za-z0-9]', '', 'g')) || '|' ||
      coalesce(_close::text, ''))
  END
$$;

CREATE OR REPLACE FUNCTION app_private.opportunity_before_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Normalize
  NEW.title := btrim(regexp_replace(NEW.title, '\s+', ' ', 'g'));
  NEW.geo_states := coalesce((SELECT array_agg(DISTINCT upper(s) ORDER BY upper(s)) FROM unnest(NEW.geo_states) s), '{}');
  NEW.geo_cities := coalesce((SELECT array_agg(DISTINCT lower(btrim(c)) ORDER BY lower(btrim(c))) FROM unnest(NEW.geo_cities) c WHERE btrim(c) <> ''), '{}');
  NEW.industries := coalesce((SELECT array_agg(DISTINCT lower(btrim(c)) ORDER BY lower(btrim(c))) FROM unnest(NEW.industries) c WHERE btrim(c) <> ''), '{}');
  NEW.applicant_types := coalesce((SELECT array_agg(DISTINCT a ORDER BY a) FROM unnest(NEW.applicant_types) a), '{}');
  IF NEW.close_timezone IS NOT NULL THEN
    BEGIN
      PERFORM now() AT TIME ZONE NEW.close_timezone;
    EXCEPTION WHEN others THEN
      NEW.close_timezone := NULL;
    END;
  END IF;
  IF NEW.dedupe_key IS NULL THEN
    NEW.dedupe_key := app_private.opportunity_dedupe_key(NEW.opportunity_number, NEW.title, NEW.provider_name, NEW.close_date);
  END IF;

  -- Deadline change tracking (§8.7 "Deadline changed")
  IF TG_OP = 'UPDATE' AND OLD.close_date IS NOT NULL AND NEW.close_date IS DISTINCT FROM OLD.close_date THEN
    NEW.previous_close_date := OLD.close_date;
    NEW.deadline_changed_at := now();
  END IF;

  NEW := app_private.compute_opportunity_state(NEW);
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_funding_opportunities_before_write ON public.funding_opportunities;
CREATE TRIGGER trg_funding_opportunities_before_write
  BEFORE INSERT OR UPDATE ON public.funding_opportunities
  FOR EACH ROW EXECUTE FUNCTION app_private.opportunity_before_write();

-- ---------------------------------------------------------------------------
-- Automated legitimacy assessment (§8.8). Flags are evidence, never a guarantee either way.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.recompute_legitimacy_risk(_opportunity_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.funding_opportunities o
     SET legitimacy_risk = coalesce((
       SELECT CASE max(CASE f.severity WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END)
                WHEN 3 THEN 'high' WHEN 2 THEN 'medium' WHEN 1 THEN 'low' ELSE 'none' END
         FROM public.opportunity_flags f
        WHERE f.opportunity_id = o.id AND f.resolved_at IS NULL), 'none')
   WHERE o.id = _opportunity_id;
$$;

CREATE OR REPLACE FUNCTION app_private.assess_opportunity_legitimacy(_opportunity_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  o public.funding_opportunities;
  body text;
  host text;
BEGIN
  SELECT * INTO o FROM public.funding_opportunities WHERE id = _opportunity_id;
  IF NOT FOUND THEN RETURN; END IF;

  DELETE FROM public.opportunity_flags WHERE opportunity_id = o.id AND origin = 'automated' AND resolved_at IS NULL;

  body := lower(coalesce(o.title, '') || ' ' || coalesce(o.summary, '') || ' ' || coalesce(o.application_instructions, '')
    || ' ' || coalesce(o.application_fee_notes, '') || ' ' || coalesce(o.eligibility_text, ''));
  host := lower(substring(coalesce(o.provider_website, o.official_source_url, '') FROM '^https?://([^/:?#]+)'));

  IF body ~ '(guaranteed (grant|award|approval|funding)|100% approval|guarantee (you|your) (grant|funding|approval))' THEN
    INSERT INTO public.opportunity_flags (opportunity_id, flag, severity, details, origin)
    VALUES (o.id, 'guaranteed_award', 'high', 'Legitimate funders do not guarantee awards.', 'automated') ON CONFLICT DO NOTHING;
  END IF;
  IF body ~ '(bank(ing)? (login|password|credentials)|online banking password|routing number and password|share your pin)' THEN
    INSERT INTO public.opportunity_flags (opportunity_id, flag, severity, details, origin)
    VALUES (o.id, 'banking_credentials_request', 'high', 'Requests banking credentials. Never share them with a funder.', 'automated') ON CONFLICT DO NOTHING;
  END IF;
  IF body ~ '(gift card|wire transfer|processing fee to release|release fee|pay a fee to receive|cryptocurrency payment)' THEN
    INSERT INTO public.opportunity_flags (opportunity_id, flag, severity, details, origin)
    VALUES (o.id, 'unverified_payment_request', 'high', 'Asks for payment in a way legitimate funders do not use.', 'automated') ON CONFLICT DO NOTHING;
  END IF;
  -- Federal agencies publish on .gov/.mil; a "federal" provider elsewhere is a government-impersonation signal.
  IF o.provider_type = 'federal_agency' AND host IS NOT NULL AND host <> '' AND host !~ '(\.gov|\.mil)$' THEN
    INSERT INTO public.opportunity_flags (opportunity_id, flag, severity, details, origin)
    VALUES (o.id, 'government_impersonation', 'high',
      format('Listed as a federal agency, but the official link is on %s (not a .gov or .mil domain).', host), 'automated') ON CONFLICT DO NOTHING;
  END IF;
  IF o.application_fee IS NOT NULL AND o.application_fee > 0 THEN
    IF o.provider_type = 'federal_agency' THEN
      INSERT INTO public.opportunity_flags (opportunity_id, flag, severity, details, origin)
      VALUES (o.id, 'suspicious_fee', 'high', 'Federal grant applications do not charge application fees. SAM.gov and Grants.gov registration are free.', 'automated') ON CONFLICT DO NOTHING;
    ELSE
      INSERT INTO public.opportunity_flags (opportunity_id, flag, severity, details, origin)
      VALUES (o.id, 'disclosed_application_fee', 'info',
        format('The provider discloses an application fee of $%s. This is separate from your Synara subscription.', o.application_fee), 'automated') ON CONFLICT DO NOTHING;
    END IF;
  END IF;
  IF o.link_ok IS FALSE THEN
    INSERT INTO public.opportunity_flags (opportunity_id, flag, severity, details, origin)
    VALUES (o.id, 'broken_link', 'medium', format('Official link failed (HTTP %s).', coalesce(o.link_http_status::text, 'no response')), 'automated') ON CONFLICT DO NOTHING;
  END IF;
  IF o.open_date IS NOT NULL AND o.close_date IS NOT NULL AND o.open_date > o.close_date THEN
    INSERT INTO public.opportunity_flags (opportunity_id, flag, severity, details, origin)
    VALUES (o.id, 'inconsistent_deadline', 'medium', 'The published open date is after the deadline.', 'automated') ON CONFLICT DO NOTHING;
  END IF;
  IF o.close_date IS NOT NULL AND NOT o.is_rolling AND o.close_date < (o.first_seen_at AT TIME ZONE 'UTC')::date - 30 THEN
    INSERT INTO public.opportunity_flags (opportunity_id, flag, severity, details, origin)
    VALUES (o.id, 'recycled_expired_listing', 'low', 'First listed more than 30 days after its deadline had already passed.', 'automated') ON CONFLICT DO NOTHING;
  END IF;

  PERFORM app_private.recompute_legitimacy_risk(o.id);
END;
$$;

CREATE OR REPLACE FUNCTION app_private.opportunity_after_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM app_private.assess_opportunity_legitimacy(NEW.id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_funding_opportunities_after_write ON public.funding_opportunities;
CREATE TRIGGER trg_funding_opportunities_after_write
  AFTER INSERT OR UPDATE OF title, summary, application_instructions, application_fee, application_fee_notes, eligibility_text,
    provider_type, provider_website, official_source_url, link_ok, link_http_status, open_date, close_date, is_rolling
  ON public.funding_opportunities
  FOR EACH ROW EXECUTE FUNCTION app_private.opportunity_after_write();

CREATE OR REPLACE FUNCTION app_private.flags_after_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Automated assessment recomputes risk itself; only react to admin/user flags here.
  IF coalesce(NEW.origin, OLD.origin) <> 'automated' THEN
    PERFORM app_private.recompute_legitimacy_risk(coalesce(NEW.opportunity_id, OLD.opportunity_id));
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_opportunity_flags_after_write ON public.opportunity_flags;
CREATE TRIGGER trg_opportunity_flags_after_write
  AFTER INSERT OR UPDATE OR DELETE ON public.opportunity_flags
  FOR EACH ROW EXECUTE FUNCTION app_private.flags_after_write();

-- Daily: statuses depend on today's date (expiry, upcoming→open, stale verification).
CREATE OR REPLACE FUNCTION app_private.refresh_opportunity_statuses()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE n integer;
BEGIN
  WITH candidates AS (
    SELECT o.id, (app_private.compute_opportunity_state(o)).verification_status AS next_status, o.verification_status
      FROM public.funding_opportunities o
     WHERE o.verification_status NOT IN ('closed', 'withdrawn')
  )
  UPDATE public.funding_opportunities o
     SET updated_at = now()  -- the BEFORE trigger recomputes the derived state
    FROM candidates c
   WHERE o.id = c.id AND c.next_status IS DISTINCT FROM c.verification_status;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

-- ---------------------------------------------------------------------------
-- Ingestion (service role only): one call per source item, with cross-source dedupe.
-- Official sources overwrite the fields they provide; lead sources only fill gaps (D10).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ingest_funding_opportunity(
  _source_slug text,
  _external_id text,
  _record jsonb,
  _raw jsonb DEFAULT '{}'::jsonb,
  _source_url text DEFAULT NULL,
  _part text DEFAULT 'list'          -- 'list' (search/listing payload) or 'detail' (per-item detail payload)
)
RETURNS TABLE (opportunity_id uuid, action text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  src public.funding_sources;
  rec public.funding_opportunities;
  opp_id uuid;
  act text;
  official boolean;
  owns boolean;   -- this source created the canonical row, so its updates apply (lead or not)
  key text;
  col text;
  sets text[] := '{}';
  hash text := md5(coalesce(_record::text, '') || coalesce(_raw::text, ''));
  prev_hash text;
  allowed constant text[] := ARRAY['title','opportunity_number','provider_name','provider_type','provider_website','category',
    'funding_categories','cfda_numbers','summary','official_source_url','application_url','application_instructions',
    'submission_method','official_documents','amount_min','amount_max','total_funding','expected_awards','open_date',
    'close_date','close_time','close_timezone','is_rolling','geo_scope','geo_states','geo_county_fips','geo_cities','geo_zips',
    'geo_notes','applicant_types','eligibility_text','industries','naics_codes','business_age_requirement','revenue_requirement',
    'employee_requirement','ownership_requirements','certifications_required','registrations_required','required_documents',
    'application_questions','eligible_expenses','ineligible_expenses','matching_required','matching_details','application_fee',
    'application_fee_notes','membership_required','membership_details','award_restrictions','reporting_requirements',
    'notification_timeline','contact_name','contact_email','contact_phone','faq_url','source_state'];
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'ingest_funding_opportunity is restricted to the service role' USING ERRCODE = '42501';
  END IF;
  IF _record IS NULL OR jsonb_typeof(_record) <> 'object' OR nullif(btrim(_record ->> 'title'), '') IS NULL THEN
    RAISE EXCEPTION 'record must be an object with a title' USING ERRCODE = '22023';
  END IF;
  IF _part NOT IN ('list', 'detail') THEN
    RAISE EXCEPTION 'part must be list or detail' USING ERRCODE = '22023';
  END IF;
  IF nullif(btrim(coalesce(_external_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'external_id is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO src FROM public.funding_sources WHERE slug = _source_slug;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown source %', _source_slug USING ERRCODE = '22023';
  END IF;
  IF NOT src.ingestion_enabled THEN
    RAISE EXCEPTION 'source % is not enabled for automated ingestion (licensing/technical review required)', _source_slug
      USING ERRCODE = '42501';
  END IF;
  official := src.trust_level = 'official';

  rec := jsonb_populate_record(NULL::public.funding_opportunities, _record);

  -- 1) Same source, same item
  SELECT r.opportunity_id, CASE WHEN _part = 'detail' THEN r.detail_hash ELSE r.content_hash END INTO opp_id, prev_hash
    FROM public.opportunity_source_records r WHERE r.source_id = src.id AND r.external_id = _external_id;
  IF opp_id IS NOT NULL THEN
    act := CASE WHEN prev_hash = hash THEN 'unchanged' ELSE 'updated' END;
  ELSE
    -- 2) Same opportunity reported by another source
    key := app_private.opportunity_dedupe_key(rec.opportunity_number, rec.title, rec.provider_name, rec.close_date);
    SELECT o.id INTO opp_id FROM public.funding_opportunities o WHERE o.dedupe_key = key;
    IF opp_id IS NOT NULL THEN
      act := 'merged';
    ELSE
      INSERT INTO public.funding_opportunities (title, primary_source_id, dedupe_key)
      VALUES (rec.title, src.id, key)
      RETURNING id INTO opp_id;
      act := 'inserted';
    END IF;
  END IF;

  IF act <> 'unchanged' THEN
    owns := act = 'inserted' OR EXISTS (SELECT 1 FROM public.funding_opportunities x WHERE x.id = opp_id AND x.primary_source_id = src.id);
    FOREACH col IN ARRAY allowed LOOP
      CONTINUE WHEN NOT (_record ? col);
      IF official OR owns THEN
        sets := sets || format('%I = r.%I', col, col);
      ELSE
        -- Lead merging into another source's row: only fill gaps (NULL, 'unknown', empty array/object).
        sets := sets || format('%I = CASE WHEN o.%I IS NULL OR o.%I::text IN (''unknown'', ''{}'', ''[]'') THEN r.%I ELSE o.%I END',
                               col, col, col, col, col);
      END IF;
    END LOOP;
    IF _record ? 'field_notes' THEN
      sets := sets || CASE WHEN official OR owns THEN 'field_notes = o.field_notes || coalesce(r.field_notes, ''{}''::jsonb)'
                           ELSE 'field_notes = coalesce(r.field_notes, ''{}''::jsonb) || o.field_notes' END;
    END IF;
    IF _record ? 'requirement_citations' THEN
      sets := sets || CASE WHEN official OR owns THEN 'requirement_citations = o.requirement_citations || coalesce(r.requirement_citations, ''{}''::jsonb)'
                           ELSE 'requirement_citations = coalesce(r.requirement_citations, ''{}''::jsonb) || o.requirement_citations' END;
    END IF;
    IF official THEN
      -- Confirmed against the provider's own official channel at fetch time.
      sets := sets || format('last_verified_at = now(), verified_by = %L', 'automated:' || src.slug);
      sets := sets || format('primary_source_id = coalesce(o.primary_source_id, %L::uuid)', src.id);
    END IF;
    sets := sets || 'last_seen_at = now()'::text;
    EXECUTE format(
      'UPDATE public.funding_opportunities o SET %s FROM (SELECT ($1::public.funding_opportunities).*) r WHERE o.id = $2',
      array_to_string(sets, ', '))
    USING rec, opp_id;

    IF official THEN
      INSERT INTO public.opportunity_verification_checks (opportunity_id, check_type, result, details, checked_by)
      VALUES (opp_id, 'official_api', 'pass', jsonb_build_object('source', src.slug, 'external_id', _external_id), 'automated:' || src.slug);
    END IF;
    IF act = 'merged' THEN
      INSERT INTO public.opportunity_verification_checks (opportunity_id, check_type, result, details, checked_by)
      VALUES (opp_id, 'duplicate_check', 'pass', jsonb_build_object('merged_from', src.slug, 'external_id', _external_id), 'automated:dedupe');
    END IF;
  ELSE
    UPDATE public.funding_opportunities SET last_seen_at = now() WHERE id = opp_id;
  END IF;

  INSERT INTO public.opportunity_source_records AS r (opportunity_id, source_id, external_id, source_url, content_hash,
    detail_hash, detail_fetched_at, raw)
  VALUES (opp_id, src.id, _external_id, CASE WHEN _source_url ~* '^https?://' THEN _source_url END,
    CASE WHEN _part = 'list' THEN hash END, CASE WHEN _part = 'detail' THEN hash END,
    CASE WHEN _part = 'detail' THEN now() END, jsonb_build_object(_part, coalesce(_raw, '{}'::jsonb)))
  ON CONFLICT (source_id, external_id) DO UPDATE
    SET last_seen_at = CASE WHEN _part = 'list' THEN now() ELSE r.last_seen_at END,
        source_url = coalesce(EXCLUDED.source_url, r.source_url),
        raw = r.raw || EXCLUDED.raw,
        last_changed_at = CASE WHEN act <> 'unchanged' THEN now() ELSE r.last_changed_at END,
        content_hash = coalesce(EXCLUDED.content_hash, r.content_hash),
        detail_hash = coalesce(EXCLUDED.detail_hash, r.detail_hash),
        detail_fetched_at = coalesce(EXCLUDED.detail_fetched_at, r.detail_fetched_at);

  RETURN QUERY SELECT opp_id, act;
END;
$$;
REVOKE ALL ON FUNCTION public.ingest_funding_opportunity(text, text, jsonb, jsonb, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_funding_opportunity(text, text, jsonb, jsonb, text, text) TO service_role;

-- Batch form used by the discovery worker: one RPC per page. A bad item is reported, not fatal.
CREATE OR REPLACE FUNCTION public.ingest_funding_opportunities(_source_slug text, _items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  it jsonb;
  res record;
  counts jsonb := '{"inserted":0,"updated":0,"merged":0,"unchanged":0,"failed":0}'::jsonb;
  errors jsonb := '[]'::jsonb;
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'ingest_funding_opportunities is restricted to the service role' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) > 500 THEN
    RAISE EXCEPTION 'items must be an array of at most 500 entries' USING ERRCODE = '22023';
  END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(_items) LOOP
    BEGIN
      SELECT * INTO res FROM public.ingest_funding_opportunity(_source_slug, it ->> 'external_id', it -> 'record',
        coalesce(it -> 'raw', '{}'::jsonb), it ->> 'source_url', coalesce(it ->> 'part', 'list'));
      counts := jsonb_set(counts, ARRAY[res.action], to_jsonb((counts ->> res.action)::int + 1));
    EXCEPTION
      WHEN insufficient_privilege THEN RAISE;   -- source disabled / wrong caller: abort the whole batch
      WHEN others THEN
        counts := jsonb_set(counts, '{failed}', to_jsonb((counts ->> 'failed')::int + 1));
        IF jsonb_array_length(errors) < 20 THEN
          errors := errors || jsonb_build_object('external_id', it ->> 'external_id', 'error', left(SQLERRM, 300));
        END IF;
    END;
  END LOOP;
  RETURN counts || jsonb_build_object('errors', errors);
END;
$$;
REVOKE ALL ON FUNCTION public.ingest_funding_opportunities(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_funding_opportunities(text, jsonb) TO service_role;

-- After a COMPLETE listing pass of an official source, items it no longer lists are no longer open there.
CREATE OR REPLACE FUNCTION public.close_unseen_source_items(_source_slug text, _seen_before timestamptz)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE n integer;
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'close_unseen_source_items is restricted to the service role' USING ERRCODE = '42501';
  END IF;
  UPDATE public.funding_opportunities o
     SET source_state = 'closed', status_reason = NULL
    FROM public.opportunity_source_records r
    JOIN public.funding_sources s ON s.id = r.source_id
   WHERE s.slug = _source_slug AND s.trust_level = 'official'
     AND r.opportunity_id = o.id AND r.last_seen_at < _seen_before
     AND o.source_state IN ('open', 'forecasted', 'unknown');
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.close_unseen_source_items(text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_unseen_source_items(text, timestamptz) TO service_role;

-- Single-flight per source: returns true when this caller now holds the run lease.
CREATE OR REPLACE FUNCTION public.claim_source_lease(_source_slug text, _minutes integer DEFAULT 10)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE n integer;
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'claim_source_lease is restricted to the service role' USING ERRCODE = '42501';
  END IF;
  UPDATE public.funding_sources
     SET lease_until = now() + make_interval(mins => least(greatest(coalesce(_minutes, 10), 1), 60))
   WHERE slug = _source_slug AND ingestion_enabled AND (lease_until IS NULL OR lease_until < now());
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n = 1;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_source_lease(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_source_lease(text, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.record_source_run(_source_slug text, _ok boolean, _stats jsonb DEFAULT '{}'::jsonb,
  _error text DEFAULT NULL, _cursor jsonb DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'record_source_run is restricted to the service role' USING ERRCODE = '42501';
  END IF;
  UPDATE public.funding_sources
     SET last_run_at = now(),
         last_success_at = CASE WHEN _ok THEN now() ELSE last_success_at END,
         last_error = CASE WHEN _ok THEN NULL ELSE left(_error, 2000) END,
         last_run_stats = coalesce(_stats, '{}'::jsonb),
         consecutive_failures = CASE WHEN _ok THEN 0 ELSE consecutive_failures + 1 END,
         sync_cursor = coalesce(_cursor, sync_cursor),
         lease_until = NULL,
         updated_at = now()
   WHERE slug = _source_slug;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown source %', _source_slug USING ERRCODE = '22023'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.record_source_run(text, boolean, jsonb, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_source_run(text, boolean, jsonb, text, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.record_link_check(_opportunity_id uuid, _http_status integer, _ok boolean, _details jsonb DEFAULT '{}'::jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'record_link_check is restricted to the service role' USING ERRCODE = '42501';
  END IF;
  -- _ok NULL = inconclusive (e.g. 403 bot protection, timeout): logged as a warning, link status unchanged.
  UPDATE public.funding_opportunities
     SET link_ok = coalesce(_ok, link_ok),
         link_http_status = CASE WHEN _ok IS NULL THEN link_http_status ELSE _http_status END,
         last_link_check_at = now()
   WHERE id = _opportunity_id;
  INSERT INTO public.opportunity_verification_checks (opportunity_id, check_type, result, http_status, details, checked_by)
  VALUES (_opportunity_id, 'link_check', CASE WHEN _ok IS NULL THEN 'warning' WHEN _ok THEN 'pass' ELSE 'fail' END,
          _http_status, coalesce(_details, '{}'::jsonb), 'automated:link-check');
END;
$$;
REVOKE ALL ON FUNCTION public.record_link_check(uuid, integer, boolean, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_link_check(uuid, integer, boolean, jsonb) TO service_role;

-- ---------------------------------------------------------------------------
-- Subscriber submissions: reports and leads (rate limited)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_opportunity_report(_opportunity_id uuid, _reason text, _details text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE uid uuid := auth.uid(); rid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.funding_opportunities WHERE id = _opportunity_id) THEN
    RAISE EXCEPTION 'opportunity not found' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.opportunity_reports WHERE reporter_id = uid AND created_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'report limit reached; try again tomorrow' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.opportunity_reports (opportunity_id, reporter_id, reason, details)
  VALUES (_opportunity_id, uid, _reason, nullif(btrim(left(coalesce(_details, ''), 2000)), ''))
  RETURNING id INTO rid;
  -- A suspected-scam report raises a visible (unresolved) flag until an admin reviews it.
  IF _reason = 'suspected_scam' THEN
    INSERT INTO public.opportunity_flags (opportunity_id, flag, severity, details, origin)
    VALUES (_opportunity_id, 'suspicious_provider', 'low', 'A subscriber reported this listing as suspicious; under review.', 'user_report')
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN rid;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_opportunity_report(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_opportunity_report(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.submit_opportunity_lead(_url text, _title text DEFAULT NULL, _notes text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE uid uuid := auth.uid(); lid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE = '42501'; END IF;
  IF _url IS NULL OR _url !~* '^https?://[^\s/$.?#][^\s]*$' OR length(_url) > 2000 THEN
    RAISE EXCEPTION 'a valid http(s) URL is required' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.opportunity_leads WHERE submitted_by = uid AND created_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'submission limit reached; try again tomorrow' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.opportunity_leads (submitted_by, url, title, notes)
  VALUES (uid, btrim(_url), nullif(btrim(left(coalesce(_title, ''), 300)), ''), nullif(btrim(left(coalesce(_notes, ''), 2000)), ''))
  RETURNING id INTO lid;
  RETURN lid;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_opportunity_lead(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_opportunity_lead(text, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Search (§8.16 priority 4). SECURITY INVOKER: RLS applies.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_funding_opportunities(
  _q text DEFAULT NULL,
  _states text[] DEFAULT NULL,
  _county_fips text DEFAULT NULL,
  _city text DEFAULT NULL,
  _include_national boolean DEFAULT true,
  _applicant_types text[] DEFAULT NULL,
  _categories text[] DEFAULT NULL,
  _provider_types text[] DEFAULT NULL,
  _source_categories text[] DEFAULT NULL,
  _industries text[] DEFAULT NULL,
  _naics text DEFAULT NULL,
  _amount_min numeric DEFAULT NULL,
  _deadline_before date DEFAULT NULL,
  _statuses text[] DEFAULT NULL,
  _sort text DEFAULT 'deadline',
  _limit integer DEFAULT 25,
  _offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  q tsquery := CASE WHEN nullif(btrim(coalesce(_q, '')), '') IS NULL THEN NULL ELSE websearch_to_tsquery('english', _q) END;
  -- Default: only listings confirmed with the provider (§8.7). Pending/incomplete listings are an explicit opt-in.
  statuses text[] := coalesce(_statuses, ARRAY['verified_open','upcoming','rolling','deadline_changed']);
  lim int := least(greatest(coalesce(_limit, 25), 1), 100);
  off int := least(greatest(coalesce(_offset, 0), 0), 10000);
  result jsonb;
BEGIN
  WITH matched AS (
    SELECT o.*,
           CASE WHEN q IS NULL THEN 0 ELSE ts_rank(o.search_tsv, q) END AS rank
      FROM public.funding_opportunities o
     WHERE o.verification_status = ANY(statuses)
       AND (q IS NULL OR o.search_tsv @@ q)
       AND (_states IS NULL OR cardinality(_states) = 0
            OR (o.geo_scope = 'national' AND coalesce(_include_national, true))
            OR (o.geo_scope IN ('state', 'multi_state', 'region', 'tribal') AND o.geo_states && _states)
            OR (o.geo_scope = 'county' AND o.geo_states && _states AND (_county_fips IS NULL OR _county_fips = ANY(o.geo_county_fips)))
            OR (o.geo_scope = 'city' AND o.geo_states && _states AND (_city IS NULL OR lower(btrim(_city)) = ANY(o.geo_cities))))
       AND (_applicant_types IS NULL OR cardinality(_applicant_types) = 0
            OR o.applicant_types && (_applicant_types || ARRAY['unrestricted'])
            OR (cardinality(o.applicant_types) = 0))   -- unknown eligibility stays visible; the checklist marks it "needs confirmation"
       AND (_categories IS NULL OR cardinality(_categories) = 0 OR o.category = ANY(_categories))
       AND (_provider_types IS NULL OR cardinality(_provider_types) = 0 OR o.provider_type = ANY(_provider_types))
       AND (_source_categories IS NULL OR cardinality(_source_categories) = 0 OR EXISTS (
             SELECT 1 FROM public.opportunity_source_records r JOIN public.funding_sources s ON s.id = r.source_id
              WHERE r.opportunity_id = o.id AND s.category = ANY(_source_categories)))
       AND (_industries IS NULL OR cardinality(_industries) = 0 OR o.industries && (SELECT array_agg(lower(i)) FROM unnest(_industries) i)
            OR cardinality(o.industries) = 0)
       AND (_naics IS NULL OR cardinality(o.naics_codes) = 0
            OR EXISTS (SELECT 1 FROM unnest(o.naics_codes) n WHERE _naics LIKE n || '%' OR n LIKE _naics || '%'))
       AND (_amount_min IS NULL OR coalesce(o.amount_max, o.amount_min, o.total_funding) IS NULL
            OR coalesce(o.amount_max, o.amount_min, o.total_funding) >= _amount_min)
       AND (_deadline_before IS NULL OR o.close_date IS NULL OR o.close_date <= _deadline_before)
  ), page AS (
    SELECT * FROM matched
     ORDER BY
       CASE WHEN _sort = 'relevance' THEN -rank END NULLS LAST,
       CASE WHEN _sort = 'amount' THEN -coalesce(amount_max, amount_min, total_funding) END NULLS LAST,
       CASE WHEN _sort = 'newest' THEN -extract(epoch FROM first_seen_at) END NULLS LAST,
       close_date NULLS LAST, title
     LIMIT lim OFFSET off
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM matched),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', p.id, 'title', p.title, 'provider_name', p.provider_name, 'provider_type', p.provider_type,
        'category', p.category, 'summary', left(p.summary, 400), 'amount_min', p.amount_min, 'amount_max', p.amount_max,
        'total_funding', p.total_funding, 'open_date', p.open_date, 'close_date', p.close_date, 'is_rolling', p.is_rolling,
        'geo_scope', p.geo_scope, 'geo_states', p.geo_states, 'applicant_types', p.applicant_types,
        'verification_status', p.verification_status, 'completeness_score', p.completeness_score,
        'legitimacy_risk', p.legitimacy_risk, 'last_verified_at', p.last_verified_at, 'official_source_url', p.official_source_url,
        'source_categories', (SELECT coalesce(array_agg(DISTINCT s.category), '{}') FROM public.opportunity_source_records r
                                JOIN public.funding_sources s ON s.id = r.source_id WHERE r.opportunity_id = p.id)
      )) FROM page p), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.search_funding_opportunities FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_funding_opportunities TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Seed the source registry with honest, evidence-based statuses (checked 2026-12-07).
-- ---------------------------------------------------------------------------
INSERT INTO public.funding_sources (slug, name, category, access_method, trust_level, homepage_url, endpoint_url, terms_url,
  licensing_status, licensing_notes, licensing_reviewed_at, technical_status, technical_notes, required_secret,
  ingestion_enabled, schedule, cost_notes)
VALUES
  ('grants-gov', 'Grants.gov (federal)', 'federal', 'official_api', 'official', 'https://www.grants.gov',
   'https://api.grants.gov/v1/api/search2', 'https://www.grants.gov/support/',
   'public_domain', 'U.S. federal government information (17 U.S.C. §105). Public search2/fetchOpportunity endpoints need no key.',
   now(), 'ok', 'search2 and fetchOpportunity returned HTTP 200 on 2026-12-07.', NULL, true, 'daily', 'Free'),
  ('federal-register-nofo', 'Federal Register: funding notices', 'federal', 'official_api', 'lead', 'https://www.federalregister.gov',
   'https://www.federalregister.gov/api/v1/documents.json', 'https://www.federalregister.gov/reader-aids/developer-resources/rest-api',
   'public_domain', 'Official U.S. government publication; API is public. Notices are treated as leads and confirmed against Grants.gov or the agency.',
   now(), 'ok', 'documents.json returned HTTP 200 on 2026-12-07.', NULL, true, 'daily', 'Free'),
  ('simpler-grants-gov', 'Simpler.Grants.gov API (federal)', 'federal', 'official_api', 'official', 'https://simpler.grants.gov',
   'https://api.simpler.grants.gov/v1/opportunities/search', 'https://simpler.grants.gov',
   'public_domain', 'U.S. federal government information.', now(), 'requires_credentials',
   'Returned 401 without an API key on 2026-12-07. Free key: founder checklist B7.', 'SIMPLER_GRANTS_API_KEY', false, 'daily', 'Free'),
  ('sam-gov-opportunities', 'SAM.gov contract opportunities (procurement)', 'federal', 'official_api', 'official', 'https://sam.gov',
   'https://api.sam.gov/opportunities/v2/search', 'https://open.gsa.gov/api/get-opportunities-public-api/',
   'public_domain', 'U.S. federal government information.', now(), 'requires_credentials',
   'Requires a free SAM.gov public API key: founder checklist B3.', 'SAM_GOV_API_KEY', false, 'daily', 'Free'),
  ('sbir-gov', 'SBIR/STTR solicitations', 'federal', 'official_api', 'official', 'https://www.sbir.gov',
   'https://api.www.sbir.gov/public/api/solicitations', 'https://www.sbir.gov/api',
   'public_domain', 'U.S. federal government information.', now(), 'blocked',
   'API returned 403 Forbidden to automated requests on 2026-12-07. SBIR/STTR funding opportunities are also posted on Grants.gov, which is covered.',
   NULL, false, 'weekly', 'Free'),
  ('user-submitted', 'Subscriber-submitted opportunity links', 'user_submitted', 'user_url', 'lead', NULL, NULL, NULL,
   'permitted_by_terms', 'Submitted by subscribers; each link is a lead verified against the provider before publication.',
   now(), 'ok', NULL, NULL, false, 'manual', 'Free')
ON CONFLICT (slug) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Backfill: legacy Grants.gov staging rows → canonical catalog (idempotent).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.map_grants_gov_applicant_type(_label text)
RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN _label ILIKE 'Small businesses%' THEN 'small_business'
    WHEN _label ILIKE 'For profit organizations other than small businesses%' THEN 'for_profit'
    WHEN _label ILIKE 'Nonprofits having a 501(c)(3)%' THEN 'nonprofit_501c3'
    WHEN _label ILIKE 'Nonprofits that do not have a 501(c)(3)%' THEN 'nonprofit_other'
    WHEN _label ILIKE 'Individuals%' THEN 'individual'
    WHEN _label ILIKE 'State governments%' THEN 'state_government'
    WHEN _label ILIKE 'County governments%' THEN 'county_government'
    WHEN _label ILIKE 'City or township governments%' THEN 'city_government'
    WHEN _label ILIKE 'Special district governments%' THEN 'special_district'
    WHEN _label ILIKE 'Independent school districts%' THEN 'school_district'
    WHEN _label ILIKE 'Public and State controlled institutions of higher education%' THEN 'public_higher_ed'
    WHEN _label ILIKE 'Private institutions of higher education%' THEN 'private_higher_ed'
    WHEN _label ILIKE 'Native American tribal governments%' THEN 'tribal_government'
    WHEN _label ILIKE 'Native American tribal organizations%' THEN 'tribal_organization'
    WHEN _label ILIKE 'Public housing authorities%' THEN 'public_housing_authority'
    WHEN _label ILIKE 'Unrestricted%' THEN 'unrestricted'
    ELSE 'other'
  END
$$;

CREATE OR REPLACE FUNCTION app_private.backfill_catalog_from_grants_gov_raw()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT * FROM public.grant_opportunities_raw WHERE source = 'grants.gov' LOOP
    PERFORM public.ingest_funding_opportunity(
      'grants-gov',
      r.opportunity_id,
      jsonb_strip_nulls(jsonb_build_object(
        'title', r.title,
        'opportunity_number', r.opportunity_number,
        'provider_name', r.agency,
        'provider_type', 'federal_agency',
        'provider_website', 'https://www.grants.gov',
        'category', 'grant',
        'summary', r.description,
        'official_source_url', r.source_url,
        'application_url', r.source_url,
        'amount_min', r.award_floor,
        'amount_max', r.award_ceiling,
        'open_date', r.posted_date,
        'close_date', r.close_date,
        'close_timezone', 'America/New_York',
        'geo_scope', 'national',
        'applicant_types', (SELECT coalesce(jsonb_agg(DISTINCT app_private.map_grants_gov_applicant_type(t)), '[]'::jsonb)
                              FROM unnest(r.eligible_applicant_types) t),
        'funding_categories', to_jsonb(r.funding_categories),
        'cfda_numbers', to_jsonb(r.cfda_numbers),
        'registrations_required', jsonb_build_array('sam', 'uei', 'grants_gov'),
        'source_state', CASE lower(coalesce(r.opp_status, '')) WHEN 'posted' THEN 'open' WHEN 'forecasted' THEN 'forecasted'
                          WHEN 'closed' THEN 'closed' WHEN 'archived' THEN 'archived' ELSE 'unknown' END
      )),
      jsonb_build_object('legacy_backfill', true),
      r.source_url);
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

DO $$
BEGIN
  -- The service-role check inside ingest_funding_opportunity reads the JWT role, which is empty during migrations.
  PERFORM app_private.backfill_catalog_from_grants_gov_raw();
END $$;

-- ---------------------------------------------------------------------------
-- Daily status refresh (expiry, upcoming→open, stale verification) — pure SQL, no HTTP.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('catalog-status-refresh-daily') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'catalog-status-refresh-daily');
  PERFORM cron.schedule('catalog-status-refresh-daily', '15 6 * * *', 'SELECT app_private.refresh_opportunity_statuses();');
END $$;
