-- Better ranking for recommend_classification_codes (Phase 6, D18). Same signature and output; only the ordering and the
-- noise filter change. Measured on the five founder test organizations' service descriptions, the previous version ranked
-- unrelated industries high because one common word matched many index entries (e.g. "care" → Landscaping Services,
-- "support" → Support Activities for Coal Mining) and filled PSC suggestions with R&D codes.
--   NAICS: ranked by how many distinct terms of the description a code's official index entries cover, then title matches,
--          then text rank. Codes covering fewer than two terms are kept only if a term appears in the official title.
--   PSC:   two matching terms required; R&D codes (A…) only when the description is about research.
-- Codes still come only from the official lists; this changes which official codes are shown first.
-- ROLLBACK: re-run the CREATE OR REPLACE FUNCTION public.recommend_classification_codes block from
--   20261207190000_phase6_profiles_eligibility.sql.
CREATE OR REPLACE FUNCTION public.recommend_classification_codes(_description text, _limit integer DEFAULT 8)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  WITH lex AS (
    SELECT DISTINCT lexeme FROM unnest(to_tsvector('english', coalesce(_description, ''))) WHERE length(lexeme) > 2
       AND lexeme NOT IN ('servic','provid','offer','includ','support','general','other','product','work','busi','organ','solut','program')
  ), q AS (
    SELECT to_tsquery('english', coalesce(nullif((SELECT string_agg(quote_literal(lexeme), ' | ') FROM lex), ''), 'zzzz')) AS anyq,
           (SELECT count(*) FROM lex) AS nlex,
           coalesce(_description, '') ~* '\m(research|r&d|study|studies|laborator(y|ies) research)\M' AS wants_rd
  ), hits AS (
    SELECT i.code, i.entry, to_tsvector('english', i.entry) AS tv
      FROM public.ref_naics_index i, q WHERE to_tsvector('english', i.entry) @@ q.anyq
  ), naics AS (
    SELECT h.code, n.title,
           (SELECT count(DISTINCT l.lexeme) FROM lex l WHERE EXISTS (SELECT 1 FROM hits h2 WHERE h2.code = h.code AND h2.tv @@ to_tsquery('english', quote_literal(l.lexeme)))) AS covered,
           (SELECT count(DISTINCT l.lexeme) FROM lex l WHERE to_tsvector('english', n.title) @@ to_tsquery('english', quote_literal(l.lexeme))) AS in_title,
           count(*) AS matches,
           max(ts_rank(h.tv, q.anyq)) AS best,
           (array_agg(h.entry ORDER BY ts_rank(h.tv, q.anyq) DESC))[1:3] AS evidence
      FROM hits h JOIN public.ref_naics n ON n.code = h.code, q GROUP BY h.code, n.title
  ), psc AS (
    SELECT p.code, p.title,
           (SELECT count(DISTINCT l.lexeme) FROM lex l WHERE to_tsvector('english', p.title) @@ to_tsquery('english', quote_literal(l.lexeme))) AS covered,
           (p.code ~ '^A' AND NOT q.wants_rd) AS rd_penalty
      FROM public.ref_psc p, q WHERE NOT p.obsolete AND to_tsvector('english', p.title) @@ q.anyq
  ), psc_kept AS (
    -- One shared word ("non", "care", "development") is weak evidence: two matching terms are required, and R&D codes
    -- are offered only when the description is about research. Fewer, defensible codes beat a long noisy list.
    SELECT * FROM psc WHERE covered >= 2 AND NOT rd_penalty
  )
  SELECT jsonb_build_object(
    'source', jsonb_build_object('naics', 'U.S. Census Bureau, 2022 NAICS', 'psc', 'U.S. federal Product and Service Codes (USAspending reference)'),
    'naics', coalesce((SELECT jsonb_agg(jsonb_build_object('code', code, 'title', title, 'matches', matches, 'evidence', to_jsonb(evidence)) ORDER BY ord)
                         FROM (SELECT *, row_number() OVER (ORDER BY covered DESC, in_title DESC, best DESC, matches DESC) AS ord FROM naics
                                WHERE covered >= 2 OR in_title >= 1) x
                        WHERE ord <= least(greatest(coalesce(_limit, 8), 1), 25)), '[]'::jsonb),
    'psc', coalesce((SELECT jsonb_agg(jsonb_build_object('code', code, 'title', title) ORDER BY ord)
                       FROM (SELECT *, row_number() OVER (ORDER BY rd_penalty, covered DESC, code) AS ord FROM psc_kept) y
                      WHERE ord <= least(greatest(coalesce(_limit, 8), 1), 25)), '[]'::jsonb)
  )
$$;
REVOKE ALL ON FUNCTION public.recommend_classification_codes(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recommend_classification_codes(text, integer) TO authenticated, service_role;
