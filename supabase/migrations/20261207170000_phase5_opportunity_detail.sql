-- Phase 5: one read for the opportunity detail page (PROJECT_REQUIREMENTS §8.6, §8.7, §8.8, §8.15).
-- SECURITY INVOKER: every row comes through the caller's own RLS (authenticated read on the catalog).
-- Internal provenance (raw payloads, hashes) and other users' reports are never returned.
--
-- ROLLBACK: DROP FUNCTION IF EXISTS public.get_funding_opportunity(uuid);

CREATE OR REPLACE FUNCTION public.get_funding_opportunity(_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'opportunity', to_jsonb(o) - 'search_tsv' - 'dedupe_key' - 'primary_source_id',
    'flags', coalesce((SELECT jsonb_agg(jsonb_build_object('flag', f.flag, 'severity', f.severity, 'details', f.details,
                                                           'origin', f.origin, 'created_at', f.created_at)
                                        ORDER BY CASE f.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 WHEN 'low' THEN 2 ELSE 3 END)
                         FROM public.opportunity_flags f WHERE f.opportunity_id = o.id AND f.resolved_at IS NULL), '[]'::jsonb),
    'sources', coalesce((SELECT jsonb_agg(jsonb_build_object('name', s.name, 'category', s.category, 'trust_level', s.trust_level,
                                                             'source_url', r.source_url, 'first_seen_at', r.first_seen_at,
                                                             'last_seen_at', r.last_seen_at)
                                          ORDER BY s.trust_level = 'official' DESC, r.first_seen_at)
                           FROM public.opportunity_source_records r JOIN public.funding_sources s ON s.id = r.source_id
                          WHERE r.opportunity_id = o.id), '[]'::jsonb),
    'checks', coalesce((SELECT jsonb_agg(c ORDER BY c.checked_at DESC) FROM (
                          SELECT v.check_type, v.result, v.http_status, v.checked_at
                            FROM public.opportunity_verification_checks v WHERE v.opportunity_id = o.id
                           ORDER BY v.checked_at DESC LIMIT 10) c), '[]'::jsonb),
    'my_open_reports', (SELECT count(*) FROM public.opportunity_reports p
                         WHERE p.opportunity_id = o.id AND p.reporter_id = auth.uid() AND p.status IN ('open','reviewing'))
  )
  FROM public.funding_opportunities o
  WHERE o.id = _id
$$;
REVOKE ALL ON FUNCTION public.get_funding_opportunity(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_funding_opportunity(uuid) TO authenticated, service_role;
