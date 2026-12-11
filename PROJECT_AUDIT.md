# PROJECT AUDIT — GrantFlow OS → SYNARA AI (Synara Funding OS, powered by SynthBridge)

**Audit date:** 2026-12-07
**Auditor:** Claude Code (automated technical audit, evidence-based)
**Repository:** `EveKhym/grantflow-ai-nexus`
**Audited commit:** `ffa1677` ("Add project README") — identical to `origin/main`
**Working branch:** `claude/magical-wozniak-79hhdt` (separate from `main`; no application code changed during the audit)

Every finding below cites a file and line in this repository. Severity scale: **Critical** (exploitable now, direct revenue/data impact) › **High** › **Medium** › **Low**.

---

## 1. Repository access and branch

| Item | Finding |
|---|---|
| Access | Read/write confirmed. Clone OK; branch `claude/magical-wozniak-79hhdt` exists on the remote. |
| Default branch | `main` @ `ffa1677` (2026-12-07). |
| History | 89 commits — 87 by `gpt-engineer-app[bot]` and 2 by `Lovable`. This is a Lovable-generated app that is still synced to Lovable. |
| Other branches | None besides `main` and this working branch. |

**Implication:** Lovable writes to `main`. All engineering work goes on a separate branch and merges only with your approval, so the Lovable editor and production stay untouched until then.

## 2. Codebase inventory

| Layer | Contents |
|---|---|
| Frontend | Vite 5 + React 18 + TypeScript + Tailwind + shadcn/ui. 15 pages, 13 feature components, about 50 shadcn primitives. React Router 6, TanStack Query (installed but barely used). |
| Backend | 8 Supabase Edge Functions (Deno), 10 SQL migrations, 13 public tables, 1 private schema (`app_private`), 1 storage bucket (`vault`), 4 pg_cron jobs. |
| Tests | 1 placeholder test (`src/test/example.test.ts`: `expect(true).toBe(true)`). Real coverage is **0%**. |
| CI/CD | None. No `.github/workflows`. Deploys happen through Lovable. |

### Build health (run in this audit)
| Check | Result |
|---|---|
| `npm ci` | **Fails.** `package-lock.json` is out of sync with `package.json`; Lovable maintains `bun.lockb`. |
| `npm install --no-package-lock` | OK |
| `tsc --noEmit` | Passes, but `strict: false`, `noImplicitAny: false` and `strictNullChecks: false` (`tsconfig.app.json:19-22`, `tsconfig.json:8,13`) |
| `vite build` | Passes. Single 888 KB JS bundle (251 KB gzip) with no code splitting. |
| `eslint` | **86 problems (66 errors, 20 warnings)**, mostly `no-explicit-any` |
| `vitest` | 1/1 passes (placeholder only) |
| `npm audit --omit=dev` | **3 vulnerabilities (2 high, 1 moderate):** `react-router` (open redirect, ReDoS) and `zod` < 4.6.6 (memory exhaustion) |

## 3. Backend platform

**Lovable Cloud, which runs on Supabase.** The evidence:
- `supabase/config.toml` → `project_id = "cespjhumhcutpqhnkbmk"`. The same project is hard-coded in every cron migration (`20260821190945…sql:390`).
- `src/integrations/supabase/client.ts` carries the Lovable "automatically generated" header, and `.env` is managed by Lovable.
- The AI calls go to `https://ai.gateway.lovable.dev` using `LOVABLE_API_KEY`, which Lovable Cloud injects.
- There is no separate Supabase account, no Docker setup and no other backend.

**Consequence:** the database, auth, storage, functions and secrets live inside Lovable's managed Supabase project. Migrations reach production when Lovable applies them. **Live verification was not possible from this audit container** (outbound access to `*.supabase.co` is blocked), so this audit covers what is in the repo, not the live configuration. Drift is possible if anyone changed settings in the dashboard.

## 4. Authentication, database, storage, security policies

### Authentication (`src/pages/Auth.tsx`, `src/contexts/AuthContext.tsx`)
- Email/password sign-up, sign-in, resend verification, and password reset (`/reset-password`). The client includes retry logic.
- No OAuth or SSO, no MFA, and no session-timeout policy.
- `handle_new_user()` creates a `profiles` row **when the `auth.users` row is inserted**, which is before email verification (`20260429…sql:37-47`).
- Whether email confirmation is required is a dashboard setting and could not be verified (see §3).

### Data model (from the migrations; the generated types in `src/integrations/supabase/types.ts` match, so the repo shows no drift)
| Table | Purpose | RLS |
|---|---|---|
| `profiles` | user + **billing state** (`plan_tier`, `subscription_status`) | own row; platform admins read all |
| `companies` | tenant (organization) | members read; admins update; owner deletes |
| `company_members` | per-company role (6 roles) | members read; admins write |
| `documents` | vault metadata, `access_level`, `is_locked` | `can_access_document()` |
| `grants` | per-company pipeline (10 stages), AI fit, `draft_content` JSON | members read/insert/**update**; admin delete |
| `tasks` | per-company tasks | members read/insert/**update**; admin delete |
| `activity_log` | audit trail | members |
| `grant_opportunities_raw` | **global** opportunity catalogue (Grants.gov + curated leads) | authenticated may SELECT safe columns only |
| `opportunity_matches` | AI score per company × opportunity | members read |
| `notification_log` | alert de-duplication | members read |
| `sync_jobs` | worker leases and state | service role only |
| `platform_admins` | internal staff | self-read |
| `pending_subscriptions` | payments that arrived before sign-up | service role only |

Tenant model: **company = tenant.** Membership is either `companies.owner_id` or a `company_members` row. RLS helpers are `SECURITY DEFINER` in a private schema (`app_private`), which is the right pattern and was hardened in `20260821205504…sql`.

### Storage
The `vault` bucket is private, files are at `<company_id>/<doc_id>/<filename>`, downloads use 60-second signed URLs (`DocumentVault.tsx:47`), and the client enforces a 50 MB limit (`DocumentVault.tsx:159`). There is **no server-side MIME or size restriction, no malware scanning and no encryption beyond the Supabase default.**

## 5. Feature status

| Feature | Status | Evidence |
|---|---|---|
| Sign-up / login / reset | **Functional** | `Auth.tsx`, `ResetPassword.tsx` |
| Company profiles (multi-company) | **Functional** | `CompanyDialog.tsx`, `Companies.tsx` |
| Plan company-limit (1 / 3 / unlimited) | **Not enforced.** Only a dashboard banner. | `Dashboard.tsx:129`; no check in `CompanyDialog.tsx` or RLS |
| Team invites | **Broken.** Looks up the invitee's profile by email, but `profiles` RLS only exposes your own row, so it always shows "No account found". | `CompanyTeam.tsx:117` vs `20260429…sql:32` |
| Team member names in lists | **Broken**, same RLS cause | `CompanyTeam.tsx:35-40` |
| Paid team seats | **Broken by design.** The subscription is per *user*, so every invited teammate hits the paywall. | `SubscriptionGate.tsx` checks the viewer's own `profiles` row |
| Document vault upload/download/lock/delete | **Functional**, but see the security finding on storage | `DocumentVault.tsx` |
| Grant pipeline (10 stages, Kanban) | **Functional** | `Pipeline.tsx`, `GrantDetail.tsx` |
| Human approval gate before "Submitted" | **Functional**, enforced by a DB trigger | `20260821192845…sql:509-541` |
| Manual grant entry / bulk CSV-JSON import | **Functional** | `GrantDialog.tsx`, `BulkImportDialog.tsx` |
| "Grant Discovery" page | **Misleading.** It only lists grants already in *your pipeline*. No UI searches the opportunity catalogue. | `Grants.tsx:29` |
| Grants.gov ingestion | **Functional (partial)** — see §6 | `grants-gov-sync` |
| AI extraction of opportunities | **Functional** | `grants-extract` |
| AI auto-matching and auto-import | **Functional, but does not scale** — see §7 | `grants-automatch` |
| AI fit score (single grant) | **Functional, but has a security issue** | `grant-match` |
| AI proposal section drafting (7 sections) | **Functional (basic), but has a security issue** | `proposal-generate` |
| Tasks | **Functional** | `Tasks.tsx` |
| Deadline email alerts (14/7/2/0 days) | **Effectively non-functional in production.** It sends from Resend's sandbox address `onboarding@resend.dev`, which only delivers to the Resend account owner. | `deadline-alerts/index.ts:8` |
| Curated leads API | **Functional** (API-key protected) | `leads-ingest` |
| Platform admin org dashboard | **Functional** | `AdminOrgs.tsx` |
| Billing / checkout | **Placeholder.** Checkout URLs are TODO placeholders on an unconfirmed domain. | `src/lib/plans.ts:73,106,123,139,144` |
| Billing portal / invoices / cancel | **Missing** | — |
| Settings → Integrations (GrantWatch, SAM.gov, Drive, Dropbox, Gmail, Zapier, Stripe, Twilio) | **Placeholder** ("Coming soon") | `Settings.tsx` |
| SynthCore OS connection | **Placeholder** (disabled switch) | `Settings.tsx:98-101` |
| ZIP / geographic search | **Missing.** The schema has no location fields beyond a free-text `companies.address`. | — |
| Government procurement (SAM.gov contracts) | **Missing** | — |
| State / local / foundation / corporate grants | **Missing** (only through manual or curated import) | — |
| Daily personalized funding digest | **Missing** (only deadline reminders exist) | — |
| Profile / account editing, account deletion, data export | **Missing** | — |
| Landing page testimonials | **Compliance risk** — see §11 | `Landing.tsx:29-54` |

## 6. Grant discovery: real data or sample data?

**Real data, with limited coverage.** `grants-gov-sync` calls the public Grants.gov API (`api.grants.gov/v1/api/search2` and `fetchOpportunity`) daily at 08:00 UTC through pg_cron. No sample or seed grants exist in migrations or code.

Limits:
- **At most 500 posted opportunities per run** (`MAX_PAGES = 5 × 100`, `grants-gov-sync/index.ts:7-8`). Grants.gov usually lists more than that. Results are not sorted deterministically, so coverage is incomplete and varies from run to run.
- At most 150 detail enrichments per run. Closed or archived opportunities are never marked or pruned.
- **Federal grants only.** There is no SAM.gov (contracts), state portals, foundations, or SBIR/STTR-specific feed.
- **No geographic data.** Grants.gov `applicantTypes` gives eligibility by entity type, not location, so ZIP or state matching would need new data sources and a geocoder.
- The landing page claims "2,000+ federal opportunities tracked" (`Landing.tsx:57`), which can't be verified from code.

## 7. AI capabilities and automation

| Component | Model (via Lovable AI Gateway) | Schedule | Notes |
|---|---|---|---|
| `grants-extract` | `google/gemini-2.5-flash` | every 5 min | Structured tool-call extraction with good prompt-injection hygiene and output clamping. Chains itself up to 6 hops. Pauses on 402/403 (credits). |
| `grants-automatch` | `google/gemini-2.5-flash` | every 10 min | **Processes at most 5 companies per run with no ordering or rotation** (`:100-104`). The same first 5 companies are selected every time, so **companies beyond the first 5 are never matched.** It also considers only the 200 most recent opportunities and doesn't check the company's subscription status, so it spends AI credits on non-paying tenants. |
| `grant-match` | `google/gemini-2.5-flash` | on demand | One-off fit score |
| `proposal-generate` | `google/gemini-3-flash-preview` (preview model) | on demand | Single-shot prose per section. It doesn't use the opportunity's full notice, vault documents, prior drafts or budgets, has no citations, and keeps no version history. |
| `deadline-alerts` | — | daily 13:00 UTC | Resend email. Sandbox sender (see §5). |

There are **no autonomous "AI grant-writing agents"** today: no multi-step planning, no requirements checklist extraction, no document-to-section mapping, and no reviewer loop.

## 8. Billing: integration and mode

- **There is no Stripe in the codebase.** Billing is delegated to **GoHighLevel (GHL)**, which "owns Stripe and the checkout/subscription flow" (`ghl-billing-webhook/index.ts:5-11`).
- State flows in only through `ghl-billing-webhook`, which receives `{email, plan_tier, subscription_status}` and writes them to `profiles` (or to `pending_subscriptions` if the email hasn't signed up yet).
- **Test or live mode: can't be determined, and effectively not connected.** No Stripe keys exist anywhere, the checkout URLs are placeholders (`https://checkout.grantflowos.com/...`, marked `TODO: GHL checkout URL`), and whether `GHL_WEBHOOK_SECRET` is set can't be checked from the repo. The mode is decided inside GHL's Stripe connection.
- There are no webhook event logs, no idempotency, no invoices, no proration and no billing portal.

## 9. Subscription plans and customer accounts

| Plan | Monthly | Annual | Company limit (intended) |
|---|---|---|---|
| Individual | $29 | $290 | 1 |
| Team | $89 | $890 | 3 |
| Agency | $199 | $1,990 | unlimited |

Source: `src/lib/plans.ts`. The site states a paid-only model with no trial (`Subscribe.tsx:274`).

Gaps: the subscription is attached to the **user, not the organization**. Plan limits are not enforced, there are no seat limits, upgrades and downgrades aren't handled, and there is no self-serve cancel, profile editing or account deletion.

## 10. Credentials and integrations

Edge-function secrets referenced in code:

| Secret | Used by | Provisioned by | Status |
|---|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | all functions | Lovable Cloud (auto) | presumed present |
| `LOVABLE_API_KEY` | AI functions | Lovable Cloud (auto) | presumed present; usage is billed to Lovable credits |
| `RESEND_API_KEY` | `deadline-alerts` | **Founder** | unknown; the function pauses itself if missing |
| `GHL_WEBHOOK_SECRET` | `ghl-billing-webhook` | **Founder** | unknown; returns 500 if missing |
| `LEADS_INGEST_API_KEY` | `leads-ingest` | **Founder** | unknown |

Missing for the target platform: a verified email sending domain, real checkout links and a decision between GHL and native Stripe, a SAM.gov API key, geocoding (US Census Geocoder is free and needs no key), production domain DNS, error monitoring (e.g. Sentry), and optionally a direct LLM provider key. See `INTEGRATION_STATUS.md` and `FOUNDER_ACTION_CHECKLIST.md`.

## 11. Security and tenant-isolation findings

### CRITICAL
**S1. Any signed-in user can activate a paid subscription for free.**
`profiles_update_own` (`20260429…sql:33`) allows `UPDATE` on the user's whole profile row, and billing state lives on that row (`20260821211854…sql:755-758`). No column grant or trigger protects it. One browser-console call bypasses the paywall:
`supabase.from('profiles').update({subscription_status:'active', plan_tier:'agency'}).eq('id', <own id>)`.
The `SubscriptionGate` reads exactly these columns (`useSubscription.ts:198-210`).

### HIGH
**S2. Cross-tenant data access through AI functions (IDOR).** `grant-match` and `proposal-generate` only check that the caller is *some* logged-in user, then load the grant and company with the **service role**. Neither checks membership. The code comment admits it (`grant-match/index.ts:21`). Any account that obtains a grant UUID can get another tenant's organization profile back in AI output and overwrite that grant's fit score. `grantId` also goes into PostgREST URLs without UUID validation (`grant-match:23,105`, `proposal-generate:36`).

**S3. Worker functions accept unauthenticated calls.** The cron jobs call `grants-gov-sync`, `grants-extract`, `grants-automatch` and `deadline-alerts` with **no Authorization header** (e.g. `20260821190945…sql:391`). For the cron to work, these functions must run with JWT verification off, which means anyone on the internet can trigger them. `grants-automatch` also accepts an arbitrary `companyId` (`:77-81`), which makes it possible to drain AI credits. None of the four checks a shared secret.

**S4. The vault's storage policy bypasses document access levels.** `vault_select` only requires company membership (`20260821205504…sql:723-724`). A Viewer can list `vault/<company_id>/` through the Storage API and download `owner_only` or `admin_only` files (EINs, financials, 501(c)(3) letters) that the `documents` RLS hides.

**S5. The subscription is enforced only in the browser.** No RLS policy or edge function checks `subscription_status`. A canceled or never-paid account can use the full API, including the AI functions.

### MEDIUM
- **S6. Role escalation and weak role enforcement.** Viewer and Reviewer roles can `UPDATE` any grant or task, because the update policies only require membership. Admins can add members with role `owner` and can change other admins.
- **S7. Billing webhook hardening.** It compares a static header secret, not an HMAC of the body, and the comparison is not constant-time (`ghl-billing-webhook:35`). There is no timestamp/replay protection and no event log or idempotency. It matches emails with `ILIKE`, so `_` and `%` act as wildcards (`:63`). Pending subscriptions attach to a profile that is created *before* email verification.
- **S8. Unverifiable marketing claims.** The testimonials ("Dana R.", "Marcus T.", "Priya N.") were added by a Lovable commit titled "*Added realistic testimonials data*" (`1c86650`), yet they're captioned "Quotes shared with permission from customers in our early-access group" (`Landing.tsx:196`). If they aren't real customers, they likely violate the FTC rule on fake reviews and testimonials (16 CFR Part 465, in force since Oct 2024). The "2,000+" stat is also unverified.
- **S9. Vulnerable dependencies** (`react-router`, `zod`, both high).
- **S10. No server-side upload validation** (type, size, filename sanitization happens only in the client).

### LOW
- `.env` is committed. It holds only the publishable (anon) key, which is public by design, but it should be ignored going forward.
- `leads-ingest` returns raw DB error messages to the caller.
- No rate limiting on AI endpoints. No audit log for admin actions. TypeScript strict mode is off.
- Branding and URLs are hard-coded (`deadline-alerts:16` → `grantflow-ai-nexus.lovable.app`).

### Positive controls already in place
RLS is enabled on every table. Helpers are `SECURITY DEFINER` in a private schema with `search_path` pinned. The submission approval gate is enforced by a DB trigger. Prompt-injection defenses and output clamping are in the AI workers. Column-level grants on `grant_opportunities_raw` hide raw and internal fields. Worker leases make jobs single-flight. The vault bucket is private and uses short-lived signed URLs.

## 12. What production-readiness requires (summary)

1. **Close S1–S5 first.** This is a security hotfix migration plus edge-function auth. Cost is low and urgency is highest.
2. **Move billing to the organization.** Make the GHL-vs-Stripe decision, add real checkout links, a verified webhook, an event ledger, a customer portal, and plan/seat limits enforced in the DB.
3. **Build discovery properly:** a searchable opportunity catalogue UI, full Grants.gov coverage, SAM.gov procurement, state and foundation sources, geographic/ZIP eligibility, and saved searches.
4. **Upgrade the AI:** fix the automatch fairness and scale problems, add multi-step grant-writing agents with RFP requirement extraction, vault-grounded drafting, versioning, and usage metering per plan.
5. **Notifications:** a verified sending domain, a daily matches digest, and per-user preferences.
6. **Engineering baseline:** CI (lint/type/test/build), real tests including RLS tests, TypeScript strict mode, dependency upgrades, error monitoring, backups and a restore runbook, and staging separate from production.
7. **Rebrand to SYNARA AI** and fix compliance: remove or verify the testimonials, rewrite Terms and Privacy, add an AI-output disclaimer.

Details: `IMPLEMENTATION_PLAN.md`. Decisions that need you: `FOUNDER_ACTION_CHECKLIST.md`.
