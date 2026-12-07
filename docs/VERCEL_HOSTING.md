# Hosting the Synara frontend on Vercel

Assessed 7 Dec 2026. This document covers the founder's question: why the previous report said "Vercel is not used", and whether Vercel can host the app.

## Short answer

- **Yes. The frontend can be hosted on Vercel today without moving any data.** Vercel serves only the static React app. Everything else (database, sign-in, files, scheduled jobs, AI, email, billing) keeps running where it runs now: the Lovable Cloud backend, which is a Supabase project.
- **Why the earlier report said "Vercel is not used":** production is currently served by Lovable (`*.lovable.app`), and decision D1 was "don't move hosting without approval". That described the current state; it wasn't a judgment against Vercel. Your stated strategy (Vercel for frontend hosting) is compatible with this codebase.
- **Migration isn't required.** It's a choice about the public web address and deploy pipeline. Database migration isn't needed, and none should be done.

## What depends on what

| Piece | Where it runs today | Changes if the frontend moves to Vercel? |
|---|---|---|
| **Authoritative database** | Lovable Cloud, i.e. Supabase project `cespjhumhcutpqhnkbmk` (Postgres with RLS). Lovable's latest commit points the app at `https://c--…-prod.lovable.cloud`, which is Lovable's address for the same project. | No |
| **Authentication** | Supabase Auth in the same project. The app keeps the session in the browser. On Lovable preview domains, a Lovable helper shares the login with the editor; on any other domain it falls back to normal browser storage. | Only settings: add the Vercel domain to the allowed redirect URLs (see below) |
| **Lovable Cloud dependencies** | The backend itself, secrets, function deploys, migrations, plus the AI gateway key (`LOVABLE_API_KEY`) | No. Keep Lovable for backend management and visual editing. |
| **Edge functions** (19) | Supabase Edge Functions (Deno), deployed by Lovable from `main` | No. The browser calls them at the backend URL. |
| **Storage** | Supabase Storage bucket `vault` (private, signed URLs) | No |
| **AI gateway** | Lovable AI Gateway, called **only from edge functions** on the server. The browser never calls it, so the frontend host doesn't matter. | No. See "AI" below for a provider-independent option. |
| **Scheduled jobs** | pg_cron inside the database calls the edge functions | No |
| **Email** | Resend, called from edge functions; inbound via Resend webhook to an edge function | No |
| **Billing** | Stripe, via edge functions and webhook | Only `APP_URL` and `BILLING_RETURN_ORIGINS` (the return page after checkout) |

## Required environment variables on Vercel

The browser needs only public values:

| Name | Value | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | Same as in the repository's `.env` | Public. Already committed, so Vercel builds pick it up automatically. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Same as in `.env` | Public key, protected by RLS. Already committed. |
| `VITE_SUPABASE_PROJECT_ID` | Same as in `.env` | Public |
| `VITE_SUPPORT_EMAIL` | Your support address | Optional |
| `VITE_INTAKE_EMAIL_DOMAIN` | The inbound domain (B2) | Optional; set only once inbound email works |

**Never put a server secret on Vercel.** That includes Stripe, Resend, AI keys and the service role key. Those live only in Lovable → Cloud → Secrets.

## Vercel compatibility

- **Build:** Vite. Vercel already builds this branch successfully: the "Vercel" check on GitHub shows "Deployment has completed" for every commit, in the team "synthbridge-ai", project "grantflow-ai-nexus".
- **`vercel.json`** (added in this branch):
  - Deep links such as `/grants/123` used to give a Vercel 404 on refresh. A rewrite now serves the app for every page route, while real files (`/assets/…`, `favicon.ico`, `robots.txt`) are served as-is.
  - It also adds security headers and long caching for hashed assets.
- **Preview deployments** already exist per commit. Their address is on the "Vercel" check of each commit in GitHub, under "Details".
  - Vercel may protect previews with Vercel sign-in ("Deployment Protection"). That is good for previews.
  - Previews talk to the **production** backend, because there's one backend. Use a test account. Nothing in a preview can bypass RLS.

## Steps to make a Vercel preview fully usable

All of these are settings changes for you; engineering doesn't change production.

1. **Sign-in redirects.** In Lovable → Cloud → Authentication → URL configuration (Supabase: Auth → URL Configuration), add:
   - `https://grantflow-ai-nexus-*-synthbridge-ai.vercel.app/**` for previews. Supabase allows wildcards.
   - Your final domain later.

   Without this, the sign-up confirmation and password reset emails send people back to the Lovable address.
2. **Billing return address.** Add the preview origin to the secret `BILLING_RETURN_ORIGINS`, comma-separated, if you want Stripe Checkout to return to the preview. Otherwise it returns to `APP_URL`.
3. Open the preview link, sign in with a test account and click through. The checklist at the end of this document covers what to try.

## Moving production to Vercel later (needs your approval)

1. In Vercel → Project → Settings → Domains, add `app.<your-domain>` and set the DNS records Vercel shows.
2. Add `https://app.<your-domain>` to Auth redirect URLs (step 1 above).
3. Set the secret `APP_URL=https://app.<your-domain>` in Lovable → Cloud → Secrets. Email links and Stripe return pages use it.
4. Keep `*.lovable.app` running until the Vercel site has been tested for a week. Then point users to the new domain.

**Effort and risk.**
- Effort is about an hour of settings work and no code; the code is already compatible.
- Risk is low:
  - no data moves;
  - rollback means switching the domain back;
  - the main risk is a missed Auth redirect URL, which breaks sign-up confirmation links until it's added.
- **Lovable keeps working for visual editing.** Lovable pushes to GitHub, and Vercel deploys from GitHub.

## AI: does the Lovable AI Gateway work with Vercel hosting?

**Yes.** AI is called only from the edge functions on the Lovable Cloud backend, so where the frontend is hosted makes no difference.

For provider independence, the AI layer (`supabase/functions/_shared/ai.ts`) now accepts any OpenAI-compatible endpoint:
- **Default:** Lovable AI Gateway with `LOVABLE_API_KEY`, which is automatic.
- **Alternative:** set the secrets `AI_BASE_URL` (https only) and `AI_API_KEY`, for example to use a provider account you own directly.
- **Model selection:** `AI_MODEL`, plus `AI_MODEL_DRAFTING` for long-form drafting.
- **Cost controls** are unchanged and enforced in the database:
  - a cap per feature (`AI_*_DAILY_PER_ORG`);
  - the plan's daily AI allowance per organization (`plan_limits`);
  - a global daily cap (`AI_DAILY_GLOBAL_LIMIT`).
- A direct Anthropic (Claude) integration with Anthropic's official SDK is possible later if you prefer it. It's a separate decision, because it changes request formats and billing.

**Not yet verified:** real AI requests can't be made from the development environment (no key). AI drafting, extraction and match review therefore aren't claimed production-ready until a live test in Lovable passes. That test is in the founder checklist (B4).

## Preview checklist (5 minutes, test account)

- [ ] The landing page loads, and opening `/plans` directly (typed in the address bar) loads too, which tests the rewrite.
- [ ] Sign in works, and refreshing `/dashboard` keeps you signed in.
- [ ] Discover shows listings, and an opportunity detail page opens.
- [ ] Vault upload and download work. These use signed URLs from the backend.
- [ ] Settings → Subscription loads. "Choose a plan" opens Stripe test checkout once B6 is configured.
