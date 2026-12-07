-- Phase 8a: subscriber-private opportunities (manual import, email intake) kept apart from the shared catalog.
-- Founder instruction 2026-12-07: where portals restrict automated access, use authorized alternatives, including
-- subscriber-submitted URLs and documents and forwarded procurement notification emails. Those records belong to the
-- subscriber's organization only: they never enter funding_opportunities (the shared catalog) and are never redistributed.
-- A subscriber can separately *suggest* a public listing for the catalog (submit_opportunity_lead, D10), which goes through
-- normal source verification.
--
--   * private_opportunities: one organization's imported opportunity. Inserted only by the import / intake edge functions
--     (service role); members may correct fields. RLS: members of that organization only.
--   * The deterministic eligibility rules are shared with the catalog (assess_eligibility_for); a private listing's
--     "open" check stays "not yet confirmed with the provider" because a subscriber import is not provider confirmation.
--   * intake_addresses / inbound_messages: a per-organization forwarding address (opps+<token>@<intake domain>) and the log
--     of messages received for it. Only senders who are members of the organization, or senders the organization allowed,
--     are processed; everything else is recorded as rejected without reading the body.
--   * daily briefings gain a "new_private" list (opportunities imported or received in the last day).
--
-- ROLLBACK:
--   DROP TRIGGER IF EXISTS trg_daily_briefings_private ON public.daily_briefings; DROP FUNCTION IF EXISTS app_private.briefing_add_private();
--   DROP FUNCTION IF EXISTS public.assess_private_opportunity(uuid), public.my_intake_address(uuid), public.set_intake_address(uuid, boolean, text[]),
--     public.intake_route(text, text), app_private.private_as_catalog_row(public.private_opportunities);
--   DROP TABLE IF EXISTS public.inbound_messages, public.intake_addresses;
--   DROP TABLE IF EXISTS public.private_opportunities;
--   CREATE OR REPLACE public.assess_eligibility from 20261207190000 (the wrapper below delegates to assess_eligibility_for),
--   then DROP FUNCTION app_private.assess_eligibility_for(uuid, public.funding_opportunities).

CREATE TABLE IF NOT EXISTS public.private_opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  origin text NOT NULL CHECK (origin IN ('url', 'document', 'paste', 'email')),
  origin_url text CHECK (origin_url IS NULL OR origin_url ~* '^https?://'),
  origin_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 3 AND 500),
  opportunity_number text CHECK (length(opportunity_number) <= 120),
  provider_name text CHECK (length(provider_name) <= 300),
  provider_type text NOT NULL DEFAULT 'unknown' CHECK (provider_type IN ('federal_agency','state_agency','local_government',
    'tribal_government','corporation','foundation','nonprofit','association','university','financial_institution','other','unknown')),
  category text NOT NULL DEFAULT 'grant' CHECK (category IN ('grant','cooperative_agreement','loan','contract',
    'prize_competition','fellowship','scholarship','tax_credit','in_kind','personal_assistance','other')),
  opportunity_kind text GENERATED ALWAYS AS (CASE WHEN category = 'contract' THEN 'contract' ELSE 'grant' END) STORED,
  solicitation_type text CHECK (solicitation_type IS NULL OR solicitation_type IN ('rfp','rfq','ifb','rfi',
    'sources_sought','presolicitation','combined_synopsis','sole_source','special_notice','tender','rfa','other')),
  summary text CHECK (length(summary) <= 4000),
  eligibility_text text CHECK (length(eligibility_text) <= 8000),
  application_instructions text CHECK (length(application_instructions) <= 8000),
  submission_method text CHECK (submission_method IS NULL OR submission_method IN ('portal', 'email', 'mail', 'in_person', 'unknown')),
  submission_email text CHECK (submission_email IS NULL OR submission_email ~* '^[^@\s<>]+@[^@\s<>]+\.[a-z]{2,}$'),
  official_source_url text CHECK (official_source_url IS NULL OR official_source_url ~* '^https?://'),
  application_url text CHECK (application_url IS NULL OR application_url ~* '^https?://'),
  amount_min numeric CHECK (amount_min IS NULL OR amount_min >= 0),
  amount_max numeric CHECK (amount_max IS NULL OR amount_max >= 0),
  close_date date,
  close_time time,
  close_timezone text,
  is_rolling boolean NOT NULL DEFAULT false,
  questions_due_date date,
  geo_scope text NOT NULL DEFAULT 'unknown' CHECK (geo_scope IN ('national','multi_state','state','county','city','region','tribal','unknown')),
  geo_states text[] NOT NULL DEFAULT '{}' CHECK (geo_states <@ app_private.us_state_vocab()),
  geo_county_fips text[] NOT NULL DEFAULT '{}',
  geo_cities text[] NOT NULL DEFAULT '{}',
  applicant_types text[] NOT NULL DEFAULT '{}' CHECK (applicant_types <@ app_private.applicant_type_vocab()),
  naics_codes text[] NOT NULL DEFAULT '{}',
  set_asides text[] NOT NULL DEFAULT '{}',
  ownership_requirements text[] NOT NULL DEFAULT '{}' CHECK (ownership_requirements <@ app_private.ownership_vocab()),
  registrations_required text[] NOT NULL DEFAULT '{}' CHECK (registrations_required <@ app_private.registration_vocab()),
  required_documents text[] NOT NULL DEFAULT '{}' CHECK (cardinality(required_documents) <= 60),
  matching_required boolean,
  matching_details text,
  membership_required boolean,
  membership_details text,
  application_fee numeric CHECK (application_fee IS NULL OR application_fee >= 0),
  application_fee_notes text,
  -- Requirements found in the source text: [{text, category, mandatory, quote}] (validated by the import function).
  requirements jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(requirements) = 'array' AND jsonb_array_length(requirements) <= 150),
  -- Per field: the verbatim source sentence it came from. Unknown fields stay NULL (D11).
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(evidence) = 'object'),
  field_notes jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(field_notes) = 'object'),
  extraction jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(extraction) = 'object'),
  -- The extracted text of the solicitation (private to the organization; used for requirements and drafting).
  source_text text CHECK (length(source_text) <= 400000),
  link_status text NOT NULL DEFAULT 'unchecked' CHECK (link_status IN ('unchecked', 'ok', 'failed')),
  link_checked_at timestamptz,
  catalog_opportunity_id uuid REFERENCES public.funding_opportunities(id) ON DELETE SET NULL,
  dedupe_key text,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT private_opportunities_amount_range CHECK (amount_min IS NULL OR amount_max IS NULL OR amount_min <= amount_max)
);
CREATE UNIQUE INDEX IF NOT EXISTS private_opportunities_company_dedupe_uidx ON public.private_opportunities (company_id, dedupe_key);
CREATE INDEX IF NOT EXISTS private_opportunities_company_idx ON public.private_opportunities (company_id, created_at DESC);

ALTER TABLE public.private_opportunities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.private_opportunities FROM anon, authenticated;
GRANT SELECT, DELETE ON public.private_opportunities TO authenticated;
-- Members may correct what was extracted; provenance, link status and the catalog link stay server-owned.
GRANT UPDATE (title, opportunity_number, provider_name, provider_type, category, solicitation_type, summary, eligibility_text,
  application_instructions, submission_method, submission_email, official_source_url, application_url, amount_min, amount_max,
  close_date, close_time, close_timezone, is_rolling, questions_due_date, geo_scope, geo_states, geo_county_fips, geo_cities,
  applicant_types, naics_codes, set_asides, ownership_requirements, registrations_required, required_documents,
  matching_required, matching_details, membership_required, membership_details, application_fee, application_fee_notes, archived)
  ON public.private_opportunities TO authenticated;
GRANT ALL ON public.private_opportunities TO service_role;
DROP POLICY IF EXISTS private_opportunities_read ON public.private_opportunities;
CREATE POLICY private_opportunities_read ON public.private_opportunities FOR SELECT TO authenticated
  USING (app_private.is_company_member(company_id, auth.uid()));
DROP POLICY IF EXISTS private_opportunities_update ON public.private_opportunities;
CREATE POLICY private_opportunities_update ON public.private_opportunities FOR UPDATE TO authenticated
  USING (app_private.company_role(company_id, auth.uid()) IN ('owner','admin','grant_manager','grant_writer'))
  WITH CHECK (app_private.company_role(company_id, auth.uid()) IN ('owner','admin','grant_manager','grant_writer'));
DROP POLICY IF EXISTS private_opportunities_delete ON public.private_opportunities;
CREATE POLICY private_opportunities_delete ON public.private_opportunities FOR DELETE TO authenticated
  USING (app_private.company_role(company_id, auth.uid()) IN ('owner','admin','grant_manager'));

-- Dedupe key (same rule as the catalog), the matching public listing if there is one, and re-check after link edits.
CREATE OR REPLACE FUNCTION app_private.private_opportunity_before_write()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  NEW.dedupe_key := app_private.opportunity_dedupe_key(NEW.opportunity_number, NEW.title, NEW.provider_name, NEW.close_date, NEW.category);
  SELECT o.id INTO NEW.catalog_opportunity_id FROM public.funding_opportunities o
   WHERE o.dedupe_key = NEW.dedupe_key
      OR (NEW.application_url IS NOT NULL AND o.application_url = NEW.application_url)
   ORDER BY (o.dedupe_key = NEW.dedupe_key) DESC LIMIT 1;
  IF TG_OP = 'UPDATE' AND (NEW.application_url IS DISTINCT FROM OLD.application_url OR NEW.official_source_url IS DISTINCT FROM OLD.official_source_url)
     AND NEW.link_checked_at IS NOT DISTINCT FROM OLD.link_checked_at THEN
    NEW.link_status := 'unchecked';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_private_opportunities_before_write ON public.private_opportunities;
CREATE TRIGGER trg_private_opportunities_before_write BEFORE INSERT OR UPDATE ON public.private_opportunities
  FOR EACH ROW EXECUTE FUNCTION app_private.private_opportunity_before_write();

-- ---------------------------------------------------------------------------------------------------------------------
-- Eligibility: one rule set for catalog and private listings. The body is the Phase 6 assess_eligibility, unchanged,
-- taking the listing as a row instead of an id.
CREATE OR REPLACE FUNCTION app_private.assess_eligibility_for(_company_id uuid, o public.funding_opportunities)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  p public.applicant_profiles;
  c public.companies;
  checks jsonb := '[]'::jsonb;
  reg text;
  rstat text;
  certs text[];
  naics text[];
  ptypes text[];
  pstates text[];
  overall text;
  days int;
  cert_for jsonb := '{"sdvosb":"sdvosb","wosb":"wosb","edwosb":"edwosb","hubzone":"hubzone","sba_8a":"sba_8a","vosb":"vosb"}';
  own_names jsonb := '{"women_owned":"women-owned","minority_owned":"minority-owned","black_owned":"Black-owned","veteran_owned":"veteran-owned",
    "service_disabled_veteran_owned":"service-disabled-veteran-owned","hispanic_owned":"Hispanic-owned","asian_owned":"Asian-owned",
    "native_owned":"Native-owned","lgbtq_owned":"LGBTQ-owned","disability_owned":"disability-owned","rural":"rural","low_income_community":"low-income community"}';
  confirmed_only CONSTANT text := 'ai_suggestion';
BEGIN
  SELECT * INTO c FROM public.companies WHERE id = _company_id;
  SELECT * INTO p FROM public.applicant_profiles WHERE company_id = _company_id;
  IF c.id IS NULL OR o.id IS NULL THEN RETURN NULL; END IF;

  -- Facts that are unconfirmed AI suggestions don't count.
  ptypes := CASE WHEN p.field_provenance #>> '{applicant_types,source}' = confirmed_only AND coalesce((p.field_provenance #>> '{applicant_types,confirmed}')::boolean, false) = false
                 THEN '{}' ELSE coalesce(p.applicant_types, '{}') END;
  naics  := CASE WHEN p.field_provenance #>> '{naics_codes,source}' = confirmed_only AND coalesce((p.field_provenance #>> '{naics_codes,confirmed}')::boolean, false) = false
                 THEN '{}' ELSE coalesce(p.naics_codes, '{}') END;
  certs  := coalesce(p.certifications, '{}') || ARRAY(SELECT k FROM jsonb_each(coalesce(p.registrations, '{}')) e(k, v) WHERE v ->> 'status' = 'active');
  pstates := ARRAY(SELECT DISTINCT s FROM unnest(coalesce(p.states_served, '{}') || CASE WHEN p.hq_state IS NULL THEN '{}'::text[] ELSE ARRAY[p.hq_state] END) s);

  -- 1. Listing status and deadline
  days := CASE WHEN o.close_date IS NULL THEN NULL ELSE o.close_date - current_date END;
  checks := checks || jsonb_build_object('key', 'status', 'label', 'Open for applications',
    'status', CASE WHEN o.verification_status IN ('closed','expired','withdrawn') THEN 'fail'
                   WHEN o.verification_status IN ('verified_open','rolling','deadline_changed') AND (days IS NULL OR days >= 0) THEN 'pass'
                   WHEN o.verification_status = 'upcoming' THEN 'info'
                   ELSE 'needs_confirmation' END,
    'detail', CASE WHEN o.verification_status IN ('closed','expired','withdrawn') THEN coalesce(o.status_reason, 'No longer accepting applications.')
                   WHEN o.verification_status = 'upcoming' THEN 'Announced; not open yet.'
                   WHEN days IS NOT NULL AND days BETWEEN 0 AND 6 THEN format('Due in %s day(s). Check whether there is enough time to prepare.', days)
                   WHEN o.verification_status IN ('verified_open','rolling','deadline_changed') THEN 'Confirmed open with the provider.'
                   ELSE 'Not yet confirmed with the provider.' END);

  -- 2. Applicant type
  checks := checks || jsonb_build_object('key', 'applicant_type', 'label', 'Applicant type',
    'status', CASE WHEN o.opportunity_kind = 'contract' AND cardinality(o.applicant_types) = 0 THEN 'not_applicable'
                   WHEN cardinality(o.applicant_types) = 0 THEN 'needs_confirmation'
                   WHEN 'unrestricted' = ANY(o.applicant_types) THEN 'pass'
                   WHEN cardinality(ptypes) = 0 THEN 'needs_confirmation'
                   WHEN o.applicant_types && ptypes THEN 'pass'
                   WHEN 'individual' = ANY(o.applicant_types) AND c.profile_kind = 'individual' THEN 'pass'
                   ELSE 'fail' END,
    'detail', CASE WHEN o.opportunity_kind = 'contract' AND cardinality(o.applicant_types) = 0 THEN 'Open to qualified vendors; see the solicitation.'
                   WHEN cardinality(o.applicant_types) = 0 THEN 'The provider hasn''t published who can apply.'
                   WHEN cardinality(ptypes) = 0 THEN 'Add your applicant type to the profile.'
                   ELSE 'Eligible applicants: ' || array_to_string(o.applicant_types, ', ') END);

  -- 3. Geography
  checks := checks || jsonb_build_object('key', 'geography', 'label', 'Location',
    'status', CASE WHEN o.geo_scope = 'national' THEN 'pass'
                   WHEN o.geo_scope = 'unknown' THEN 'needs_confirmation'
                   WHEN cardinality(pstates) = 0 THEN 'needs_confirmation'
                   WHEN NOT (o.geo_states && pstates) THEN CASE WHEN o.opportunity_kind = 'contract' THEN 'info' ELSE 'fail' END
                   WHEN o.geo_scope = 'county' AND NOT (o.geo_county_fips && (coalesce(p.counties_served, '{}') || CASE WHEN p.hq_county_fips IS NULL THEN '{}'::text[] ELSE ARRAY[p.hq_county_fips] END)) THEN 'needs_confirmation'
                   WHEN o.geo_scope = 'city' AND NOT (o.geo_cities && (coalesce(p.cities_served, '{}') || CASE WHEN p.hq_city IS NULL THEN '{}'::text[] ELSE ARRAY[lower(p.hq_city)] END)) THEN 'needs_confirmation'
                   ELSE 'pass' END,
    'detail', CASE WHEN o.geo_scope = 'national' THEN 'Open nationwide.'
                   WHEN o.opportunity_kind = 'contract' AND NOT (o.geo_states && pstates) AND cardinality(pstates) > 0 THEN
                     'Work is for a buyer in ' || array_to_string(o.geo_states, ', ') || '. Out-of-state vendors can usually respond; check the solicitation.'
                   WHEN cardinality(pstates) = 0 THEN 'Add where you are located and where you serve.'
                   ELSE 'Limited to ' || coalesce(nullif(array_to_string(o.geo_states, ', '), ''), 'an unpublished area') || '.' END);

  -- 4. Required registrations
  FOREACH reg IN ARRAY o.registrations_required LOOP
    rstat := coalesce(p.registrations #>> ARRAY[reg, 'status'], 'unknown');
    checks := checks || jsonb_build_object('key', 'registration:' || reg, 'label', coalesce((SELECT name FROM public.registration_catalog WHERE key = reg), reg),
      'status', CASE rstat WHEN 'active' THEN 'pass' WHEN 'unknown' THEN 'needs_confirmation' ELSE 'action_needed' END,
      'detail', CASE rstat WHEN 'active' THEN 'Active.' WHEN 'in_progress' THEN 'In progress; it must be active before you submit.'
                           WHEN 'expired' THEN 'Expired; renew before you submit.' WHEN 'none' THEN 'Required; register before you submit (free).'
                           ELSE 'Tell us whether this registration is active.' END,
      'action_url', (SELECT official_url FROM public.registration_catalog WHERE key = reg));
  END LOOP;

  -- 5. Set-asides that require a certification
  FOREACH reg IN ARRAY o.set_asides LOOP
    IF cert_for ? reg THEN
      checks := checks || jsonb_build_object('key', 'set_aside:' || reg, 'label', 'Set-aside: ' || upper(reg),
        'status', CASE WHEN (cert_for ->> reg) = ANY(certs) THEN 'pass' ELSE 'fail' END,
        'detail', CASE WHEN (cert_for ->> reg) = ANY(certs) THEN 'Your certification is on file.'
                       ELSE 'Only certified firms can be the prime contractor. Teaming as a subcontractor may still be possible.' END,
        'action_url', (SELECT official_url FROM public.registration_catalog WHERE key = cert_for ->> reg));
    ELSIF reg = 'total_small_business' THEN
      checks := checks || jsonb_build_object('key', 'set_aside:small_business', 'label', 'Small-business set-aside', 'status', 'needs_confirmation',
        'detail', 'Confirm you are small under the SBA size standard for this NAICS code.');
    ELSIF reg = 'inclusion_plan' THEN
      checks := checks || jsonb_build_object('key', 'set_aside:inclusion_plan', 'label', 'Inclusion plan', 'status', 'action_needed',
        'detail', 'The response must include a Washington inclusion plan (diverse-business participation).');
    END IF;
  END LOOP;

  -- 6. Ownership requirements (e.g., women-owned programs)
  FOREACH reg IN ARRAY o.ownership_requirements LOOP
    checks := checks || jsonb_build_object('key', 'ownership:' || reg, 'label', 'Ownership: ' || coalesce(own_names ->> reg, reg),
      'status', CASE WHEN reg = ANY(coalesce(p.ownership, '{}')) THEN 'pass' WHEN cardinality(coalesce(p.ownership, '{}')) = 0 THEN 'needs_confirmation' ELSE 'fail' END,
      'detail', CASE WHEN reg = ANY(coalesce(p.ownership, '{}')) THEN 'Matches your profile.' ELSE 'Required by the provider.' END);
  END LOOP;

  -- 7. NAICS (contracts and grants that publish codes)
  IF cardinality(o.naics_codes) > 0 THEN
    checks := checks || jsonb_build_object('key', 'naics', 'label', 'NAICS code ' || array_to_string(o.naics_codes, ', '),
      'status', CASE WHEN o.naics_codes && naics THEN 'pass'
                     WHEN EXISTS (SELECT 1 FROM unnest(o.naics_codes) a, unnest(naics) b WHERE left(a, 4) = left(b, 4)) THEN 'needs_confirmation'
                     WHEN cardinality(naics) = 0 THEN 'needs_confirmation'
                     ELSE 'info' END,
      'detail', CASE WHEN o.naics_codes && naics THEN 'Matches one of your NAICS codes.'
                     WHEN cardinality(naics) = 0 THEN 'Add your NAICS codes to the profile.'
                     ELSE 'Outside your listed NAICS codes; you may still respond if you can do the work.' END);
  END IF;

  -- 8. Costs and other obligations
  IF o.matching_required THEN
    checks := checks || jsonb_build_object('key', 'matching', 'label', 'Matching funds', 'status', 'action_needed',
      'detail', coalesce(o.matching_details, 'The provider requires matching funds.'));
  END IF;
  IF o.membership_required THEN
    checks := checks || jsonb_build_object('key', 'membership', 'label', 'Membership', 'status', 'action_needed',
      'detail', coalesce(o.membership_details, 'Membership is required to apply.'));
  END IF;
  IF coalesce(o.application_fee, 0) > 0 THEN
    checks := checks || jsonb_build_object('key', 'fee', 'label', 'Application fee', 'status', 'info',
      'detail', format('The provider charges $%s. %s', o.application_fee, coalesce(o.application_fee_notes, '')));
  END IF;

  overall := CASE WHEN checks @> '[{"status":"fail"}]' THEN 'not_eligible'
                  WHEN checks @> '[{"status":"needs_confirmation"}]' THEN 'needs_review'
                  WHEN checks @> '[{"status":"action_needed"}]' THEN 'eligible_with_actions'
                  ELSE 'eligible' END;
  RETURN jsonb_build_object('company_id', c.id, 'opportunity_id', o.id, 'overall', overall, 'checks', checks,
    'profile_complete', p.company_id IS NOT NULL AND cardinality(ptypes) > 0 AND cardinality(pstates) > 0,
    'note', 'Deterministic checks against published requirements. AI analysis never overrides a failed requirement.');
END;
$$;REVOKE ALL ON FUNCTION app_private.assess_eligibility_for(uuid, public.funding_opportunities) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.assess_eligibility_for(uuid, public.funding_opportunities) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.assess_eligibility(_company_id uuid, _opportunity_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT app_private.assess_eligibility_for(_company_id, o) FROM public.funding_opportunities o WHERE o.id = _opportunity_id;
$$;
REVOKE ALL ON FUNCTION public.assess_eligibility(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assess_eligibility(uuid, uuid) TO authenticated, service_role;

-- A private listing seen through the catalog's shape. Its status is never "confirmed by the provider": a subscriber's
-- import is not provider confirmation, so the open-for-applications check reads "not yet confirmed" until the deadline
-- passes (then it fails as expired).
CREATE OR REPLACE FUNCTION app_private.private_as_catalog_row(p public.private_opportunities)
RETURNS public.funding_opportunities
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT jsonb_populate_record(NULL::public.funding_opportunities,
    (to_jsonb(p) - 'requirements' - 'evidence' - 'extraction' - 'source_text' - 'origin' - 'origin_url' - 'origin_document_id'
                 - 'link_status' - 'link_checked_at' - 'catalog_opportunity_id' - 'archived' - 'company_id' - 'created_by'
                 - 'submission_email')
    || jsonb_build_object(
         'verification_status', CASE WHEN p.close_date < current_date THEN 'expired' ELSE 'verification_pending' END,
         'status_reason', CASE WHEN p.close_date < current_date THEN 'The deadline in the imported document has passed.' END,
         'certifications_required', '{}'::text[], 'industries', '{}'::text[], 'funding_categories', '{}'::text[],
         'cfda_numbers', '{}'::text[], 'geo_zips', '{}'::text[], 'psc_codes', '{}'::text[]));
$$;
REVOKE ALL ON FUNCTION app_private.private_as_catalog_row(public.private_opportunities) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.private_as_catalog_row(public.private_opportunities) TO authenticated, service_role;

-- Eligibility of a private listing for the organization that owns it (RLS: only its members can see the row).
CREATE OR REPLACE FUNCTION public.assess_private_opportunity(_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT app_private.assess_eligibility_for(p.company_id, app_private.private_as_catalog_row(p)) || jsonb_build_object('private', true)
    FROM public.private_opportunities p WHERE p.id = _id;
$$;
REVOKE ALL ON FUNCTION public.assess_private_opportunity(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assess_private_opportunity(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- Email intake. The feature is off until the founder configures an inbound domain (INTAKE_EMAIL_DOMAIN) and the provider
-- webhook secret; the tables exist so organizations can create their address ahead of time.
CREATE TABLE IF NOT EXISTS public.intake_addresses (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE CHECK (token ~ '^[a-z2-7]{16}$'),
  enabled boolean NOT NULL DEFAULT true,
  -- Extra senders allowed besides the organization's members: exact addresses or "@agency.gov" domains.
  allowed_senders text[] NOT NULL DEFAULT '{}' CHECK (cardinality(allowed_senders) <= 50),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.intake_addresses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.intake_addresses FROM anon, authenticated;
GRANT SELECT ON public.intake_addresses TO authenticated;
GRANT ALL ON public.intake_addresses TO service_role;
DROP POLICY IF EXISTS intake_addresses_read ON public.intake_addresses;
CREATE POLICY intake_addresses_read ON public.intake_addresses FOR SELECT TO authenticated
  USING (app_private.company_role(company_id, auth.uid()) IN ('owner','admin','grant_manager'));

CREATE TABLE IF NOT EXISTS public.inbound_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'resend',
  provider_message_id text NOT NULL,
  from_address text,
  subject text,
  received_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'rejected_sender', 'unknown_address', 'not_opportunity',
    'processed', 'duplicate', 'failed')),
  status_detail text,
  classification jsonb NOT NULL DEFAULT '{}'::jsonb,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  private_opportunity_id uuid REFERENCES public.private_opportunities(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_message_id)
);
CREATE INDEX IF NOT EXISTS inbound_messages_company_idx ON public.inbound_messages (company_id, received_at DESC);
ALTER TABLE public.inbound_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inbound_messages FROM anon, authenticated;
GRANT SELECT ON public.inbound_messages TO authenticated;
GRANT ALL ON public.inbound_messages TO service_role;
DROP POLICY IF EXISTS inbound_messages_read ON public.inbound_messages;
CREATE POLICY inbound_messages_read ON public.inbound_messages FOR SELECT TO authenticated
  USING (company_id IS NOT NULL AND app_private.is_company_member(company_id, auth.uid()));

ALTER TABLE public.private_opportunities
  ADD COLUMN IF NOT EXISTS inbound_message_id uuid REFERENCES public.inbound_messages(id) ON DELETE SET NULL;

-- Create, re-enable/disable or change the allowed senders of an organization's address (owner/admin/grant manager).
CREATE OR REPLACE FUNCTION public.set_intake_address(_company_id uuid, _enabled boolean DEFAULT true, _allowed_senders text[] DEFAULT NULL)
RETURNS public.intake_addresses
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  r public.intake_addresses;
  s text;
  clean text[] := '{}';
BEGIN
  IF auth.uid() IS NULL OR coalesce(app_private.company_role(_company_id, auth.uid())::text, '') NOT IN ('owner','admin','grant_manager') THEN
    RAISE EXCEPTION 'Only an Owner, Admin or Grant Manager can manage the intake address' USING ERRCODE = '42501';
  END IF;
  FOREACH s IN ARRAY coalesce(_allowed_senders, '{}') LOOP
    s := lower(btrim(s));
    IF s !~ '^([^@\s<>]+@[a-z0-9.-]+\.[a-z]{2,}|@[a-z0-9.-]+\.[a-z]{2,})$' THEN
      RAISE EXCEPTION 'Not an email address or @domain: %', s USING ERRCODE = '22023';
    END IF;
    clean := array_append(clean, s);
  END LOOP;
  INSERT INTO public.intake_addresses (company_id, token, enabled, allowed_senders, created_by)
  VALUES (_company_id, translate(substr(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 1, 16), '0189', 'wxyz'), _enabled, clean, auth.uid())
  ON CONFLICT (company_id) DO UPDATE SET enabled = EXCLUDED.enabled,
    allowed_senders = CASE WHEN _allowed_senders IS NULL THEN public.intake_addresses.allowed_senders ELSE EXCLUDED.allowed_senders END,
    updated_at = now()
  RETURNING * INTO r;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.set_intake_address(uuid, boolean, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_intake_address(uuid, boolean, text[]) TO authenticated;

-- The intake function's routing decision (service role): which organization an address belongs to, and whether this
-- sender may deliver to it. Members' sign-in emails are always allowed.
CREATE OR REPLACE FUNCTION public.intake_route(_to text, _from text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  tok text := lower(substring(_to FROM '(?i)\+([a-z2-7]{16})@'));
  f text := lower(btrim(coalesce(substring(_from FROM '<([^<>]+)>'), _from, '')));
  a public.intake_addresses;
BEGIN
  IF tok IS NULL THEN RETURN jsonb_build_object('company_id', NULL, 'accepted', false, 'reason', 'unknown_address'); END IF;
  SELECT * INTO a FROM public.intake_addresses WHERE token = tok;
  IF NOT FOUND OR NOT a.enabled THEN RETURN jsonb_build_object('company_id', a.company_id, 'accepted', false, 'reason', 'unknown_address'); END IF;
  IF f = ANY (a.allowed_senders) OR ('@' || split_part(f, '@', 2)) = ANY (a.allowed_senders)
     OR EXISTS (SELECT 1 FROM public.company_members m JOIN auth.users u ON u.id = m.user_id
                 WHERE m.company_id = a.company_id AND lower(u.email) = f)
     OR EXISTS (SELECT 1 FROM public.companies c JOIN auth.users u ON u.id = c.owner_id WHERE c.id = a.company_id AND lower(u.email) = f) THEN
    RETURN jsonb_build_object('company_id', a.company_id, 'accepted', true, 'has_access', app_private.company_has_access(a.company_id));
  END IF;
  RETURN jsonb_build_object('company_id', a.company_id, 'accepted', false, 'reason', 'rejected_sender');
END $$;
REVOKE ALL ON FUNCTION public.intake_route(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.intake_route(text, text) TO service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- Briefings: list what each organization imported or received in the last day (with its eligibility outcome).
CREATE OR REPLACE FUNCTION app_private.briefing_add_private()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  NEW.content := coalesce(NEW.content, '{}'::jsonb) || jsonb_build_object('new_private', coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'provider', p.provider_name, 'origin', p.origin,
             'close_date', p.close_date, 'eligibility',
             app_private.assess_eligibility_for(p.company_id, app_private.private_as_catalog_row(p)) ->> 'overall') ORDER BY p.created_at DESC)
      FROM (SELECT * FROM public.private_opportunities
             WHERE company_id = NEW.company_id AND NOT archived AND created_at > now() - interval '26 hours'
               AND (close_date IS NULL OR close_date >= current_date)
             ORDER BY created_at DESC LIMIT 10) p), '[]'::jsonb));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_daily_briefings_private ON public.daily_briefings;
CREATE TRIGGER trg_daily_briefings_private BEFORE INSERT OR UPDATE OF content ON public.daily_briefings
  FOR EACH ROW EXECUTE FUNCTION app_private.briefing_add_private();
