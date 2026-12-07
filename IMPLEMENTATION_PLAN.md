# IMPLEMENTATION PLAN — Synara Funding OS

Revised 2026-12-07 for the founder's expansion spec ([X1], `PROJECT_REQUIREMENTS.md §8`). Phases 0–2 are **done** (see `PROJECT_PROGRESS.md`). Phases 3 onward follow the release priorities in §8.16.

## Working rules (apply to every phase)
- All work happens on a feature branch off `main`. Nothing merges to `main` without founder approval. `main` is what Lovable syncs and deploys.
- **Database migrations are additive and reversible.** No destructive changes to production data. Each migration ships with a rollback note and is rehearsed on staging (once approved) or a local Supabase in CI.
- No paid service is activated and no credential is committed.
- Every phase ends with CI green (lint, types, tests, build) and an updated `PROJECT_PROGRESS.md`.

---

## Phase 0 — Security hotfix (highest priority, about 1–2 days) ✅ DONE
Fixes audit findings S1–S7. Small diff, large risk reduction.

| # | Change | Fixes |
|---|---|---|
| 0.1 | Migration: column-level privileges. Revoke `UPDATE` on `profiles` from `authenticated`, then grant `UPDATE (display_name, avatar_url)` only. Add a trigger guard that rejects any non-service-role change to billing columns. | S1 |
| 0.2 | `_shared/auth.ts`: `requireUser()` plus `requireCompanyMember(companyId, minRole)`. Apply it in `grant-match` and `proposal-generate`. Validate UUIDs and switch to supabase-js query builders. | S2 |
| 0.3 | `CRON_SECRET` check in `grants-gov-sync`, `grants-extract`, `grants-automatch` and `deadline-alerts`. Update the cron jobs to send the header, with the secret read from Supabase Vault. Make `grants-automatch` require either the cron secret or a user who is admin of `companyId`. | S3 |
| 0.4 | Storage policies: SELECT/UPDATE/DELETE on `vault` objects call `can_access_document(doc_id from path)`. | S4 |
| 0.5 | `app_private.has_active_subscription()` and RLS on write paths, plus checks in the AI functions. | S5 |
| 0.6 | Role tightening: grant/task UPDATE requires `grant_writer`+ (assignees can update their own task status). Block `owner` role assignment through `company_members`. | S6 |
| 0.7 | Billing webhook: constant-time compare, exact email match, `billing_events` idempotency ledger. Apply pending subscriptions only once the email is confirmed. | S7 |
| 0.8 | SQL tests proving each fix: cross-tenant denial and billing self-update denial. | — |
| 0.9 | Bump `react-router-dom` and `zod` to patched versions, with regression checks. | S9 |

**Founder involvement:** approve the merge, and confirm the Lovable secret `CRON_SECRET` once engineering generates it (checklist item).

## Phase 1 — Engineering baseline (about 2–3 days, can overlap with Phase 0) ✅ DONE
- GitHub Actions: install, lint, `tsc`, vitest, build, plus a local Supabase with migrations and SQL/RLS tests.
- Fix lockfile drift. Standardize on one lockfile compatible with Lovable (keep `bun.lockb` and regenerate `package-lock.json`, or drop it).
- Enable TypeScript strict mode incrementally. Fix the 66 lint errors.
- Route-level code splitting (888 KB bundle → under 300 KB initial).
- Stop tracking `.env` in future commits (keep the file working for Lovable).
- Error monitoring hook-up behind an env flag (activates only once you create an account).

## Phase 2 — Rebrand to SYNARA AI and compliance (about 2 days) ✅ DONE
- Rename across the UI, `<title>`/OG tags, emails and legal pages: "SYNARA AI — Synara Funding OS, powered by SynthBridge". Centralize it in `src/lib/brand.ts`.
- **Remove the unverified testimonials and the "2,000+" stat**, or replace them with verified ones you supply. Replace with factual capability statements.
- Rewrite Terms and Privacy, with an AI-output disclaimer ("drafts require human review") and data-retention and deletion terms. The texts are drafts for your counsel to approve.
- Make the app URL configurable (`APP_URL` secret) instead of the hard-coded `lovable.app`.

## Phase 3 — Funding catalog foundation [priorities 2, 3] 
- **Source registry** (`funding_sources`):
  - Category: federal, state, local, tribal, corporate, foundation, nonprofit, individual, commercial database, web search, user-submitted, provider-submitted.
  - Access method, plus a separate licensing review status and technical status.
  - A DB constraint permits automated ingestion only when the source is licensed and technically OK (D8).
  - Schedule, per-run metrics and cost notes.
- **Canonical catalog** (`funding_opportunities`):
  - Every §8.6 field, plus geography (scope, states, county FIPS, cities, ZIPs) and applicant types from a controlled vocabulary.
  - `field_notes` (unknown / not published / not applicable) and `requirement_citations`.
  - 10 verification statuses, `completeness_score`, a dedupe key, and full-text search.
- **Provenance** (`opportunity_source_records`), **verification log**, **legitimacy flags**, **user reports** (Report Incorrect Information).
- Deterministic status/completeness computation (D9). Daily expiry job. Service-role ingestion RPC with cross-source dedupe.
- Backfill from `grant_opportunities_raw`.
- SQL tests for RLS, status rules, dedupe and the ingestion gate.

## Phase 4 — Multi-source discovery and monitoring [priorities 2, 8, 10]
- **Adapters** (pure normalizers + fixtures + Deno tests, plus live checks where the network allows):
  - **Grants.gov** search2 + fetchOpportunity, full pagination: federal.
  - **Federal Register** NOFA notices: federal leads, verified against Grants.gov or the agency.
  - **State open-data grant portals**, e.g. California Grants Portal: state.
  - **Curated official-page sources** for corporate, foundation and individual programs. The registry row holds the official URL; a page monitor checks reachability and change hash. Fields are extracted only from the official page and cited.
  - **User-submitted URLs and provider submissions**: leads.
- Gated on credentials: **Simpler.Grants.gov** (free key), **SAM.gov** contract opportunities (free key), and an **authorized web-search API** (paid, needs approval) that produces leads only.
- `discovery-run` edge function: iterates enabled sources by schedule, with a lease, retries, rate limits and incremental cursors. `link-check` worker. Cron schedules.
- Admin **source coverage dashboard**: counts by status/category/state, freshness, errors, enable/disable (§8.14).

## Phase 5 — Discover search and complete detail pages [priorities 3, 4, 15] — ✅ done 2026-12-07
- Discover page:
  - Keyword, ZIP (geocoded to state/county/city through the Census geocoder, D6), city, county, state, industry/NAICS, applicant type, category, amount, deadline, status, source category.
  - Sorting and pagination.
- Detail page:
  - Every §8.6 field with *unknown / not published / not applicable* rendering.
  - Verification badge, completeness meter, legitimacy flags, fee disclosure, source citations, "Visit Official Application Portal" (verified URLs only), Report Incorrect Information.
  - Save, add to pipeline, assign.

## Phase 6 — Applicant profiles, eligibility and readiness [priorities 5, 6]
- `applicant_profiles`: business, nonprofit, startup, individual or student. Individuals don't need a company; an account can hold many profiles. Existing companies map 1:1 to profiles (additive).
- **Funding Readiness Center**:
  - A registration catalog (§8.9) with verified official links, costs and times, plus per-profile status, expiry and renewal reminders.
  - Includes the SAM-for-organizations rule and the individual exemption.
- **Deterministic eligibility checklist** per profile × opportunity (§8.10). AI runs only after it, and never overrides a mandatory fail.

## Phase 7 — Matching, daily alerts and notifications [priority 8]
- Two-stage matching (deterministic pre-filter → AI on top-N), fair round-robin across tenants, recalculation on catalog changes.
- Daily digest and deadline-change and closure notifications, with preferences.

## Phase 8 — Prepare My Application agents [priority 7]
- The §8.11 workflow: requirements extraction → gap analysis → answers → proposal → budget → completeness review → export (DOCX/PDF).
- Recheck verification before preparation and before submission. Human approval gate. Never auto-submits.

## Phase 9 — Accounts, subscriptions and billing verification [priority 9]
(This was the old Phase 3.)
- `accounts`/seats, usage quotas, billing page.
- Provider per founder decision A2. Test mode first.
- Account self-service: export and delete.

## Phase 10 — Expansion and scholarships [priorities 10, 11]
- Add state portals and curated sources state by state, with coverage tracked in the dashboard.
- Scholarship module behind the `scholarships` flag (D12).

## Phase 11 — Launch hardening and delivery
- §8.17 acceptance suite (fixtures + live).
- Load and accessibility tests, backups (needs approval), runbooks.
- **Final delivery report** (§8.18).
