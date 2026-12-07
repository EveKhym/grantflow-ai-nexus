# CLAUDE.md — working agreement for this repository

## Read this first (every new session, and after every context compaction)
1. Read, in this order: `PROJECT_REQUIREMENTS.md` (approved requirements and constraints), `PROJECT_PROGRESS.md` (what is done and what's next), `IMPLEMENTATION_PLAN.md` (phases), `FOUNDER_ACTION_CHECKLIST.md` (what's waiting on the founder). `PROJECT_AUDIT.md`, `ARCHITECTURE.md` and `INTEGRATION_STATUS.md` are reference material.
2. Don't repeat work that `PROJECT_PROGRESS.md` marks done. Don't reopen decisions recorded in `PROJECT_REQUIREMENTS.md §6`.
3. Update `PROJECT_PROGRESS.md` (and the other files where relevant) at the end of every phase or work block, and commit them with the code.

## Product
SYNARA AI — Synara Funding OS, powered by SynthBridge (formerly "GrantFlow OS"). A US funding intelligence SaaS: grant discovery, procurement, AI matching, AI grant writing, vault, multi-company, paid subscriptions.

## Hard rules
- **Never push to or merge into `main`** without the founder's explicit approval. `main` is synced to Lovable, which deploys production. Develop on the assigned `claude/*` branch.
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
