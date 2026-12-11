-- Phase 7: per-profile matching, recommendation tiers, daily briefings / ready-to-apply lists and job monitoring
-- (PROJECT_REQUIREMENTS §9.5, §9.6, IMPLEMENTATION_PLAN Phase 7).
--
-- Stage 1 (this migration) is deterministic and runs entirely in the database every day (pg_cron, no HTTP, no secret):
--   relevance  = how many of the profile's distinctive words (services, capabilities, focus areas, populations, and the
--                official titles of its NAICS codes; never planned services) the opportunity uses, weighted by rarity in
--                the catalog (inverse document frequency) and doubled in the title;
--   + NAICS overlap, geography (county/city > state > national), award-size fit and time left before the deadline;
--   + the Phase 6 eligibility assessment for the best candidates. A failed published requirement can never be outranked.
-- Tiers (suggestions with reasons, never guarantees):
--   grants:    high_priority · good_possibility · long_shot · not_eligible
--   contracts: go · prepare (register first) · partner · subcontract (set-aside you don't hold) · no_go
-- Stage 2 (AI rerank of the top N within the AI budget) is optional and reads these rows; it never changes a not_eligible.
--
-- ROLLBACK:
--   SELECT cron.unschedule('daily-matching') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'daily-matching');
--   DROP FUNCTION IF EXISTS app_private.profile_phrases(uuid), public.job_health(), public.refresh_my_matches(uuid), public.match_opportunities(uuid, text[], integer),
--     public.get_daily_briefing(uuid), app_private.run_daily_matching(), app_private.build_daily_briefing(uuid),
--     app_private.refresh_matches(uuid), app_private.compute_matches(uuid, text[], integer), app_private.profile_terms(uuid);
--   DROP TABLE IF EXISTS public.daily_briefings, public.profile_matches, public.job_runs;

-- ---------------------------------------------------------------------------------------------------------------------
-- Job monitoring
CREATE TABLE IF NOT EXISTS public.job_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'partial', 'failed')),
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text
);
CREATE INDEX IF NOT EXISTS job_runs_job_started_idx ON public.job_runs (job, started_at DESC);
ALTER TABLE public.job_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.job_runs FROM anon, authenticated;
GRANT SELECT ON public.job_runs TO authenticated;
GRANT ALL ON public.job_runs TO service_role;
DROP POLICY IF EXISTS job_runs_platform_admin ON public.job_runs;
CREATE POLICY job_runs_platform_admin ON public.job_runs FOR SELECT TO authenticated USING (app_private.is_platform_admin(auth.uid()));

-- ---------------------------------------------------------------------------------------------------------------------
-- Stored recommendations (profile_matches; the legacy opportunity_matches table belongs to the old auto-import worker and is untouched) (one row per profile × opportunity, kept across runs so "new" and user choices persist)
CREATE TABLE IF NOT EXISTS public.profile_matches (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES public.funding_opportunities(id) ON DELETE CASCADE,
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  tier text NOT NULL CHECK (tier IN ('high_priority','good_possibility','long_shot','not_eligible','go','prepare','partner','subcontract','no_go')),
  eligibility text CHECK (eligibility IN ('eligible','eligible_with_actions','needs_review','not_eligible')),
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  actions jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_current boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'seen', 'saved', 'dismissed')),
  ai_review jsonb,
  first_matched_at timestamptz NOT NULL DEFAULT now(),
  last_matched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, opportunity_id)
);
CREATE INDEX IF NOT EXISTS profile_matches_current_idx ON public.profile_matches (company_id, is_current, score DESC);
ALTER TABLE public.profile_matches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profile_matches FROM anon, authenticated;
GRANT SELECT ON public.profile_matches TO authenticated;
GRANT UPDATE (status) ON public.profile_matches TO authenticated;   -- members may only save/dismiss/mark seen
GRANT ALL ON public.profile_matches TO service_role;
DROP POLICY IF EXISTS profile_matches_read ON public.profile_matches;
CREATE POLICY profile_matches_read ON public.profile_matches FOR SELECT TO authenticated
  USING (app_private.is_company_member(company_id, auth.uid()));
DROP POLICY IF EXISTS profile_matches_status ON public.profile_matches;
CREATE POLICY profile_matches_status ON public.profile_matches FOR UPDATE TO authenticated
  USING (app_private.is_company_member(company_id, auth.uid()))
  WITH CHECK (app_private.is_company_member(company_id, auth.uid()) AND app_private.company_has_access(company_id));

CREATE TABLE IF NOT EXISTS public.daily_briefings (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  briefing_date date NOT NULL,
  content jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, briefing_date)
);
ALTER TABLE public.daily_briefings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.daily_briefings FROM anon, authenticated;
GRANT SELECT ON public.daily_briefings TO authenticated;
GRANT ALL ON public.daily_briefings TO service_role;
DROP POLICY IF EXISTS daily_briefings_read ON public.daily_briefings;
CREATE POLICY daily_briefings_read ON public.daily_briefings FOR SELECT TO authenticated
  USING (app_private.is_company_member(company_id, auth.uid()));

-- ---------------------------------------------------------------------------------------------------------------------
-- The profile's distinctive words: lexeme → a readable word from the profile, and where it came from.
CREATE OR REPLACE FUNCTION app_private.profile_terms(_company_id uuid)
RETURNS TABLE (lexeme text, word text, src text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH p AS (SELECT * FROM public.applicant_profiles WHERE company_id = _company_id),
  texts AS (
    SELECT 'service'::text AS src, services_summary AS t FROM p
    UNION ALL SELECT 'service', array_to_string(capabilities, ', ') FROM p
    UNION ALL SELECT 'focus', array_to_string(focus_areas, ', ') FROM p
    UNION ALL SELECT 'population', array_to_string(populations_served, ', ') FROM p
    -- Official NAICS titles carry the industry vocabulary buyers use ("Commercial Printing", "Temporary Help Services").
    -- Unconfirmed AI-suggested codes don't count (D19).
    UNION ALL SELECT 'naics', n.title FROM p, unnest(p.naics_codes) c JOIN public.ref_naics n ON n.code = c
     WHERE NOT (p.field_provenance #>> '{naics_codes,source}' = 'ai_suggestion'
                AND coalesce((p.field_provenance #>> '{naics_codes,confirmed}')::boolean, false) = false)
  ),
  words AS (
    SELECT DISTINCT ON (lex) lex AS lexeme, w AS word, src
      FROM (SELECT t.src, lower(w) AS w, (SELECT l FROM unnest(to_tsvector('english', w)) x(l) LIMIT 1) AS lex
              FROM texts t, regexp_split_to_table(coalesce(t.t, ''), '[^A-Za-z0-9''-]+') w
             WHERE length(w) > 2) s
     WHERE lex IS NOT NULL AND length(lex) > 2
       -- Words that describe any organization or funding program, not what this one does.
       AND lex NOT IN ('servic','provid','offer','includ','support','general','other','work','busi','organ','solut','program',
                       'except','relat','activ','facil','product','oper','establish','nation','local','help','need','use',
                       'person','peopl','individu','compani','small','manag','profession','practic','qualiti','new','plan',
                       'team','grow','growth','build','connect','avail','customer','client','famili','communiti',
                       'develop','system','public','agenc','govern','strateg','corpor','digit','adult','young','singl','call',
                       'staff','older','live','pathway','assist','access','area','base','center','improv','increas','initi',
                       'level','region','resourc','sector','state','time','high','long','short','full','part','non','well',
                       'prepar','place','day','readi','legaci','role','opportun','approach','effort','outcom','practic')
     ORDER BY lex, CASE src WHEN 'service' THEN 0 WHEN 'naics' THEN 1 WHEN 'focus' THEN 2 ELSE 3 END, length(w)
  )
  SELECT lexeme, word, src FROM words;
$$;
REVOKE ALL ON FUNCTION app_private.profile_terms(uuid) FROM PUBLIC, anon, authenticated;

-- Multi-word phrases from the profile ("specimen collection", "temporary staffing", "promotional products"): the strong
-- signal. Single words only add supporting evidence.
CREATE OR REPLACE FUNCTION app_private.profile_phrases(_company_id uuid)
RETURNS TABLE (phrase text, src text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH p AS (SELECT * FROM public.applicant_profiles WHERE company_id = _company_id),
  chunks AS (
    SELECT 'service'::text AS src, c FROM p, regexp_split_to_table(coalesce(p.services_summary, '') || ',' || array_to_string(p.capabilities, ','),
                                                       '\s*(?:[,;:.\n•()]|\mand\M|\mor\M|\mincluding\M|\mfor\M|\mwith\M)\s*') c
    UNION ALL SELECT 'focus', c FROM p, unnest(p.focus_areas || p.populations_served) f, regexp_split_to_table(f, '\s*(?:[,;]|\mand\M)\s*') c
    UNION ALL SELECT 'naics', c FROM p, unnest(p.naics_codes) pc(c6) JOIN public.ref_naics n ON n.code = pc.c6,
                     regexp_split_to_table(regexp_replace(n.title, '\s*\([^)]*\)', '', 'g'), '\s*(?:,|\mand\M|\mfor\M|\mwith\M)\s*') c
     WHERE NOT (p.field_provenance #>> '{naics_codes,source}' = 'ai_suggestion'
                AND coalesce((p.field_provenance #>> '{naics_codes,confirmed}')::boolean, false) = false)
  )
  SELECT DISTINCT ON (lower(btrim(c))) lower(btrim(c)) AS phrase, src FROM chunks
   WHERE array_length(regexp_split_to_array(btrim(c), '\s+'), 1) BETWEEN 2 AND 4
     AND numnode(phraseto_tsquery('english', c)) >= 3          -- at least two content words after stop-word removal
     AND lower(btrim(c)) !~ '^(other|all other|general|services?)\M'
   ORDER BY lower(btrim(c)), CASE src WHEN 'service' THEN 0 WHEN 'naics' THEN 1 ELSE 2 END;
$$;
REVOKE ALL ON FUNCTION app_private.profile_phrases(uuid) FROM PUBLIC, anon, authenticated;

-- Core scoring. SECURITY DEFINER with no caller checks: only reachable through the guarded public wrappers and the job.
CREATE OR REPLACE FUNCTION app_private.compute_matches(_company_id uuid, _kinds text[] DEFAULT NULL, _limit integer DEFAULT 60)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$   -- VOLATILE: uses temp work tables
DECLARE
  p public.applicant_profiles;
  c public.companies;
  ptypes text[];
  pnaics text[];
  pstates text[];
  pcounties text[];
  pcities text[];
  kinds text[];
  n_docs numeric;
  research_profile boolean;
  out jsonb;
BEGIN
  SELECT * INTO c FROM public.companies WHERE id = _company_id;
  SELECT * INTO p FROM public.applicant_profiles WHERE company_id = _company_id;
  IF c.id IS NULL OR p.company_id IS NULL THEN RETURN '[]'::jsonb; END IF;

  ptypes := CASE WHEN p.field_provenance #>> '{applicant_types,source}' = 'ai_suggestion'
                  AND coalesce((p.field_provenance #>> '{applicant_types,confirmed}')::boolean, false) = false THEN '{}' ELSE p.applicant_types END;
  pnaics := CASE WHEN p.field_provenance #>> '{naics_codes,source}' = 'ai_suggestion'
                  AND coalesce((p.field_provenance #>> '{naics_codes,confirmed}')::boolean, false) = false THEN '{}' ELSE p.naics_codes END;
  pstates := ARRAY(SELECT DISTINCT s FROM unnest(p.states_served || CASE WHEN p.hq_state IS NULL THEN '{}'::text[] ELSE ARRAY[p.hq_state] END) s);
  pcounties := ARRAY(SELECT DISTINCT s FROM unnest(p.counties_served || CASE WHEN p.hq_county_fips IS NULL THEN '{}'::text[] ELSE ARRAY[p.hq_county_fips] END) s);
  pcities := ARRAY(SELECT DISTINCT lower(s) FROM unnest(p.cities_served || CASE WHEN p.hq_city IS NULL THEN '{}'::text[] ELSE ARRAY[p.hq_city] END) s);
  research_profile := p.applicant_types && ARRAY['researcher','public_higher_ed','private_higher_ed']
                      OR coalesce(p.services_summary, '') ~* '\mresearch'
                      OR p.naics_codes && ARRAY['541713','541714','541715','541720'];
  kinds := ARRAY(SELECT k FROM unnest(CASE WHEN cardinality(p.interests) = 0 THEN ARRAY['grant','contract'] ELSE p.interests END) k
                  WHERE _kinds IS NULL OR k = ANY(_kinds));

  CREATE TEMP TABLE IF NOT EXISTS _cand (id uuid PRIMARY KEY, pre int, rel int, naics_pts int, geo_pts int, adj int, reasons jsonb) ON COMMIT DROP;
  TRUNCATE _cand;

  -- Candidates: open, rolling, changed or announced; not past due; not high-risk; the profile's kinds, geography and type.
  CREATE TEMP TABLE IF NOT EXISTS _pool ON COMMIT DROP AS SELECT id FROM public.funding_opportunities WHERE false;
  TRUNCATE _pool;
  INSERT INTO _pool
  SELECT o.id FROM public.funding_opportunities o
   WHERE o.verification_status IN ('verified_open', 'rolling', 'deadline_changed', 'upcoming')
     AND (o.close_date IS NULL OR o.close_date >= current_date)
     AND o.legitimacy_risk <> 'high'
     AND NOT o.is_sample
     AND o.opportunity_kind = ANY(kinds)
     AND (o.geo_scope = 'national' OR o.geo_states && pstates OR cardinality(pstates) = 0)
     AND (cardinality(o.applicant_types) = 0 OR 'unrestricted' = ANY(o.applicant_types) OR cardinality(ptypes) = 0
          OR o.applicant_types && ptypes OR ('individual' = ANY(o.applicant_types) AND c.profile_kind = 'individual'));
  SELECT count(*) INTO n_docs FROM _pool;
  IF n_docs = 0 THEN RETURN '[]'::jsonb; END IF;

  -- Term weights: rarer words in the current pool weigh more; words in over a quarter of the pool are noise.
  CREATE TEMP TABLE IF NOT EXISTS _terms (lexeme text PRIMARY KEY, word text, src text, w numeric) ON COMMIT DROP;
  TRUNCATE _terms;
  INSERT INTO _terms
  SELECT t.lexeme, t.word, t.src, ln(n_docs / greatest(df, 1)) * CASE WHEN t.src IN ('service', 'naics') THEN 1.0 ELSE 0.7 END
    FROM app_private.profile_terms(_company_id) t,
         LATERAL (SELECT count(*) AS df FROM public.funding_opportunities o JOIN _pool USING (id)
                   WHERE o.search_tsv @@ to_tsquery('english', quote_literal(t.lexeme))) d
   WHERE d.df > 0 AND d.df <= greatest(n_docs * 0.25, 1);

  CREATE TEMP TABLE IF NOT EXISTS _phr (phrase text PRIMARY KEY, q tsquery, src text, w numeric) ON COMMIT DROP;
  TRUNCATE _phr;
  INSERT INTO _phr
  SELECT ph.phrase, phraseto_tsquery('english', ph.phrase), ph.src,
         (1.5 + ln(n_docs / greatest(d.df, 1))) * CASE WHEN ph.src IN ('service', 'naics') THEN 1.0 ELSE 0.7 END
    FROM app_private.profile_phrases(_company_id) ph,
         LATERAL (SELECT count(*) AS df FROM public.funding_opportunities o JOIN _pool USING (id)
                   WHERE o.search_tsv @@ phraseto_tsquery('english', ph.phrase)) d
   WHERE d.df > 0 AND d.df <= greatest(n_docs * 0.25, 1)
  ON CONFLICT DO NOTHING;

  INSERT INTO _cand
  SELECT o.id, 0,
         -- Long announcements mention almost every word; single-word evidence is discounted by document length.
         round(55 * (1 - exp(- (m.raw_title + (m.raw_body * 0.5 + ph.raw_body) / (1 + ln(1 + length(o.search_tsv) / 150.0)) + ph.raw_title) / 10.0)))::int,
         CASE WHEN o.naics_codes && pnaics THEN 25
              WHEN EXISTS (SELECT 1 FROM unnest(o.naics_codes) a, unnest(pnaics) b WHERE left(a, 4) = left(b, 4)) THEN 12 ELSE 0 END,
         CASE WHEN o.geo_county_fips && pcounties OR o.geo_cities && pcities THEN 10
              WHEN o.geo_states && pstates THEN 6
              WHEN o.geo_scope = 'national' THEN 3 ELSE 0 END,
         -- award fit and time left
         CASE WHEN p.award_min IS NOT NULL AND o.amount_max IS NOT NULL AND o.amount_max < p.award_min THEN -10 ELSE 0 END
         + CASE WHEN p.award_max IS NOT NULL AND o.amount_min IS NOT NULL AND o.amount_min > p.award_max THEN -5 ELSE 0 END
         + CASE WHEN o.close_date IS NOT NULL AND o.close_date - current_date < 3 THEN -15
                WHEN o.close_date IS NOT NULL AND o.close_date - current_date < 7 THEN -5 ELSE 0 END
         -- Research announcements (NIH R/U/K series, clinical trials, broad agency announcements) suit research
         -- organizations; a service provider can still choose them, but they don't lead the list.
         + CASE WHEN NOT research_profile AND (o.title ~* '\m(clinical trials?|research|BAA|broad agency announcement|basic and applied|R0[0-9]|R2[0-9]|R3[0-9]|R6[0-9]|U[0-9]{2}|K[0-9]{2}|P[0-9]{2}|SBIR|STTR)\M'
                                         OR o.opportunity_number ~* '^(RFA|PAR|PA)-') THEN -25 ELSE 0 END,
         jsonb_build_object('words', m.words, 'phrases', ph.phrases,
                            'research', NOT research_profile AND (o.title ~* '\m(clinical trials?|research|BAA|broad agency announcement|basic and applied|R0[0-9]|R2[0-9]|R3[0-9]|R6[0-9]|U[0-9]{2}|K[0-9]{2}|P[0-9]{2}|SBIR|STTR)\M'
                                         OR o.opportunity_number ~* '^(RFA|PAR|PA)-'))
    FROM public.funding_opportunities o JOIN _pool USING (id),
         LATERAL (
           SELECT coalesce(sum(t.w * CASE WHEN tl.l IS NOT NULL THEN 2 ELSE 1 END), 0) AS raw,
                  coalesce(sum(t.w * 1.5) FILTER (WHERE tl.l IS NOT NULL), 0) AS raw_title,
                  coalesce(sum(t.w) FILTER (WHERE tl.l IS NULL), 0) AS raw_body,
                  coalesce(jsonb_agg(t.word ORDER BY t.w * CASE WHEN tl.l IS NOT NULL THEN 2 ELSE 1 END DESC), '[]'::jsonb) AS words
             FROM _terms t
             JOIN unnest(tsvector_to_array(o.search_tsv)) dl(l) ON dl.l = t.lexeme
             LEFT JOIN unnest(tsvector_to_array(ts_filter(o.search_tsv, '{a}'))) tl(l) ON tl.l = t.lexeme
         ) m,
         LATERAL (
           SELECT coalesce(sum(x.w * CASE WHEN to_tsvector('english', o.title) @@ x.q THEN 2 ELSE 1 END), 0) AS raw,
                  coalesce(sum(x.w * 2) FILTER (WHERE to_tsvector('english', o.title) @@ x.q), 0) AS raw_title,
                  coalesce(sum(x.w) FILTER (WHERE NOT (to_tsvector('english', o.title) @@ x.q)), 0) AS raw_body,
                  coalesce(jsonb_agg(x.phrase ORDER BY x.w DESC), '[]'::jsonb) AS phrases
             FROM _phr x WHERE o.search_tsv @@ x.q
         ) ph
   WHERE ph.raw > 0 OR m.raw >= 6 OR o.naics_codes && pnaics;

  UPDATE _cand SET pre = rel + naics_pts + geo_pts + adj;

  -- Stage 1b: eligibility for the best candidates only, then final score and tier.
  WITH top AS (
    SELECT k.*, o.opportunity_kind AS kind, o.title, o.provider_name, o.solicitation_type, o.close_date, o.verification_status,
           o.amount_min, o.amount_max, o.total_funding, o.geo_scope, o.geo_states,
           public.assess_eligibility(_company_id, o.id) AS e
      FROM _cand k JOIN public.funding_opportunities o ON o.id = k.id
     ORDER BY k.pre DESC, o.close_date NULLS LAST
     LIMIT greatest(least(coalesce(_limit, 60), 200), 1) * 2
  ), scored AS (
    SELECT t.*,
           t.e ->> 'overall' AS overall,
           greatest(0, least(100, t.pre + CASE t.e ->> 'overall' WHEN 'eligible' THEN 15 WHEN 'eligible_with_actions' THEN 10
                                                            WHEN 'needs_review' THEN 5 ELSE 0 END)) AS score,
           jsonb_path_exists(t.e -> 'checks', '$[*] ? (@.key starts with "set_aside:" && @.status == "fail")') AS setaside_fail,
           jsonb_path_exists(t.e -> 'checks', '$[*] ? (@.status == "fail" && !(@.key starts with "set_aside:") && @.key != "geography")') AS hard_fail,
           jsonb_path_exists(t.e -> 'checks', '$[*] ? (@.key starts with "registration:" && @.status == "action_needed")') AS needs_registration,
           coalesce((SELECT jsonb_agg(jsonb_build_object('label', ch ->> 'label', 'detail', ch ->> 'detail', 'url', ch ->> 'action_url'))
                       FROM jsonb_array_elements(t.e -> 'checks') ch
                      WHERE ch ->> 'status' = 'action_needed'
                         OR (ch ->> 'key' LIKE 'registration:%' AND ch ->> 'status' = 'needs_confirmation')), '[]'::jsonb) AS actions
      FROM top t
  ), tiered AS (
    SELECT s.*,
           CASE WHEN s.kind = 'contract' THEN
                  CASE WHEN s.hard_fail THEN 'no_go'
                       WHEN s.setaside_fail THEN 'subcontract'
                       WHEN s.needs_registration AND s.score >= 40 THEN 'prepare'
                       WHEN s.score >= 60 AND s.overall IN ('eligible', 'eligible_with_actions', 'needs_review') THEN 'go'
                       WHEN s.score >= 35 THEN 'partner'
                       ELSE 'no_go' END
                ELSE
                  CASE WHEN s.overall = 'not_eligible' THEN 'not_eligible'
                       WHEN s.score >= 65 AND s.overall IN ('eligible', 'eligible_with_actions') THEN 'high_priority'
                       WHEN s.score >= 40 THEN 'good_possibility'
                       ELSE 'long_shot' END
           END AS tier
      FROM scored s
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'opportunity_id', id, 'title', title, 'provider_name', provider_name, 'opportunity_kind', kind,
           'solicitation_type', solicitation_type, 'close_date', close_date, 'verification_status', verification_status,
           'amount_min', amount_min, 'amount_max', amount_max, 'total_funding', total_funding,
           'score', score, 'tier', tier, 'eligibility', overall, 'actions', actions,
           'reasons', to_jsonb(array_remove(ARRAY[
              CASE WHEN jsonb_array_length(reasons -> 'phrases') > 0 THEN
                     'Matches your work: ' || (SELECT string_agg(x, ', ') FROM (SELECT jsonb_array_elements_text(reasons -> 'phrases') x LIMIT 4) y)
                   WHEN jsonb_array_length(reasons -> 'words') > 0 THEN
                     'Related terms: ' || (SELECT string_agg(x, ', ') FROM (SELECT jsonb_array_elements_text(reasons -> 'words') x LIMIT 5) y) END,
              CASE WHEN (reasons ->> 'research')::boolean THEN 'Research announcement; usually suits research organizations' END,
              CASE WHEN naics_pts = 25 THEN 'Listed under one of your NAICS codes'
                   WHEN naics_pts = 12 THEN 'Listed under a NAICS code in your industry group' END,
              CASE WHEN geo_pts = 10 THEN 'In your county or city'
                   WHEN geo_pts = 6 THEN 'In your state'
                   WHEN geo_pts = 3 THEN 'Open nationwide' END,
              CASE WHEN verification_status = 'upcoming' THEN 'Announced; not open yet' END,
              CASE WHEN close_date IS NOT NULL AND close_date - current_date < 7 THEN format('Due in %s day(s)', close_date - current_date) END,
              CASE WHEN adj <= -10 AND (close_date IS NULL OR close_date - current_date >= 3) THEN 'Award size is outside your preferred range' END,
              CASE WHEN setaside_fail THEN 'Set aside for a certification you don''t hold; teaming as a subcontractor may be possible' END,
              CASE WHEN needs_registration THEN 'Needs a registration before you can respond' END,
              CASE overall WHEN 'not_eligible' THEN 'A published requirement is not met'
                           WHEN 'needs_review' THEN 'Some requirements need your review' END
           ], NULL))
         ) ORDER BY (tier IN ('not_eligible', 'no_go')), score DESC, close_date NULLS LAST), '[]'::jsonb)
    INTO out
    FROM (SELECT * FROM tiered ORDER BY (tier IN ('not_eligible', 'no_go')), score DESC, close_date NULLS LAST
           LIMIT greatest(least(coalesce(_limit, 60), 200), 1)) f;
  RETURN out;
END;
$$;
REVOKE ALL ON FUNCTION app_private.compute_matches(uuid, text[], integer) FROM PUBLIC, anon, authenticated;

-- Live ranking for one of the caller's profiles (members only; NULL otherwise).
CREATE OR REPLACE FUNCTION public.match_opportunities(_company_id uuid, _kinds text[] DEFAULT NULL, _limit integer DEFAULT 40)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.is_company_member(_company_id, auth.uid()) OR NOT app_private.company_has_access(_company_id) THEN
    RETURN NULL;
  END IF;
  RETURN app_private.compute_matches(_company_id, _kinds, _limit);
END $$;
REVOKE ALL ON FUNCTION public.match_opportunities(uuid, text[], integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_opportunities(uuid, text[], integer) TO authenticated, service_role;

-- Store the current recommendations, keeping first-seen time and the user's save/dismiss choices.
CREATE OR REPLACE FUNCTION app_private.refresh_matches(_company_id uuid)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  res jsonb := app_private.compute_matches(_company_id, NULL, 80);
  run_at timestamptz := clock_timestamp();
  n integer;
BEGIN
  INSERT INTO public.profile_matches AS m (company_id, opportunity_id, score, tier, eligibility, reasons, actions, is_current, first_matched_at, last_matched_at)
  SELECT _company_id, (r ->> 'opportunity_id')::uuid, (r ->> 'score')::int, r ->> 'tier', r ->> 'eligibility', r -> 'reasons', r -> 'actions', true, run_at, run_at
    FROM jsonb_array_elements(res) r
  ON CONFLICT (company_id, opportunity_id) DO UPDATE
    SET score = EXCLUDED.score, tier = EXCLUDED.tier, eligibility = EXCLUDED.eligibility, reasons = EXCLUDED.reasons,
        actions = EXCLUDED.actions, is_current = true, last_matched_at = run_at;
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE public.profile_matches SET is_current = false
   WHERE company_id = _company_id AND is_current AND last_matched_at < run_at;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION app_private.refresh_matches(uuid) FROM PUBLIC, anon, authenticated;

-- Daily briefing: what's new, what's ready to apply, what's closing, and which missing registrations block the most matches.
CREATE OR REPLACE FUNCTION app_private.build_daily_briefing(_company_id uuid)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  prev timestamptz := (SELECT max(created_at) FROM public.daily_briefings WHERE company_id = _company_id AND briefing_date < current_date);
  item text := $q$jsonb_build_object('opportunity_id', o.id, 'title', o.title, 'provider_name', o.provider_name,
    'opportunity_kind', o.opportunity_kind, 'close_date', o.close_date, 'tier', m.tier, 'score', m.score, 'eligibility', m.eligibility)$q$;
  content jsonb;
BEGIN
  EXECUTE format($f$
    SELECT jsonb_build_object(
      'date', current_date,
      'counts', (SELECT jsonb_object_agg(tier, n) FROM (SELECT tier, count(*) n FROM public.profile_matches
                  WHERE company_id = $1 AND is_current AND status <> 'dismissed' GROUP BY tier) t),
      'new', coalesce((SELECT jsonb_agg(%1$s ORDER BY m.score DESC) FROM (SELECT * FROM public.profile_matches
                  WHERE company_id = $1 AND is_current AND status <> 'dismissed' AND tier NOT IN ('not_eligible', 'no_go')
                    AND first_matched_at > coalesce($2, '-infinity') ORDER BY score DESC LIMIT 10) m
                  JOIN public.funding_opportunities o ON o.id = m.opportunity_id), '[]'),
      'ready_to_apply', coalesce((SELECT jsonb_agg(%1$s ORDER BY o.close_date NULLS LAST, m.score DESC)
                  FROM public.profile_matches m JOIN public.funding_opportunities o ON o.id = m.opportunity_id
                 WHERE m.company_id = $1 AND m.is_current AND m.status <> 'dismissed'
                   AND m.tier IN ('high_priority', 'go') AND m.eligibility IN ('eligible', 'eligible_with_actions')
                   AND o.verification_status IN ('verified_open', 'rolling', 'deadline_changed')
                   AND (o.close_date IS NULL OR o.close_date - current_date >= 7)), '[]'),
      'closing_soon', coalesce((SELECT jsonb_agg(%1$s ORDER BY o.close_date)
                  FROM public.profile_matches m JOIN public.funding_opportunities o ON o.id = m.opportunity_id
                 WHERE m.company_id = $1 AND m.status <> 'dismissed' AND (m.is_current OR m.status = 'saved')
                   AND m.tier NOT IN ('not_eligible', 'no_go') AND o.close_date BETWEEN current_date AND current_date + 14
                   AND o.verification_status NOT IN ('closed', 'expired', 'withdrawn')), '[]'),
      'registration_gaps', coalesce((SELECT jsonb_agg(jsonb_build_object('label', g.label, 'url', g.url, 'matches', g.n) ORDER BY g.n DESC)
                  FROM (SELECT a ->> 'label' AS label, a ->> 'url' AS url, count(*) AS n
                          FROM public.profile_matches m, jsonb_array_elements(m.actions) a
                         WHERE m.company_id = $1 AND m.is_current AND m.status <> 'dismissed' AND a ->> 'url' IS NOT NULL
                         GROUP BY 1, 2) g), '[]'),
      'note', 'Recommendations are suggestions based on your profile and published requirements. Funders decide eligibility and awards.'
    )$f$, item)
  INTO content USING _company_id, prev;
  INSERT INTO public.daily_briefings (company_id, briefing_date, content) VALUES (_company_id, current_date, content)
  ON CONFLICT (company_id, briefing_date) DO UPDATE SET content = EXCLUDED.content, created_at = now();
  RETURN content;
END $$;
REVOKE ALL ON FUNCTION app_private.build_daily_briefing(uuid) FROM PUBLIC, anon, authenticated;

-- The daily job: every profile whose owner has access. One profile failing never stops the others; each failure is
-- retried once, then recorded. The run's status and per-profile errors are in job_runs.
CREATE OR REPLACE FUNCTION app_private.run_daily_matching()
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  run_id uuid;
  r record;
  ok int := 0;
  failed jsonb := '[]'::jsonb;
  matched int := 0;
  attempt int;
  n int;
  err text;
BEGIN
  INSERT INTO public.job_runs (job) VALUES ('daily-matching') RETURNING id INTO run_id;
  FOR r IN SELECT p.company_id FROM public.applicant_profiles p JOIN public.companies c ON c.id = p.company_id
            WHERE app_private.user_has_active_subscription(c.owner_id) ORDER BY p.company_id LOOP
    attempt := 0;
    LOOP
      attempt := attempt + 1;
      BEGIN
        n := app_private.refresh_matches(r.company_id);
        PERFORM app_private.build_daily_briefing(r.company_id);
        matched := matched + n; ok := ok + 1;
        EXIT;
      EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS err = MESSAGE_TEXT;
        IF attempt >= 2 THEN
          failed := failed || jsonb_build_object('company_id', r.company_id, 'error', left(err, 300));
          EXIT;
        END IF;
      END;
    END LOOP;
  END LOOP;
  UPDATE public.job_runs SET finished_at = clock_timestamp(),
         status = CASE WHEN jsonb_array_length(failed) = 0 THEN 'ok' WHEN ok > 0 THEN 'partial' ELSE 'failed' END,
         stats = jsonb_build_object('profiles_ok', ok, 'profiles_failed', jsonb_array_length(failed), 'matches', matched, 'failures', failed)
   WHERE id = run_id;
  RETURN run_id;
END $$;
REVOKE ALL ON FUNCTION app_private.run_daily_matching() FROM PUBLIC, anon, authenticated;

-- On-demand refresh for a profile (e.g. right after it is saved). Members with access; at most once per 5 minutes.
CREATE OR REPLACE FUNCTION public.refresh_my_matches(_company_id uuid)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE last timestamptz;
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.is_company_member(_company_id, auth.uid()) OR NOT app_private.company_has_access(_company_id) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT max(last_matched_at) INTO last FROM public.profile_matches WHERE company_id = _company_id;
  IF last IS NOT NULL AND last > now() - interval '5 minutes' THEN
    RETURN jsonb_build_object('refreshed', false, 'reason', 'Recommendations were refreshed less than 5 minutes ago.');
  END IF;
  PERFORM app_private.refresh_matches(_company_id);
  RETURN jsonb_build_object('refreshed', true, 'briefing', app_private.build_daily_briefing(_company_id));
END $$;
REVOKE ALL ON FUNCTION public.refresh_my_matches(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_my_matches(uuid) TO authenticated;

-- Platform-admin view of scheduled work: last runs per job, and discovery sources that are failing or overdue.
CREATE OR REPLACE FUNCTION public.job_health()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app_private.is_platform_admin(auth.uid()) THEN RAISE EXCEPTION 'Platform admins only' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'jobs', coalesce((SELECT jsonb_agg(j ORDER BY j ->> 'job') FROM (
        SELECT DISTINCT ON (job) jsonb_build_object('job', job, 'last_started_at', started_at, 'last_finished_at', finished_at,
               'status', status, 'stats', stats - 'failures', 'failures', stats -> 'failures',
               'overdue', started_at < now() - interval '26 hours') AS j
          FROM public.job_runs ORDER BY job, started_at DESC) x), '[]'),
    'sources', coalesce((SELECT jsonb_agg(jsonb_build_object('slug', slug, 'name', name, 'enabled', ingestion_enabled, 'schedule', schedule,
               'last_run_at', last_run_at, 'last_success_at', last_success_at, 'last_error', left(last_error, 300),
               'consecutive_failures', consecutive_failures, 'last_run_stats', last_run_stats,
               'attention', consecutive_failures > 0 OR (ingestion_enabled AND (last_success_at IS NULL OR last_success_at < now() -
                  CASE schedule WHEN 'hourly' THEN interval '6 hours' WHEN 'daily' THEN interval '2 days' WHEN 'weekly' THEN interval '9 days' ELSE interval '100 years' END))
             ) ORDER BY consecutive_failures DESC, slug) FROM public.funding_sources), '[]'),
    'ai_usage_24h', coalesce((SELECT jsonb_object_agg(feature, units) FROM (SELECT feature, sum(units) units FROM public.ai_usage_events
             WHERE created_at > now() - interval '24 hours' GROUP BY feature) u), '{}'::jsonb)
  );
END $$;
REVOKE ALL ON FUNCTION public.job_health() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_health() TO authenticated;

-- Daily at 13:23 UTC (early morning in the US), after the hourly discovery runs have refreshed the catalog.
SELECT cron.unschedule('daily-matching') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'daily-matching');
SELECT cron.schedule('daily-matching', '23 13 * * *', 'SELECT app_private.run_daily_matching()');
