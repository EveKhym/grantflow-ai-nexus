# PROJECT PROGRESS

Branch: `claude/magical-wozniak-79hhdt` (from `main` @ `ffa1677`). **Nothing is merged to `main`.** Production and the Lovable app are untouched until the founder approves (checklist A1).

## Status: Phases 0–5 done. Subscribers can search the verified catalog by ZIP, state, county, city, applicant type and source, and open full detail pages. Next: foundation/healthcare curation, admin coverage dashboard, Phase 6.

| Date | Phase | Item | Status / evidence |
|---|---|---|---|
| 2026-12-07 | Audit | Full code, schema, RLS, storage, edge-function and integration review. Six docs written. | ✅ |
| 2026-12-07 | Docs | `CLAUDE.md`, `PROJECT_REQUIREMENTS.md` (persistent requirements, decisions D1–D13) | ✅ |
| 2026-12-07 | 0 | Security hotfix migration `20261207120000_phase0_security_hardening.sql` covering S1, S4, S5, S6 and S7 (billing ledger, pending subscriptions after email confirmation) plus cron secret (D4) | ✅ `npm run test:db` passes. The same test fails without the fix. |
| 2026-12-07 | 0 | Edge functions: `_shared/auth.ts` (user, tenant role, paid access, cron/platform-admin). S2 fix in grant-match and proposal-generate. S3 fix in the 4 workers. Hardened GHL webhook. | ✅ Deno type-check plus 6 tests |
| 2026-12-07 | 1 | CI (`.github/workflows/ci.yml`: web, database, functions), lint 0 errors, `any` removed, react-router 7 / zod 4, code splitting (largest chunk 233 kB), vitest tests | ✅ CI green on `af60af5` |
| 2026-12-07 | 2 | Rebrand to SYNARA AI — Synara Funding OS, powered by SynthBridge (`src/lib/brand.ts`, `_shared/brand.ts`). Unverified testimonials and "2,000+" removed (D5). Env-configured checkout URLs and support email. | ✅ Playwright smoke check of landing and legal pages |
| 2026-12-07 | Spec | Expansion spec [X1] recorded in `PROJECT_REQUIREMENTS.md §8`. Plan re-phased (Phases 3–11). | ✅ |
| 2026-12-07 | Env | Cloud dev environment `grantflow-ai-nexus` (personal): official free US-gov APIs reachable for live adapter tests (D13). Live check: Grants.gov search2 200, Federal Register 200, Census geocoder 200, Simpler.Grants.gov 401 (needs key), SBIR API 403 (refuses automated access). | ✅ |
| 2026-12-07 | 3 | Funding catalog: source registry (licensing + technical gate enforced by a CHECK constraint), canonical `funding_opportunities` with all §8.6 fields, provenance, verification log, legitimacy flags, Report Incorrect Information, leads, feature flags, deterministic status and completeness, cross-source dedupe, search RPC, legacy backfill, daily status refresh | ✅ `020_catalog.test.sql` (acceptance #1 geography, #9, #10, #11, #12, #13 simulated) |
| 2026-12-07 | 4a | Adapters (`_shared/discovery`): Grants.gov (listing + detail), Federal Register (funding notices as leads), link classifier. Workers `discovery-run` (leased, time-budgeted, self-chaining, backoff) and `link-check`. Cron: hourly discovery, 6-hourly link check (cron secret). | ✅ 17 Deno tests on captured real responses |
| 2026-12-07 | 4a | **Live evidence** (`scripts/live-catalog-check.sh`, real APIs → production ingestion RPCs on a migrated local DB): Grants.gov 1,348/1,348 listed (774 posted, 574 forecasted); 200 detail-enriched, all `verified_open` with average completeness 91%; listing-only rows honestly show `incomplete_information` until enriched (the worker enriches the full backlog in about one run); Federal Register 17 notices scanned, 4 funding leads kept as `verification_pending`; 0 false legitimacy flags on real federal data; subscriber search for small business found 67 open federal opportunities. The run caught and fixed 2 real data bugs (contact name used as agency; undecoded `&rsquo;`). | ✅ |

| 2026-12-07 | 4b | California Grants Portal adapter (state), curated official-page monitor with marker verification and monthly-deadline extraction, robots.txt support, CSV parser. Candidate and commercial sources registered with honest statuses. Default search shows verified listings only (D16). | ✅ 21 Deno tests, `020_catalog.test.sql` |
| 2026-12-07 | 4b | **Live evidence**: federal 1,351, state 155 (124 rolling, 27 verified open, 4 upcoming), corporate 3, individual 1. All 4 curated programs confirmed against live official pages. Acceptance on real data: **#1** WA small business, King County shows nationwide corporate programs (Amber Grant, NASE) and federal programs, with California-only programs excluded; **#3/#7** FCA artist grant for individuals with no SAM.gov; **#8** private grants with registrations not applicable; **#9** Walmart FY27 expired with its reason; **#13** Amber Grant $15 fee disclosed as info, risk "none". | ✅ |
| 2026-12-07 | 5 | ZIP search: Census 2020 ZCTA→county relationship file (public domain, 33,791 ZIPs, 3,235 counties) in `geo_zcta_counties` with `resolve_zip()`. `get_funding_opportunity()` detail read (invoker, RLS, hides internal columns and raw payloads). | ✅ `020_catalog.test.sql` (98004 → King County WA, ZIP+4, unknown ZIP, anon denied) |
| 2026-12-07 | 5 | UI: **Discover Funding** (`/discover`: keyword, ZIP, state, city, applicant type, source category, funding type, minimum award, deadline, nationwide toggle, opt-in for unconfirmed listings, sorting, paging, shareable URL filters, honest coverage notice) and **opportunity detail** (`/discover/:id`: status with reason, award, deadline with time zone and change history, completeness with missing fields, eligibility, registrations, how to apply, fee, matching, contacts, warnings vs informational flags, provenance, verification history, Report Incorrect Information, Save to pipeline). Unknown, not published and not applicable are shown differently. Only http(s) links are rendered. "Grant Discovery" renamed "My Grants". | ✅ 7 vitest tests (`src/test/catalog.test.ts`) |
| 2026-12-07 | 5 | **UI evidence on live data** (`AFTER_LOAD="node scripts/ui-e2e-discover.mjs <dir>" scripts/live-catalog-check.sh`): built app in Chromium as a signed-in subscriber, with every Supabase call answered by the real SQL functions on the live-loaded local DB (nothing reaches production). **17/17 checks pass**: 792 confirmed listings by default; ZIP 98004 → King County WA (state WA, county 53033 sent); WA small-business results include Amber Grant/NASE and no California-only programs (#1); individuals find the FCA artist grant (#3); Amber Grant detail shows the $15 fee as information, not a warning (#13); federal detail lists SAM.gov and Grants.gov provenance; a report is stored under the reporter's account (§8.15); Walmart FY27 shows Expired (#9); no page errors. The run caught a card that said "Closed" while the status said open (time-zone edge); fixed and unit-tested. | ✅ |

## Known limitations / follow-ups
- Discover is available to every signed-in user who passes the existing subscription gate; plan-based limits come with billing (Phase 9).
- Admin review screen for submitted reports and leads comes with the coverage dashboard.
- When RLS silently updates 0 rows (e.g. for viewers), the UI should say "no permission" instead of showing success. This is tracked for Phase 5 UI work.
- Dev-only `npm audit` findings remain (esbuild via vite 5, vitest). Production dependencies are clean.
- `bun.lockb` can't be regenerated here because Lovable's private mirror returns 403. Lovable regenerates it on sync.
- Migrations reach production only after the merge (A1). Lovable applies them; confirm in the Lovable dashboard.

## Next up
1. Curate verified **private/community foundation** programs for nonprofits (acceptance #2) and healthcare programs (#5); add more state portals.
2. Admin source coverage dashboard (§8.14).
3. Phase 6: applicant profiles (individuals without a company), Funding Readiness Center, deterministic eligibility checklist.

## Release gate reminder (§8.15/§8.16)
Don't advertise nationwide or comprehensive coverage. Actual coverage is federal nationwide (Grants.gov), one state (California) and a small curated set of corporate and individual programs. The multi-category release requirement is met; breadth is not yet "nationwide".

## Open blockers (all in `FOUNDER_ACTION_CHECKLIST.md`)
| Blocker | Needed for | Item |
|---|---|---|
| Merge approval | Anything reaching production | A1 |
| Billing provider decision | Phase 9 | A2 |
| SAM.gov API key | Procurement and SAM registration lookups | B3 |
| Simpler.Grants.gov API key | Richer federal data | B7 |
| Web-search API decision | Web-search leads (§8.5) | D |
| Verified email domain + Resend | Alerts | B1 |
