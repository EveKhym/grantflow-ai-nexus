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
    case "$(basename "$f")" in *grants-gov*) slug=grants-gov ;; *federal-register*) slug=federal-register-nofo ;; esac
    printf '%s\n' "\\set items \`cat $f\`" "SELECT '$(basename "$f")' AS batch, public.ingest_funding_opportunities('$slug', :'items'::jsonb) - 'errors' AS result;" \
      | psql -q -X -t -v ON_ERROR_STOP=1
  done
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
\echo '== Individuals (no SAM.gov needed when applying as an individual)'
SELECT left(title, 70) AS title, registrations_required FROM public.funding_opportunities WHERE applicant_types = ARRAY['individual'] LIMIT 5;
SQL
}
export OUT; export -f load
INSERTED_USER=$(cat /proc/sys/kernel/random/uuid)
bash "$ROOT/scripts/db-test.sh" bash -c "psql -q -X -c \"INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('$INSERTED_USER', 'live-check@example.invalid', now())\"; load"
rm -rf "$OUT"
