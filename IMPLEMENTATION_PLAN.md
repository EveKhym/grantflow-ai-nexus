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

> Re-phased 2026-12-07 for §9 [X2]. The product covers grants **and** contracts. Washington State comes first. It must run autonomously.

## Phase 4c — Washington coverage + Contracts & Projects [§9.1, §9.2]
- Catalog gains contract fields: `opportunity_kind` (grant / contract), solicitation type (RFP, RFQ, IFB, RFI, sources sought, tender), solicitation number, issuing organization, set-asides, NAICS/PSC, place of performance, submission destination, pre-bid conference and Q&A deadlines.
- Adapters:
  - **SAM.gov contract opportunities** (official API; free key B3; public extract as fallback where permitted).
  - **Washington WEBS** (where terms and robots allow; otherwise registered with an honest status).
  - Washington State agency grants (Commerce and others).
  - King County, Seattle and other WA city/county procurement.
  - School districts, colleges and universities, hospitals and public agencies, each as its terms allow.
- Discover gets **Grants / Contracts & Projects / All Opportunities** tabs. Contract detail page: solicitation facts, due date and time, Q&A deadline, set-asides, NAICS, and the issuing organization's own submission destination.

## Phase 4d — Intelligent source discovery [§9.1]
- **Source-discovery engine:** starting from verified official sources (agency link pages, Grants.gov agency lists, state and county directories, IRS-listed foundations), find candidate funding and procurement pages.
  - Robots-aware crawl of official domains only.
  - Classifies candidates (grant program page, procurement page, RFP listing) and scores them.
  - Queues them as `source_candidates` for automatic or admin promotion.
- An authorized web-search API plugs in as another candidate feed once approved (checklist D). Never scrapes search engines.

## Phase 5b — Admin coverage + operations dashboard [§8.14, §9.5] ✅ coverage dashboard done 2026-12-07 (/admin/coverage)
- Coverage by category, state and kind; source health, freshness and failures.
- Report and lead review queue; candidate promotion; cost and usage meters.

## Phase 6 — Multi-organization profiles, eligibility and readiness [§9.3, §8.9, §8.10] ✅ done 2026-12-07 (renewal reminders move to Phase 7 alerts; document-upload source for the assistant is a follow-up)
- `applicant_profiles`: organization or individual (`companies.profile_kind`), many per account; existing companies map 1:1 (additive).
- Each profile holds its own NAICS (validated against the Census NAICS 2022 list), certifications, registrations, documents, populations served, service areas and capabilities.
- **AI-assisted profile completion:** suggestions from the organization's own website or uploaded documents, each with a citation; the user confirms each one.
- **Funding Readiness Center:** a registration catalog with official links, costs and times; per-profile status, expiry and renewal reminders.
- **Deterministic eligibility checklist** per profile × opportunity (grants and contracts). AI runs only after it and never overrides a mandatory fail.
- **Founder test profiles (§9.6),** built from verified facts only.

## Phase 7 — Matching, daily briefings, autonomy [§9.5] ✅ done 2026-12-07 (AI rerank stage and briefing email are follow-ups: gateway key / B1)
- Two-stage matching (deterministic pre-filter → AI rerank on the top N under a cost budget). Recommendation tiers: High priority / Good possibility / Long shot / Not eligible for grants; Go / Partner / Subcontract / Prepare / No-go for contracts.
- Daily personalized briefing and a "ready to apply" list.
- Job monitoring, retries, dead-letter, alerting, and cost controls (per-day AI and API budgets).

## Phase 8 — Application preparation and tracking [§9.4, §8.11, §10] ✅ done 2026-12-07 (Q&A with limits, Word/ZIP export; live AI test pending B4)
- ✅ Private opportunities: import by link, document or pasted text; email forwarding address (needs B2); duplicates; deterministic eligibility; never in the shared catalog (D21, D22).
- ✅ Requirements: eligibility rows, listed documents, quoted solicitation requirements, deadline, optional AI pass with verbatim quotes → compliance matrix and missing-document checklist.
- ✅ Grant and contract drafting sections (incl. capability statement, technical approach, pricing narrative), budget/pricing with ceiling warning, official submission route.
- ✅ Approval gate (D23) and export (print/PDF, Markdown, compliance CSV).
- ✅ Source partnership registry and outreach drafts (D20).
- Next: DOCX export; a "questions/answers" step for application forms; re-verifying a catalog listing's status right before approval (today: date-based status + link check); notification when a forwarded notice matches.

## Phase 9 — Accounts, subscriptions and billing verification ✅ Stripe built in test mode 2026-12-07 (live verification pending B6; live payments need approval A8)
- `accounts`/seats, usage quotas and a billing page.
- Provider per founder decision A2, test mode first. **Live billing needs approval.**

## Phase 10 — National expansion and scholarships
- State-by-state portals (grants and procurement) and curated programs, tracked in the coverage dashboard. Scholarships sit behind the flag (D12).

## Phase 11 — Launch hardening and delivery
- §8.17 acceptance suite plus §9.6 founder tests, load and accessibility tests, runbooks.
- Final delivery report (§8.18) covering contracts coverage.
