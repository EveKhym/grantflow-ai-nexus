# FOUNDER ACTION CHECKLIST

This is the only list that needs you; engineering handles everything else. Items are in priority order.

**Never paste a key, password or token into chat or into the repository.** Enter each secret only in the place named below, then tell engineering "B3 done" (or similar).

## Where settings go

| Kind | Place | Who reads it |
|---|---|---|
| **Secrets** (API keys, webhook secrets, server settings) | **Lovable → Cloud → Secrets** | Edge functions, on the server only |
| **Public frontend settings** (names start with `VITE_`) | **Lovable → Settings → Environment** (rebuilds the app) | The browser. Never put a secret here. |
| **DNS records** | Your domain registrar (where the Synara domain is managed) | Resend, to verify domains |

Supabase itself needs nothing from you: Lovable Cloud supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the functions and `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` to the app. **Vercel is not used** (decision D1: production stays on Lovable Cloud). The Vercel preview comments in GitHub are harmless and can be ignored or disconnected.

## A. Approvals (decisions only)

- [ ] **A1. Approve merging the development branch into `main`.** It holds Phases 0–8 so far: the security hotfix, catalog, contracts, profiles, matching, briefings, private imports and the application workspace. All CI jobs are green. Until this merges, production still has the security holes found in the audit (a signed-in user could give themselves a paid plan; some functions could read across tenants). Say "open the PR" and engineering will prepare it for review. After the merge Lovable deploys the functions and applies 28 migrations; engineering gives you a 5-minute verification list.
- [ ] **A2. Choose a billing provider:** [ ] **Native Stripe** *(recommended: simpler, built-in customer portal)* or [ ] **keep GoHighLevel**. Billing will be built and tested in **test mode only**; nothing is charged until you approve going live.
- [ ] **A3. Confirm pricing and limits.** Currently Individual $29, Team $89 and Agency $199 per month, for 1, 3 and unlimited organizations. Also say whether there is a free trial.
- [ ] **A4. Testimonials.** They were removed because they were generated text (D5). Send real ones with permission when you have them.
- [ ] **A5. Approve a free Supabase *staging* project** for migration rehearsal ($0 on the free tier). Optional, but it makes each release safer.
- [ ] **A6. Review the outreach drafts** in **Source registry** (sidebar → Internal → Source registry; platform admins only). Each draft asks a portal operator (for example Pierce County's OpenGov portal) for a data feed or written permission. Synara never sends anything: you approve a draft, send it from your own mailbox, then click "I sent it" and later record the answer.
- [ ] **A7. Legal check of the "facts with a link" basis.** Some local government sources are used under `curated_facts_with_link`: Synara stores only the facts of a public notice (title, number, deadline, issuer) and sends users to the official page. It never copies documents. Please have counsel confirm this is acceptable for a paid product, or tell engineering to switch those sources off. They are listed with that basis in the Source registry.

## B. Credentials

Each row says where to get the credential, the exact name, where it goes, whether it's needed for development or production, how to test it safely, and what it costs.

| # | Service | Get it from | Exact name(s) | Where to set it | Needed for | Safe test | Recurring cost |
|---|---|---|---|---|---|---|---|
| **B1** | **Resend** (outgoing email: briefings, alerts) | resend.com → Domains → add your sending domain (e.g. `mail.<your-domain>`) and add the DNS records it shows; then API Keys → Create (permission "Sending access") | `RESEND_API_KEY` (secret); `EMAIL_FROM`, e.g. `Synara <briefings@mail.<your-domain>>` (secret) | Lovable → Cloud → Secrets | Production (emails are skipped without it; nothing breaks) | Resend → Domains shows "Verified". Next morning, Resend → Emails shows the briefing to your account as "Delivered". In the app, Settings → Daily briefing shows the next send time. | Free: 3,000 emails/month, 100/day (**received emails count too**). Pro: $20/month for 50,000. Free is enough for early subscribers. |
| **B2** | **Inbound email** (optional "forward notices to Synara" feature) | resend.com → Receiving: add an inbound domain (e.g. `in.<your-domain>`) and the MX record Resend shows. Then Webhooks → Add endpoint `https://cespjhumhcutpqhnkbmk.supabase.co/functions/v1/email-intake` for the event **email.received**, and copy its signing secret (starts with `whsec_`). | `RESEND_INBOUND_WEBHOOK_SECRET` (secret), `INTAKE_EMAIL_DOMAIN` = `in.<your-domain>` (secret), `VITE_INTAKE_EMAIL_DOMAIN` = the same domain (frontend) | Secrets + Environment | Production (the feature stays off until all three are set; the page says so) | In the app: Import Opportunity → "Create forwarding address", then forward a real procurement notice from your own email. It appears under "Recent forwarded mail" as Imported. Resend → Webhooks shows a 200 response. Mail from unknown senders shows "Sender not allowed". | Uses the Resend quota from B1 (each received email counts) |
| **B3** | **SAM.gov** (federal contracts) — high priority | sam.gov → sign in with Login.gov → your name → Account Details → "Public API Key" | `SAM_GOV_API_KEY` (secret). Optional `SAM_DAILY_REQUESTS` (default 8, kept under the personal key's ~10/day) | Lovable → Cloud → Secrets | Production | Within an hour (the hourly discovery job), Source registry → "SAM.gov contract opportunities (procurement)" shows "ok \<date\>" and a listing count, and Discover → Contracts shows federal notices. Never test by pasting a URL that contains the key into chat. | Free. A free **system account** key (approval needed, about 1–4 weeks) raises the limit to 1,000/day for faster nationwide backfill. |
| **B4** | **AI** (Lovable AI Gateway: matching review, profile assistant, import extraction, drafting) | Automatic in Lovable Cloud | `LOVABLE_API_KEY` (already provisioned). Optional caps: `AI_DAILY_GLOBAL_LIMIT` (1000), `AI_IMPORT_DAILY_PER_ORG` (20), `AI_DRAFT_DAILY_PER_ORG` (40), `AI_MATCH_REVIEW_DAILY_PER_ORG` (3), `AI_PROFILE_ASSISTANT_DAILY_PER_ORG` (5) | Lovable → Cloud → Secrets (caps only) | Production | Open a grant → Proposal drafts → Generate on one section. A draft appears with [placeholders] where facts are missing. If the cap is reached, the message says so. | Usage-based Lovable AI credits. The caps above bound the worst case. Everything except drafting and AI review keeps working without AI (rules only). |
| **B5** | **Domain** | Your registrar | — | Lovable → Settings → Domains; then set `APP_URL` = `https://app.<your-domain>` (secret) so email links point to it | Production | Opening the domain loads the sign-in page over HTTPS | Domain renewal only |
| **B6** | **Billing** (after A2, test mode first) | Stripe: Developers → API keys → **test** restricted key. Or GoHighLevel: checkout links per plan + webhook secret. | Stripe: `STRIPE_SECRET_KEY` (test), `STRIPE_WEBHOOK_SECRET`. GHL: `GHL_WEBHOOK_SECRET` (secret) and `VITE_CHECKOUT_URL_INDIVIDUAL` / `_TEAM` / `_AGENCY` (frontend) | Secrets / Environment | Development (test mode), then production after your sign-off | Stripe test card 4242 4242 4242 4242 → the account shows the plan as active; Stripe → Webhooks shows 200 | Stripe: 2.9% + 30¢ per charge; no monthly fee. GHL: your existing plan. |
| **B7** | **Support address** | — | `SUPPORT_EMAIL` (secret, used in emails), `VITE_SUPPORT_EMAIL` (frontend) | Secrets / Environment | Production | The footer and emails show the address | — |
| **B8** | *(Optional)* **Leads intake API** for partners who send opportunity URLs | Generate a long random value yourself (e.g. a password manager's 40-character generator) | `LEADS_INGEST_API_KEY` (secret) | Lovable → Cloud → Secrets | Only if a partner integration is agreed | Engineering gives the partner the endpoint; you share the key with them directly, not through chat | — |
| ~~B9~~ | ~~`CRON_SECRET`~~ | **Not needed.** The database generates and keeps it (D4). | | | | | |
| ~~B10~~ | ~~`SIMPLER_GRANTS_API_KEY`~~ | **Not needed now.** No code uses it; Grants.gov's own API covers federal grants. | | | | | |

## C. Information engineering needs from you

- [ ] **C2.** Brand assets: logo (SVG), colors if they differ, and the support email.
- [ ] **C3.** Legal entity name and address for the Terms and Privacy pages (counsel to review the drafts).
- [ ] **C4.** Confirm Lovable Cloud stays the production host *(recommended)*.
- [ ] **C5. Commercial grant databases** (GrantWatch, Candid, Instrumentl). They won't be ingested without a license that allows redistribution to your subscribers. Ordinary subscriber access is not such a license. Tick only if you have one: [ ] GrantWatch [ ] Candid [ ] Instrumentl.
- [ ] **C7. Confirm the founder test organizations' facts** (`FOUNDER_TEST_PROFILES.md`). In the app, open each organization → Funding profile: pick the codes, set each registration's status (EIN, UBI, UEI/SAM, WEBS), and upload the documents behind credentials you've mentioned. Notes:
  - cellurae.com returned "page not found".
  - Sweet Home, Pathways and Quaint render only in a browser, so use "paste text" in the assistant.
  - The UW promotional-products RFQQ appears restricted to UW trademark licensees.
- [ ] **C8. Bids behind login-only portals.** Many fitting bids for CelluRae and Quaint sit on portals that require a vendor login (for example Pierce County OpenGov). Synara won't log in or scrape them. Instead:
  - register as a vendor on those portals and turn on their email notifications;
  - forward the notices to your organization's Synara address (B2), or upload the RFP under **Import Opportunity**.

  Synara then reads it, checks eligibility and prepares the application.

## D. Paid items (nothing is enabled without your "yes")

| Item | Why | Cost estimate |
|---|---|---|
| Resend Pro | More than 3,000 emails/month (sent plus received) | $20/month |
| Lovable plan with point-in-time backups | Production-grade data recovery | see the Lovable plan pricing |
| Lovable AI credits top-up | AI use grows with customers; capped per organization | usage-based |
| Authorized web-search API (Brave, Bing or Google Programmable Search) | Finds new official solicitation pages to *review*. Results are leads, never listings. | about $3–$15 per 1,000 queries; engineering proposes a capped monthly budget |
| Candid / Foundation Directory API | Private foundation grants (licensed) | paid subscription |
| Commercial bid aggregator license (e.g. GovSpend, BidNet, Periscope) | Local bids behind portals, *if* the license allows redistribution | quote required |
| Connect-your-mailbox (Gmail/Outlook OAuth) | Reads notices without forwarding. Prepared, not built: Google requires a paid third-party security assessment (CASA) for apps that read mail, and Microsoft requires publisher verification. Forwarding (B2) needs neither. | roughly $500–$4,500/year for CASA, depending on assessor and tier |
| Stripe Tax | Sales tax on SaaS in some states | 0.5% of transactions |

## E. How production runs without anyone online

Nothing in production depends on Claude Code or any developer session:
- **Scheduled jobs** run inside the production database (pg_cron). They are:
  - hourly discovery;
  - link checks every 6 hours;
  - the daily catalog status refresh;
  - daily matching;
  - AI match review hourly at :55;
  - briefing preparation hourly at :50;
  - briefing email every 5 minutes;
  - deadline alerts.
- **How the jobs call the functions:** each job calls its edge function over HTTPS (pg_net) with a secret the database generated itself. A request without the secret is refused.
- **Email** goes from the edge functions to Resend (B1); inbound mail comes from Resend's webhook (B2).
- **AI calls** go from the edge functions to the Lovable AI Gateway (B4). If AI is unavailable, rules-only results continue.
- **Failures are recorded** in `job_runs` and shown on the admin health card. A failing source backs off and is marked in the Source registry.
- **After the merge (A1)**, confirm in Lovable that the migrations ran. Engineering will give you a one-page list of what to check.
