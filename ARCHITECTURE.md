# ARCHITECTURE — Synara Funding OS (SYNARA AI, powered by SynthBridge)

This document covers the **current** architecture (verified in the audit of 2026-12-07) and the **target** architecture. Evidence for the current state is in `PROJECT_AUDIT.md`.

---

## 1. Current architecture (as built by Lovable)

```
                        ┌─────────────────────────────────────────────┐
 Browser (React SPA)    │  Lovable hosting  grantflow-ai-nexus.lovable.app
 Vite + React 18 + TS   │  - Landing / Auth / App (14 routes)          │
 shadcn/ui + Tailwind   │  - SubscriptionGate (client-side only)       │
                        └───────────────┬─────────────────────────────┘
                                        │ supabase-js (anon key + user JWT)
                        ┌───────────────▼─────────────────────────────┐
                        │  Lovable Cloud = Supabase project            │
                        │  cespjhumhcutpqhnkbmk                        │
                        │                                              │
                        │  Auth (email/password)                       │
                        │  Postgres + RLS (13 tables, app_private.*)   │
                        │  Storage: private bucket "vault"             │
                        │  pg_cron + pg_net ──► Edge Functions (Deno)  │
                        └──┬──────────┬──────────┬──────────┬─────────┘
                           │          │          │          │
                 Grants.gov API   Lovable AI   Resend    GoHighLevel ──► Stripe
                 (public)         Gateway      (email)   (webhook in)   (owned by GHL)
                                  (Gemini)
```

### Edge functions
| Function | Trigger | Auth today | Role |
|---|---|---|---|
| `grants-gov-sync` | cron 08:00 UTC | **none** | Pulls ≤500 posted federal opportunities into `grant_opportunities_raw` |
| `grants-extract` | cron */5 min + self-chain | **none** | AI-structures funder, amounts, deadline, eligibility, summary |
| `grants-automatch` | cron */10 min, plus the UI "Run now" button | **none** | AI-scores opportunities per company and auto-imports matches above the threshold into `grants` |
| `deadline-alerts` | cron 13:00 UTC | **none** | Emails at 14/7/2/0 days |
| `grant-match` | UI | logged-in user (no tenant check) | Fit score for one grant |
| `proposal-generate` | UI | logged-in user (no tenant check) | Draft prose for one section |
| `ghl-billing-webhook` | GHL | static header secret | Sets `plan_tier` / `subscription_status` on `profiles` |
| `leads-ingest` | external API | `x-api-key` | Curated leads into the opportunity catalogue |

### Tenancy
`companies` is the tenant. A user's access is `companies.owner_id = uid`, or a row in `company_members` with one of six roles: owner, admin, grant_manager, grant_writer, reviewer, viewer. RLS policies call `app_private.is_company_member/is_company_admin/company_role/can_access_document`. The opportunity catalogue is global and read-only to users. Billing sits on the **user** (`profiles`), not the tenant.

---

## 2. Target architecture

### Guiding decisions (made by engineering; change any of them on request)
1. **Stay on Lovable Cloud / Supabase.** No duplicate infrastructure. The current stack fits the product, and migrating would add risk without benefit. We add a **staging** Supabase project only with your approval (see the checklist).
2. **A separate "Account" (billing entity) owns companies.** One subscription per account. Seats and company limits are enforced in Postgres. This supports individuals (1 company), nonprofits (a few) and agencies (many client companies).
3. **All privileged work runs server-side.** Edge functions verify the user's JWT and tenant membership, or a cron secret. The browser never writes billing state.
4. **A single normalized opportunity catalogue** fed by pluggable source adapters, with geographic and eligibility facets indexed in Postgres (full-text search via `tsvector`, plus GIN indexes on arrays and state/county codes).
5. **AI behind one internal module** (`_shared/ai.ts`) with provider abstraction, metering, per-plan quotas and prompt-injection guards. It defaults to the Lovable AI Gateway, so no new vendor is needed. A direct provider can be dropped in later if quality or cost requires it.
6. **Background work through job tables, cron and leases.** This extends the existing `sync_jobs` pattern, which works well.

### Target component map
```
SPA (Synara brand) ── code-split routes, TanStack Query, strict TS
  ├─ Discover: catalogue search (keyword, ZIP/state/county radius, entity type, amount, deadline, source)
  ├─ Procurement: SAM.gov contract opportunities (NAICS/PSC/set-aside filters)
  ├─ Matches: per-company ranked feed + daily digest settings
  ├─ Pipeline / Grant workspace: requirements checklist, AI agent drafts, versions, approvals
  ├─ Vault: role-gated docs; AI can cite permitted docs only
  ├─ Companies (multi-company / agency client switcher), Team & seats
  └─ Billing: plan, usage, invoices, portal link

Postgres (Supabase)
  accounts ─< account_members            (billing entity, seats)
  accounts ─< companies ─< company_members (tenant + roles)
  subscriptions, billing_events (idempotent ledger), usage_counters
  opportunities (normalized) ─< opportunity_geo (state/county/ZIP/CBSA), opportunity_sources
  contract_opportunities (SAM.gov) or opportunities.kind = 'contract'
  opportunity_matches, saved_searches, alert_subscriptions, notification_log
  grants (pipeline) ─< grant_requirements, draft_versions, agent_runs
  documents (+ server-side validation), activity_log, admin_audit_log

Edge functions (_shared/auth.ts, _shared/ai.ts, _shared/http.ts)
  sources/*      grants.gov (full), SAM.gov, state feeds, curated/foundation
  extract        AI normalization + geo tagging
  match          fair round-robin, subscription-aware, quota-aware
  agent-*        requirements extraction → outline → section drafting → self-review
  digest         daily personalized email
  billing-webhook (GHL or Stripe), billing-portal
```

### Geography and ZIP search approach
- Store each company's normalized location: ZIP, state FIPS, county FIPS, lat/lng. Derive these with the **US Census Geocoder** (free, no key) from the address at save time.
- Bundle a ZIP→county→state crosswalk as reference data, from public HUD-USPS or Census ZCTA files.
- Opportunities carry `geo_scope` (national | state | county | city | tribal) plus codes. Grants.gov is mostly national; state and local feeds supply the rest. AI extraction tags any geographic restriction found in the notice text.
- Search: `nationwide OR state = X OR county = Y`, with an optional radius on lat/lng. A PostGIS radius search is possible if needed (PostGIS is available on Supabase).

### Security model (target)
- RLS everywhere. Billing columns are writable only by `service_role`.
- `app_private.has_active_subscription(company_id)` gates write paths and AI functions.
- Storage policies reuse `can_access_document` on the doc id parsed from the object path.
- Role matrix enforced in policies: only `grant_writer` and above can edit grants. Owners are assigned only through an ownership transfer function.
- Webhooks: HMAC signature, timestamp window, and an idempotency key stored in `billing_events`.
- Cron → functions authenticated with `CRON_SECRET`, stored in Supabase Vault and checked in `_shared/auth.ts`.
- Automated RLS test suite (pgTAP or SQL tests run in CI against a local Supabase).

### Environments
| Env | Purpose | Status |
|---|---|---|
| Production | Lovable Cloud project `cespjhumhcutpqhnkbmk` | exists |
| Staging | Separate Supabase project for migration rehearsal | **needs approval** (free tier is fine) |
| Local/CI | `supabase start` in GitHub Actions | to build, no cost |
