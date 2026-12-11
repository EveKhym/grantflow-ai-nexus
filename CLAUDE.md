# CLAUDE.md — working agreement for this repository

## Read this first (every new session, and after every context compaction)
1. Read, in this order: `PROJECT_REQUIREMENTS.md` (approved requirements and constraints), `PROJECT_PROGRESS.md` (what is done and what's next), `IMPLEMENTATION_PLAN.md` (phases), `FOUNDER_ACTION_CHECKLIST.md` (what's waiting on the founder). `PROJECT_AUDIT.md`, `ARCHITECTURE.md` and `INTEGRATION_STATUS.md` are reference material.
2. Don't repeat work that `PROJECT_PROGRESS.md` marks done. Don't reopen decisions recorded in `PROJECT_REQUIREMENTS.md §6`.
3. Update `PROJECT_PROGRESS.md` (and the other files where relevant) at the end of every phase or work block, and commit them with the code.

## Permanent project identity (founder master instructions, 11 Dec 2026)
- **SYNARA AI** · Funding & Opportunity OS · "Intelligent Funding. Limitless Possibilities." · Powered by SynthBridge. Formerly GrantFlow AI Nexus (internal names such as the Supabase/Vercel project `grantflow-ai-nexus` stay; customer-facing text says SYNARA AI).
- Repository `EveKhym/synara-ai-grantflow`. Integration branch with all launch work: `claude/magical-wozniak-79hhdt` (later thread branches build on it). Security-only release branch: `claude/security-hotfix`.
- This app is independent of BizLaunch WA, Legal Alchemy, My Clarity Digital Journal, CareLume, CelluRae (the app), Shaya Studio and Synco OS. Never modify their repositories. If an instruction belongs to another project, stop and say so.
- Hosting: Vercel is the approved production frontend host (team `synthbridge-ai`, project `grantflow-ai-nexus`, preview per commit). The existing Lovable Cloud Supabase project `cespjhumhcutpqhnkbmk` stays the only backend; never create another Supabase project or migrate data without explicit approval. Keep https://grantflow-ai-nexus.lovable.app live until the Vercel site is verified.
- Providers: Stripe (billing, **test mode** until the founder approves live), Resend (email; inbound forwarding off until domain, sender and webhook checks pass), SAM.gov official API (`SAM_GOV_API_KEY`), AI via `_shared/ai.ts` (Lovable gateway or `AI_BASE_URL`/`AI_API_KEY`).
- Plans (final, 11 Dec 2026): Individual $33/mo or $330/yr (1 org); Team Plus $88/mo or $880/yr, Most popular (3 orgs; internal id `team`); Agency $144/mo or $1,440/yr (10 orgs). Catalog in `src/lib/plans.ts`, limits in `plan_limits`, prices in Stripe by lookup key.
- Brand (final, 11 Dec 2026; see `docs/BRAND.md`): deep navy #0B1F3A, royal blue #174A8B, medium blue #3276B5, sky #E8F2FC, champagne gold #C9AB75 for accents only, platinum #E5E4E2, white, warm ivory #F8F5EF. Daylight (white/blue, navy navigation) is the default theme. Logo: `src/components/BrandLogo.tsx` and `public/brand/`. Playfair Display for h1/h2, Inter elsewhere, Cinzel only in the wordmark. Keep status colours meaningful and text at WCAG AA. Enterprise tier is "Custom pricing, Contact us" (`VITE_SALES_EMAIL`).
- Founder workspace: five private organizations (Sweet Home Private Care LLC, CelluRae Health, Quaint Management & Staffing, Pathways of Hope Foundation, SynthBridge AI & Consulting). Check existing profiles first; never duplicate them; never invent identifiers, certifications or financials. Founder briefing 06:00 America/Los_Angeles.
- Truthfulness: no fabricated testimonials, statistics, partnerships or success stories; no "nationwide" coverage claim without evidence; AI never overrides mandatory eligibility; nothing is called production-ready until a live test passes; mocked vs live tests are always labelled.
- Future Synco OS integration is roadmap only and must not delay launch or expose subscriber data.

## Approval boundaries (founder must approve in writing)
Merging to `main` or deploying production; production database changes; live billing; DNS changes; purchases; external communications; destructive database operations. Everything else (development, tests, docs, previews, PRs) proceeds without asking. Never ask for secret values in chat: point to the secure settings location by exact variable name.

## Where status lives
`PROJECT_PROGRESS.md` (latest status, commits, CI), `RELEASE_PLAN.md` (security release), `FOUNDER_ACTION_CHECKLIST.md` (the only founder to-do list), `docs/VERCEL_HOSTING.md`, `docs/POST_RELEASE_CHECKS.md`.

## Product
SYNARA AI — Synara Funding OS, powered by SynthBridge (formerly "GrantFlow OS"). A US funding intelligence SaaS: grant discovery, procurement, AI matching, AI grant writing, vault, multi-company, paid subscriptions.

## Hard rules
- **Never push to or merge into `main`** without the founder's explicit approval. `main` is synced to Lovable, which deploys the current production site and the backend (edge functions, migrations); Vercel builds every branch as a preview. Develop on the assigned `claude/*` branch.
- **Never** commit secrets, activate paid services, create duplicate infrastructure, or touch other repositories.
- **Migrations:** add new files only, timestamped after the latest one. Never edit or delete an applied migration. Changes must be additive and safe for existing production data. Note the rollback in a comment at the top. Schedule cron jobs with `cron.unschedule(...) WHERE EXISTS` before `cron.schedule`.
- Every security-relevant change needs a test in `supabase/tests/`.
- Don't hand-edit `src/integrations/supabase/client.ts`. If you change `types.ts` by hand to match new migrations, keep it consistent with the SQL; Lovable may regenerate it.

## Stack
- Frontend: Vite + React 18 + TypeScript + Tailwind + shadcn/ui (`src/`). Alias `@/` → `src/`.
- Backend: Lovable Cloud (Supabase project `cespjhumhcutpqhnkbmk`). Postgres with RLS, Storage bucket `vault`, Edge Functions (Deno) in `supabase/functions/`, pg_cron.
- Shared edge code goes in `supabase/functions/_shared/`: `auth.ts` (user, tenant, cron and role checks), `http.ts` (CORS/JSON), `brand.ts`.
- RLS helpers live in schema `app_private` (SECURITY DEFINER, pinned `search_path`).
- AI: Lovable AI Gateway (`LOVABLE_API_KEY`, auto-provisioned).

## Commands
```bash
npm install --no-audit --no-fund     # bun.lockb is Lovable's lockfile; package-lock.json is kept in sync for CI
npm run lint
npx tsc -p tsconfig.app.json --noEmit
npm test                             # vitest unit tests
npm run build
npm run test:db                      # applies all migrations to a throwaway local Postgres (Supabase stubs) and runs supabase/tests/*.sql
```
`npm run test:db` needs a local PostgreSQL 16 server binary (`/usr/lib/postgresql/16/bin`). Script: `scripts/db-test.sh`.

## Environment notes
- The cloud dev container can't reach the production Supabase project, so live verification has to happen in the Lovable dashboard (recorded in the checklist).
- After a merge to `main`, Lovable deploys the edge functions and applies the new migrations. Confirm in Lovable that the migrations ran.

## Commit style
Imperative subject, body explaining why. Include the attribution trailer the session provides.
