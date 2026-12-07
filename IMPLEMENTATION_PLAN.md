# IMPLEMENTATION PLAN — Synara Funding OS

This plan is preliminary. It will be revised when the founder's production specification arrives. Phases are ordered by risk: security first, then revenue, then product depth.

## Working rules (apply to every phase)
- All work happens on a feature branch off `main`. Nothing merges to `main` without founder approval. `main` is what Lovable syncs and deploys.
- **Database migrations are additive and reversible.** No destructive changes to production data. Each migration ships with a rollback note and is rehearsed on staging (once approved) or a local Supabase in CI.
- No paid service is activated and no credential is committed.
- Every phase ends with CI green (lint, types, tests, build) and an updated `PROJECT_PROGRESS.md`.

---

## Phase 0 — Security hotfix (highest priority, about 1–2 days)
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

## Phase 1 — Engineering baseline (about 2–3 days, can overlap with Phase 0)
- GitHub Actions: install, lint, `tsc`, vitest, build, plus a local Supabase with migrations and SQL/RLS tests.
- Fix lockfile drift. Standardize on one lockfile compatible with Lovable (keep `bun.lockb` and regenerate `package-lock.json`, or drop it).
- Enable TypeScript strict mode incrementally. Fix the 66 lint errors.
- Route-level code splitting (888 KB bundle → under 300 KB initial).
- Stop tracking `.env` in future commits (keep the file working for Lovable).
- Error monitoring hook-up behind an env flag (activates only once you create an account).

## Phase 2 — Rebrand to SYNARA AI and compliance (about 2 days)
- Rename across the UI, `<title>`/OG tags, emails and legal pages: "SYNARA AI — Synara Funding OS, powered by SynthBridge". Centralize it in `src/lib/brand.ts`.
- **Remove the unverified testimonials and the "2,000+" stat**, or replace them with verified ones you supply. Replace with factual capability statements.
- Rewrite Terms and Privacy, with an AI-output disclaimer ("drafts require human review") and data-retention and deletion terms. The texts are drafts for your counsel to approve.
- Make the app URL configurable (`APP_URL` secret) instead of the hard-coded `lovable.app`.

## Phase 3 — Accounts, subscriptions and billing (about 4–6 days)
- New `accounts` (billing entity) and `account_members`. Existing companies get migrated to an account owned by their current owner. The migration is additive, keeps the old columns and backfills.
- Subscription moves to the account, so team seats inherit access. Plan limits (companies, seats, AI drafts per month) are enforced in the DB through `usage_counters`.
- **Billing provider:** use whichever the founder chooses (checklist):
  - *Option A (recommended): native Stripe.* Checkout Sessions, Customer Portal and signed webhooks. Test mode first, live only after your approval. Less glue and fewer failure points.
  - *Option B: keep GoHighLevel.* Wire the real checkout URLs, harden the webhook and map GHL contact to account.
- Billing page: current plan, usage, manage-subscription link, cancel.
- Account self-service: edit profile, change email/password, export data, delete account.

## Phase 4 — Discovery: nationwide, geographic, procurement (about 1.5–2.5 weeks)
- **Catalogue UI** ("Discover"): full-text search with filters (amount, deadline, entity eligibility, category, source, state/county/ZIP), sorting, pagination, "add to pipeline" and save search.
- **Grants.gov:** full coverage with deterministic pagination over all posted and forecasted opportunities, plus close/archive handling and incremental refresh.
- **Geography:** Census geocoding of company addresses, a ZIP/county crosswalk, and `geo_scope` tagging of opportunities by AI and source metadata.
- **SAM.gov procurement:** contract opportunities sync (NAICS, PSC, set-asides such as 8(a), WOSB, SDVOSB and HUBZone), a company NAICS/UEI profile, and a separate "Contracts" tab. *Blocked on the SAM.gov API key.*
- **State sources:** adapters for open-data state grant portals, starting with the largest states that publish feeds. Others go through the curated `leads-ingest` path.
- Search indexes: a `tsvector` column with GIN, array GIN, and composite indexes on (close_date, geo).

## Phase 5 — Intelligent matching and alerts (about 1 week)
- Two-stage matching: a deterministic pre-filter in SQL (eligibility, geography, deadline, amount), then AI scoring of only the top candidates. That cuts AI cost by more than 90% and makes the process fair: round-robin across all subscribed companies, which removes the 5-company cap bug.
- Explanations show which profile fields matched and which eligibility items are unmet.
- **Daily funding digest** email per user per company, with preferences (daily/weekly/off, minimum score). Deadline alerts move to a verified domain. In-app notification center.

## Phase 6 — AI grant-writing agents and application preparation (about 2–3 weeks)
- **Requirements agent:** parses the full notice (NOFO) into a checklist of required sections, page limits, attachments, eligibility certifications and due dates, and turns them into `grant_requirements` and auto-created tasks.
- **Drafting agent:** outline first, then section drafts grounded in the company profile, *permitted* vault documents and the notice. It respects page and character limits and produces a budget-narrative scaffold.
- **Review agent:** a compliance check against the requirements checklist, plus scoring against published review criteria where they're available.
- Versioned drafts (`draft_versions`), diffs, accept/reject, and DOCX/PDF export of the application package.
- Every agent run is metered against plan quotas and logged in `agent_runs`. The human approval gate stays mandatory. The AI never submits.

## Phase 7 — Launch hardening (about 1 week)
- Load test with a seeded catalogue. Check query plans. Rate-limit AI endpoints.
- Backups (Supabase PITR is a paid add-on, so this needs approval), plus a restore runbook and incident runbook.
- Platform admin: audit log, impersonation-free support tools, job health dashboard.
- Accessibility pass and responsive QA (Playwright end-to-end tests for the critical flows).

---

### Rough total
About 8–11 engineering weeks for the full specification, with Phases 0–3 (about 2–3 weeks) producing a secure, sellable product. Estimates will be revised once the production specification arrives.
