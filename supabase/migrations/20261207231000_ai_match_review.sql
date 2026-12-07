-- Stage 2 of matching: AI review of each organization's best deterministic matches (PROJECT_REQUIREMENTS §9.5, D9).
-- The AI explains relevance and may nudge ranking *within* what the deterministic rules allow. It can never:
--   * change eligibility, the tier, or the deterministic score (only a separate bounded ai_adjust of -10..+10),
--   * review a match that a mandatory requirement excluded (not_eligible / no_go / eligibility = not_eligible),
--   * raise a match it calls weak, or lower one it calls strong.
-- Evidence quotes are verified against the texts the AI was given (edge function match-review) before anything is stored.
-- Runs hourly at :55 (after briefing-prep at :50) within the AI budget (claim_ai_budget, feature 'matching').
--
-- ROLLBACK:
--   SELECT cron.unschedule('match-review') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'match-review');
--   DROP TRIGGER IF EXISTS trg_profile_matches_clear_ai ON public.profile_matches; DROP FUNCTION IF EXISTS app_private.clear_ai_review_when_excluded();
--   DROP FUNCTION IF EXISTS public.matches_for_ai_review(integer, integer), public.record_ai_review(uuid, uuid, jsonb);
--   ALTER TABLE public.profile_matches DROP COLUMN IF EXISTS ai_adjust, DROP COLUMN IF EXISTS ai_reviewed_at;

ALTER TABLE public.profile_matches
  ADD COLUMN IF NOT EXISTS ai_adjust smallint CHECK (ai_adjust BETWEEN -10 AND 10),
  ADD COLUMN IF NOT EXISTS ai_reviewed_at timestamptz;

-- Work list for the reviewer (service role): companies with access, each with its profile facts and up to _per_company
-- pursuable matches that were never reviewed or whose opportunity/profile changed since the last review.
CREATE OR REPLACE FUNCTION public.matches_for_ai_review(_per_company integer DEFAULT 8, _max_companies integer DEFAULT 25)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH todo AS (
    SELECT m.company_id, m.opportunity_id, m.score,
           row_number() OVER (PARTITION BY m.company_id ORDER BY m.score DESC, m.opportunity_id) AS rn
      FROM public.profile_matches m
      JOIN public.funding_opportunities o ON o.id = m.opportunity_id
      JOIN public.applicant_profiles p ON p.company_id = m.company_id
     WHERE m.is_current AND m.status <> 'dismissed'
       AND m.tier NOT IN ('not_eligible', 'no_go') AND m.eligibility IS DISTINCT FROM 'not_eligible'
       AND app_private.company_has_access(m.company_id)
       AND (m.ai_reviewed_at IS NULL OR m.ai_reviewed_at < o.updated_at OR m.ai_reviewed_at < p.updated_at)
  ), companies AS (
    SELECT company_id, max(score) AS best FROM todo WHERE rn <= greatest(1, least(_per_company, 20)) GROUP BY company_id
     ORDER BY best DESC LIMIT greatest(1, least(_max_companies, 200))
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'company_id', c.company_id,
    'profile', jsonb_build_object(
       'kind', co.profile_kind, 'applicant_types', p.applicant_types, 'services', p.services_summary,
       'planned_services_not_current', p.planned_services, 'capabilities', p.capabilities, 'focus_areas', p.focus_areas,
       'populations_served', p.populations_served, 'state', p.hq_state, 'states_served', p.states_served,
       'naics', (SELECT coalesce(jsonb_agg(n.code || ' ' || n.title), '[]') FROM public.ref_naics n WHERE n.code = ANY (p.naics_codes))),
    'matches', (SELECT jsonb_agg(jsonb_build_object(
       'opportunity_id', o.id, 'title', o.title, 'provider', o.provider_name, 'kind', o.opportunity_kind,
       'solicitation_type', o.solicitation_type, 'summary', left(o.summary, 1500), 'eligibility_text', left(o.eligibility_text, 800),
       'deterministic_tier', m.tier, 'deterministic_score', m.score, 'eligibility', m.eligibility, 'reasons', m.reasons) ORDER BY m.score DESC)
       FROM todo t JOIN public.profile_matches m ON m.company_id = t.company_id AND m.opportunity_id = t.opportunity_id
       JOIN public.funding_opportunities o ON o.id = t.opportunity_id
      WHERE t.company_id = c.company_id AND t.rn <= greatest(1, least(_per_company, 20)))
  ) ORDER BY c.best DESC), '[]')
  FROM companies c JOIN public.applicant_profiles p ON p.company_id = c.company_id JOIN public.companies co ON co.id = c.company_id;
$$;
REVOKE ALL ON FUNCTION public.matches_for_ai_review(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.matches_for_ai_review(integer, integer) TO service_role;

-- Store one validated review. The database re-checks every rule; it never touches tier, eligibility or score.
CREATE OR REPLACE FUNCTION public.record_ai_review(_company_id uuid, _opportunity_id uuid, _review jsonb)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  m public.profile_matches;
  rel text := _review ->> 'relevance';
  adj int := round(coalesce((_review ->> 'adjust')::numeric, 0));
  expl text := btrim(coalesce(_review ->> 'explanation', ''));
BEGIN
  SELECT * INTO m FROM public.profile_matches WHERE company_id = _company_id AND opportunity_id = _opportunity_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No such match' USING ERRCODE = 'P0002'; END IF;
  IF m.tier IN ('not_eligible', 'no_go') OR m.eligibility = 'not_eligible' THEN
    RAISE EXCEPTION 'AI review cannot apply to a match excluded by a mandatory requirement' USING ERRCODE = '42501';
  END IF;
  IF rel IS NULL OR rel NOT IN ('strong', 'moderate', 'weak', 'unclear') THEN RAISE EXCEPTION 'bad relevance %', rel USING ERRCODE = '22023'; END IF;
  IF length(expl) NOT BETWEEN 10 AND 600 THEN RAISE EXCEPTION 'explanation must be 10-600 characters' USING ERRCODE = '22023'; END IF;
  IF expl ~* '\m(guarantee[ds]?|will (be|get) (awarded|funded)|certain(ly)? (to )?(win|be awarded|eligible))\M' THEN
    RAISE EXCEPTION 'explanation promises an outcome' USING ERRCODE = '22023';
  END IF;
  adj := greatest(-10, least(10, adj));
  IF rel = 'weak' THEN adj := least(adj, 0); ELSIF rel = 'strong' THEN adj := greatest(adj, 0); ELSIF rel = 'unclear' THEN adj := 0; END IF;
  UPDATE public.profile_matches SET
    ai_adjust = adj,
    ai_reviewed_at = now(),
    ai_review = jsonb_build_object(
      'relevance', rel, 'explanation', expl,
      'concerns', coalesce((SELECT jsonb_agg(left(x, 200)) FROM (SELECT jsonb_array_elements_text(coalesce(_review -> 'concerns', '[]')) x LIMIT 3) c), '[]'),
      'evidence', coalesce((SELECT jsonb_agg(left(x, 200)) FROM (SELECT jsonb_array_elements_text(coalesce(_review -> 'evidence', '[]')) x LIMIT 3) e), '[]'),
      'model', left(_review ->> 'model', 80), 'reviewed_at', now())
  WHERE company_id = _company_id AND opportunity_id = _opportunity_id;
END $$;
REVOKE ALL ON FUNCTION public.record_ai_review(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_ai_review(uuid, uuid, jsonb) TO service_role;

-- If a later deterministic run excludes a match (profile or listing changed), its AI review is cleared immediately.
CREATE OR REPLACE FUNCTION app_private.clear_ai_review_when_excluded()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF (NEW.tier IN ('not_eligible', 'no_go') OR NEW.eligibility = 'not_eligible') AND (NEW.ai_review IS NOT NULL OR NEW.ai_adjust IS NOT NULL) THEN
    NEW.ai_review := NULL; NEW.ai_adjust := NULL; NEW.ai_reviewed_at := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_profile_matches_clear_ai ON public.profile_matches;
CREATE TRIGGER trg_profile_matches_clear_ai BEFORE INSERT OR UPDATE ON public.profile_matches
  FOR EACH ROW EXECUTE FUNCTION app_private.clear_ai_review_when_excluded();

-- Members may still change only status (the column grant from Phase 7 is unchanged); ai_* columns are server-owned.

SELECT cron.unschedule('match-review') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'match-review');
SELECT cron.schedule('match-review', '55 * * * *', $cmd$
  SELECT net.http_post(
    url := 'https://cespjhumhcutpqhnkbmk.supabase.co/functions/v1/match-review',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (SELECT secret FROM app_private.cron_secret WHERE id = 1)),
    body := '{"trigger":"cron"}'::jsonb);
$cmd$);
