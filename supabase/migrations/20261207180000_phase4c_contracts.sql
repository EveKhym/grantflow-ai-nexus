-- Phase 4c: Contracts & Projects in the shared catalog (PROJECT_REQUIREMENTS §9.2).
--   * Contract/solicitation fields; opportunity_kind (grant | contract) derived from category so the two can never disagree.
--   * Contracts deduplicate on issuer + solicitation number (agency reference numbers are not globally unique).
--   * Ingestion accepts the new fields; search filters by kind and returns solicitation facts.
--   * Sources: Washington WEBS (official State procurement system, public bid calendar) and SAM.gov (API key pending, B3).
--
-- ROLLBACK:
--   DELETE FROM public.funding_sources WHERE slug = 'wa-webs';
--   DROP FUNCTION IF EXISTS public.search_funding_opportunities(text, text[], text, text, boolean, text[], text[], text[], text[],
--     text[], text, numeric, date, text[], text[], text, integer, integer);   -- then re-run the Phase 3 definition
--   DROP FUNCTION IF EXISTS app_private.opportunity_dedupe_key(text, text, text, date, text);
--   ALTER TABLE public.funding_opportunities DROP COLUMN IF EXISTS opportunity_kind, DROP COLUMN IF EXISTS solicitation_type,
--     DROP COLUMN IF EXISTS issuing_office, DROP COLUMN IF EXISTS set_asides, DROP COLUMN IF EXISTS psc_codes,
--     DROP COLUMN IF EXISTS place_of_performance, DROP COLUMN IF EXISTS questions_due_date, DROP COLUMN IF EXISTS prebid_conference,
--     DROP COLUMN IF EXISTS submission_method_notes;

ALTER TABLE public.funding_opportunities
  ADD COLUMN IF NOT EXISTS opportunity_kind text GENERATED ALWAYS AS (CASE WHEN category = 'contract' THEN 'contract' ELSE 'grant' END) STORED,
  ADD COLUMN IF NOT EXISTS solicitation_type text CHECK (solicitation_type IS NULL OR solicitation_type IN ('rfp','rfq','ifb','rfi',
    'sources_sought','presolicitation','combined_synopsis','sole_source','special_notice','tender','rfa','other')),
  ADD COLUMN IF NOT EXISTS issuing_office text,
  ADD COLUMN IF NOT EXISTS set_asides text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS psc_codes text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS place_of_performance text,
  ADD COLUMN IF NOT EXISTS questions_due_date date,
  ADD COLUMN IF NOT EXISTS prebid_conference text,
  ADD COLUMN IF NOT EXISTS submission_method_notes text;
CREATE INDEX IF NOT EXISTS funding_opportunities_kind_status_idx ON public.funding_opportunities (opportunity_kind, verification_status, close_date);

-- Contracts: issuer + number (e.g. "RFQ296" at WA Lottery is not "RFQ296" elsewhere). Grants keep the Phase 3 key so
-- Federal Register leads still merge with Grants.gov records by opportunity number.
CREATE OR REPLACE FUNCTION app_private.opportunity_dedupe_key(_number text, _title text, _provider text, _close date, _category text)
RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN _category = 'contract' AND nullif(btrim(coalesce(_number, '')), '') IS NOT NULL
      THEN 'con:' || md5(lower(regexp_replace(coalesce(_provider, ''), '[^A-Za-z0-9]', '', 'g')) || '|' ||
                         lower(regexp_replace(_number, '[^A-Za-z0-9]', '', 'g')))
    ELSE app_private.opportunity_dedupe_key(_number, _title, _provider, _close)
  END
$$;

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
    'notification_timeline','contact_name','contact_email','contact_phone','faq_url','source_state',
    'solicitation_type','issuing_office','set_asides','psc_codes','place_of_performance','questions_due_date','prebid_conference','submission_method_notes'];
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
    key := app_private.opportunity_dedupe_key(rec.opportunity_number, rec.title, rec.provider_name, rec.close_date,
                                              coalesce(rec.category, 'grant'));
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

DROP FUNCTION IF EXISTS public.search_funding_opportunities(text, text[], text, text, boolean, text[], text[], text[], text[],
  text[], text, numeric, date, text[], text, integer, integer);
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
  _kinds text[] DEFAULT NULL,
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
       AND (_kinds IS NULL OR cardinality(_kinds) = 0 OR o.opportunity_kind = ANY(_kinds))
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
        'category', p.category, 'opportunity_kind', p.opportunity_kind, 'solicitation_type', p.solicitation_type,
        'opportunity_number', p.opportunity_number, 'summary', left(p.summary, 400), 'amount_min', p.amount_min, 'amount_max', p.amount_max,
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

INSERT INTO public.funding_sources (slug, name, category, access_method, trust_level, homepage_url, endpoint_url, terms_url,
  jurisdiction_states, licensing_status, licensing_notes, licensing_reviewed_at, technical_status, technical_notes,
  ingestion_enabled, schedule, cost_notes)
VALUES
  ('wa-webs', 'Washington WEBS bid calendar (State of Washington procurement)', 'state', 'official_page', 'official',
   'https://pr-webs-vendor.des.wa.gov', 'https://pr-webs-vendor.des.wa.gov/BidCalendar.aspx', 'https://des.wa.gov',
   '{WA}', 'public_domain',
   'Washington''s official electronic procurement system (Dept. of Enterprise Services). The bid calendar is public (no login); solicitation records are public records (RCW 42.56). Documents and responses require free WEBS vendor registration, which Synara links to and never bypasses.',
   now(), 'ok', 'Bid calendar returned HTTP 200 with organization filter on 2026-12-07; robots.txt not published (404). Fetched once a day, about one request per second.',
   true, 'daily', 'Free')
ON CONFLICT (slug) DO NOTHING;
UPDATE public.funding_sources SET technical_notes = 'Official API needs a free SAM.gov public API key (founder checklist B3). Contract opportunities are a core launch requirement (§9.2). The public bulk extract (sam.gov file extract, hundreds of MB) is too large for the edge runtime, so the API is used.'
 WHERE slug = 'sam-gov-opportunities';
