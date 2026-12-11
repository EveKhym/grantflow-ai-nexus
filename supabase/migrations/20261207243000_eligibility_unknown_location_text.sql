-- Eligibility wording fix: when a listing's location is unknown (geo_scope 'unknown' or no states), the Location check
-- already returns needs_confirmation, but for contracts its detail read "Work is for a buyer in . Out-of-state…". The
-- detail now says the location isn't stated. Status logic is unchanged; only the 'detail' text of the geography check.
-- Same body as 20261207240000 otherwise (CREATE OR REPLACE; signature and grants unchanged).
-- ROLLBACK: re-run the app_private.assess_eligibility_for definition from 20261207240000_private_opportunities_intake.sql.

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
                   WHEN o.geo_scope = 'unknown' OR cardinality(o.geo_states) = 0 THEN
                     'The listing doesn''t say where the work is or who may apply by location; check the solicitation.'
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
