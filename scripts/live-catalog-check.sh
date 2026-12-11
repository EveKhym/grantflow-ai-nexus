#!/usr/bin/env bash
# Live evidence run: real Grants.gov + Federal Register data → adapters → ingestion RPCs on a throwaway
# local database with all migrations applied. Prints catalog statistics. Needs network access to
# api.grants.gov and www.federalregister.gov, Deno, and PostgreSQL 16 (same as `npm run test:db`).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DENO="${DENO:-deno}"
OUT="$(mktemp -d)"; chmod 755 "$OUT"
"$DENO" run --allow-net --allow-write="$OUT" --no-lock --node-modules-dir=none "$ROOT/scripts/live-catalog-fetch.ts" "$OUT" "${DETAILS:-60}"
load() {
  set -euo pipefail
  for f in "$OUT"/*.json; do
    case "$(basename "$f")" in *grants-gov*) slug=grants-gov ;; *federal-register*) slug=federal-register-nofo ;;
      *ca-grants-portal*) slug=ca-grants-portal ;; *curated-corporate*) slug=curated-corporate ;; *curated-individual*) slug=curated-individual ;; *wa-webs*) slug=wa-webs ;; *agency-*) slug="$(basename "$f" .json | sed 's/^51-agency-//')" ;; esac
    printf '%s\n' "\\set items \`cat $f\`" "SELECT '$(basename "$f")' AS batch, public.ingest_funding_opportunities('$slug', :'items'::jsonb) - 'errors' AS result;" \
      | psql -q -X -t -v ON_ERROR_STOP=1
  done
  # Official-page confirmations, exactly as the worker records them.
  printf '%s\n' "\\set checks \`cat $OUT/checks.jsonl\`" "SELECT public.record_official_page_check(r.opportunity_id, (c ->> 'ok')::boolean, 200, jsonb_build_object('failures', c -> 'failures'))
    FROM jsonb_array_elements(:'checks'::jsonb) c JOIN public.funding_sources s ON s.slug = c ->> 'source'
    JOIN public.opportunity_source_records r ON r.source_id = s.id AND r.external_id = c ->> 'external_id';" | psql -q -X -t -v ON_ERROR_STOP=1 >/dev/null
  psql -X -v ON_ERROR_STOP=1 <<'SQL'
\echo '== Catalog by verification status'
SELECT verification_status, count(*) FROM public.funding_opportunities GROUP BY 1 ORDER BY 2 DESC;
\echo '== Records by source (provenance)'
SELECT s.slug, s.category, s.trust_level, count(*) FROM public.opportunity_source_records r JOIN public.funding_sources s ON s.id = r.source_id GROUP BY 1,2,3;
\echo '== Applicant types (enriched records)'
SELECT t, count(*) FROM public.funding_opportunities, unnest(applicant_types) t GROUP BY 1 ORDER BY 2 DESC LIMIT 12;
\echo '== Completeness (detail-enriched vs listing-only)'
SELECT (applicant_types <> '{}') AS enriched, round(avg(completeness_score)) AS avg_completeness, count(*) FROM public.funding_opportunities GROUP BY 1;
\echo '== Federal Register leads merged with an official Grants.gov record'
SELECT count(*) AS merged FROM public.funding_opportunities o
 WHERE (SELECT count(DISTINCT source_id) FROM public.opportunity_source_records r WHERE r.opportunity_id = o.id) > 1;
\echo '== Legitimacy flags raised on real data'
SELECT flag, severity, count(*) FROM public.opportunity_flags GROUP BY 1,2 ORDER BY 3 DESC;
\echo '== Search as a subscriber: small business, nationwide, open now (top 5 by deadline)'
SELECT tests.login((SELECT id FROM auth.users WHERE email = 'live-check@example.invalid')) \g /dev/null
SELECT (public.search_funding_opportunities(_applicant_types => ARRAY['small_business'], _statuses => ARRAY['verified_open','deadline_changed'], _limit => 5)) ->> 'total' AS small_business_open_total;
SELECT x ->> 'close_date' AS deadline, left(x ->> 'title', 70) AS title, x ->> 'provider_name' AS provider, x ->> 'completeness_score' AS completeness
  FROM jsonb_array_elements(public.search_funding_opportunities(_applicant_types => ARRAY['small_business'], _statuses => ARRAY['verified_open','deadline_changed'], _limit => 5) -> 'items') x;
\echo '== Catalog by source category and status'
SELECT s.category, o.verification_status, count(DISTINCT o.id) FROM public.funding_opportunities o
  JOIN public.opportunity_source_records r ON r.opportunity_id = o.id JOIN public.funding_sources s ON s.id = r.source_id GROUP BY 1,2 ORDER BY 1,3 DESC;
\echo '== Curated programs after official-page checks'
SELECT left(title, 60) AS title, verification_status, close_date, application_fee, legitimacy_risk, completeness_score FROM public.funding_opportunities o
 WHERE EXISTS (SELECT 1 FROM public.opportunity_source_records r JOIN public.funding_sources s ON s.id = r.source_id WHERE r.opportunity_id = o.id AND s.slug LIKE 'curated-%');
\echo '== Acceptance #1: Washington small business, King County (ZIP 98004 → Census geocoder county FIPS 53033)'
SELECT (public.search_funding_opportunities(_states => ARRAY['WA'], _county_fips => '53033', _applicant_types => ARRAY['small_business'])) ->> 'total' AS wa_small_business_total;
SELECT x ->> 'verification_status' AS status, left(x ->> 'title', 60) AS title, x ->> 'source_categories' AS categories
  FROM jsonb_array_elements(public.search_funding_opportunities(_states => ARRAY['WA'], _county_fips => '53033', _applicant_types => ARRAY['small_business'], _source_categories => ARRAY['corporate'], _limit => 5) -> 'items') x;
\echo '== Acceptance #3: individual (no business), open or rolling'
SELECT x ->> 'verification_status' AS status, left(x ->> 'title', 60) AS title, x ->> 'provider_type' AS provider
  FROM jsonb_array_elements(public.search_funding_opportunities(_applicant_types => ARRAY['individual'], _statuses => ARRAY['verified_open','rolling'], _limit => 8) -> 'items') x;
\echo '== Contracts & Projects: Washington WEBS (official State procurement)'
SELECT solicitation_type, count(*) FROM public.funding_opportunities WHERE opportunity_kind = 'contract' GROUP BY 1 ORDER BY 2 DESC;
SELECT left(provider_name, 40) AS issuer, count(*) FROM public.funding_opportunities WHERE opportunity_kind = 'contract' GROUP BY 1 ORDER BY 2 DESC LIMIT 10;
SELECT close_date, left(title, 55) AS title, left(provider_name, 30) AS issuer, solicitation_type, verification_status FROM public.funding_opportunities
 WHERE opportunity_kind = 'contract' AND (title ~* 'staff|health|care|train|uniform|print|promot|screen|consult' OR summary ~* 'staffing|caregiv|home care|uniform|printing|promotional|drug (and|&) alcohol|screening')
 ORDER BY close_date LIMIT 15;
\echo '== Acceptance #9: expired (Walmart FY27 last day November 30)'
SELECT left(title, 60) AS title, verification_status, status_reason FROM public.funding_opportunities WHERE title LIKE 'Walmart%';
SQL
}
export OUT; export -f load
INSERTED_USER=$(cat /proc/sys/kernel/random/uuid)
# AFTER_LOAD (optional) runs against the loaded database, e.g. the UI evidence run:
#   AFTER_LOAD="node scripts/ui-e2e-discover.mjs /tmp/shots" scripts/live-catalog-check.sh
export E2E_USER_ID="$INSERTED_USER"
bash "$ROOT/scripts/db-test.sh" bash -c "psql -q -X -c \"INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('$INSERTED_USER', 'live-check@example.invalid', now())\"; load; ${AFTER_LOAD:-true}"
rm -rf "$OUT"
