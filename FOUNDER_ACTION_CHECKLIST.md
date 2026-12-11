# FOUNDER ACTION CHECKLIST

This is the only list that needs you. Engineering continues everything else without waiting.

**Never paste a key, password or token into chat, email or the repository.** Enter each secret only in the place named below. Then tell engineering, for example, "L4 done".

## Where settings go

| Kind | Place | Who reads it |
|---|---|---|
| **Secrets** (API keys, webhook secrets, server settings) | **Lovable → your project → Cloud → Secrets** (the "Add secret" button) | Edge functions, on the server only |
| **Public frontend settings** (names start with `VITE_`) | **Vercel → project `grantflow-ai-nexus` → Settings → Environment Variables** (and Lovable → Project settings → Environment while Lovable hosting stays on) | The browser. Never put a secret here. |
| **DNS records** | Your domain registrar, where the Synara domain's DNS is managed | Resend and Vercel, to verify domains |

**Backend address for webhooks.** Webhook URLs below use `https://cespjhumhcutpqhnkbmk.supabase.co/functions/v1/<function>`.
- That is the standard address of your Lovable Cloud backend (project `cespjhumhcutpqhnkbmk`).
- Lovable also serves the same project at `https://c--165a1b33-fd96-4492-943c-7130fc4d48db-prod.lovable.cloud`.
- If a webhook test with the first address fails with "not found", use the second one with the same `/functions/v1/<function>` path.

---

## 1. Launch blockers, in order

Do these top to bottom. Each one has a safe test that touches only your own test data.

| # | What | Website and where to click | Safe test | Details |
|---|---|---|---|---|
| **L1** | **Founder admin access** | lovable.dev → your project → **Cloud → Database → Tables → `platform_admins`**: one row with your user ID (find it in `profiles` by your email). If it's missing, ask engineering for the one-line SQL. | Sign in to the app: the sidebar shows an **Internal** group (Source registry, Coverage, Billing admin). | `RELEASE_PLAN.md §3` |
| **L2** | **Database backup** | lovable.dev → project → **Cloud → Database → Tables**: export `profiles`, `companies`, `company_members`, `grants`, `documents`, `tasks`, `platform_admins` to CSV. If there is no export button, ask Lovable's chat for a backup. | Open each CSV; the row counts match the table view. | `RELEASE_PLAN.md §6` |
| **L3** | **Approve and merge the security hotfix** | Reply **"approve hotfix release"**. The branch `claude/security-hotfix` is already pushed (current `main` + 4 security commits, all tests passing). Merge it in GitHub; Lovable deploys. | `docs/POST_RELEASE_CHECKS.md` part 1 (5 minutes). | `RELEASE_PLAN.md` |
| **L4** | **SAM.gov key** (federal contracts) | sam.gov → sign in → your name → **Account Details → Public API Key**. Add secret `SAM_GOV_API_KEY`. | Within an hour: sidebar → Internal → Source registry → "SAM.gov contract opportunities" shows *ok*. | B3 |
| **L5** | **Resend outgoing email** (daily briefings, deadline alerts) | resend.com → **Domains → Add Domain** (`mail.<your-domain>`, add the DNS records) → **API Keys → Create**. Add secrets `RESEND_API_KEY`, `EMAIL_FROM`, `SUPPORT_EMAIL`. | Turn on your own daily briefing for 10 minutes from now; Resend → **Emails** shows it *Delivered* to you only. | B1 |
| **L6** | **Stripe in test mode** | dashboard.stripe.com (Test mode on) → 3 products with lookup keys → **Developers → API keys** (test key) and **Developers → Webhooks**. Add secrets `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`. | Checkout with card `4242 4242 4242 4242`, switch plan, cancel, failed card `4000 0000 0000 0341`; every webhook delivery shows **200**. | B6 steps 1–7 |
| **L7** | **Production AI check** (no setup; the key is automatic) | In the app: an application → **Application → Proposal questions → Draft with AI**. | The answer uses only your profile and document facts and marks anything missing as `[MISSING: …]`. Report anything invented. | B4 |
| **L8** | **Vercel** | vercel.com → team **synthbridge-ai** → project `grantflow-ai-nexus`. (1) **Settings → Billing**: confirm the team is on **Pro**, because Vercel's Hobby plan doesn't allow commercial use (paid item, needs your yes). (2) **Settings → Git**: Production Branch = `main`. (3) Lovable → Cloud → **Authentication → URL configuration → Redirect URLs**: add `https://grantflow-ai-nexus-*-synthbridge-ai.vercel.app/**`. | Open the latest preview (GitHub → the branch's latest commit → checks → **Vercel → Details**) and sign in with a test account. Confirmation and password-reset emails come back to the preview address. | B9 |
| **L9** | **Custom domain** (changes DNS: your approval) | vercel.com → project → **Settings → Domains → Add** `app.<your-domain>`; add the DNS record Vercel shows at your registrar. Then add secret `APP_URL` = `https://app.<your-domain>` and the same address under Lovable → Cloud → **Authentication → URL configuration** (Site URL and Redirect URLs). | `https://app.<your-domain>` loads with a valid padlock; a password-reset email links back to it. | B5 |
| **L10** | **Legal** | Send the legal entity name and address for the Terms and Privacy pages (C3). Have counsel confirm the "facts with a link" basis (A7). Until counsel confirms, sources marked `curated_facts_with_link` or `needs_permission` stay off. | — | C3, A7 |
| **L11** | **Approve the full release** | Reply **"approve full release"** after the hotfix has run cleanly for a day. Merging it deploys the new site on Vercel and Lovable. | `docs/POST_RELEASE_CHECKS.md` part 2. | `RELEASE_PLAN.md §10` |
| **L12** | **Approve live billing** (last) | Only after L6 passes end to end. Reply **"approve live billing"**; then repeat L6 in live mode and add `STRIPE_LIVE_MODE` = `approved`. | One real $33 purchase on your own card, then refund it in Stripe. | B6 step 8 |

## 2. Optional, after launch

- **Public contact addresses** (Vercel → project → Settings → Environment Variables, then redeploy): `VITE_SUPPORT_EMAIL` (footer) and `VITE_SALES_EMAIL` (Enterprise "Contact us"; falls back to the support address). Until one is set, the Enterprise card says contact details are coming soon. Safe test: the landing page shows the address. Doesn't block launch.

- **Email forwarding of notices** (B2). Keep it off until its safe test passes.
- **C1** attach your two founder organizations to your account; **C6–C8** organization facts and vendor registrations.
- **A3** plan limits: the defaults below apply until you change them.
- **A4** real testimonials (with written permission); **A5** free staging project; **A6** outreach drafts (you send them yourself).
- **B8** leads intake API for partners; **D** paid items.

## Decisions on record

- [x] **Hosting: Vercel** for the website; the backend (database, sign-in, storage, edge functions, scheduled jobs) stays on Lovable Cloud. No data moves.
- [x] **Billing: Stripe**, test mode until L12.
- [x] **Plans (final, 11 Dec 2026):** Individual $33/month or $330/year (1 organization); Team Plus $88/month or $880/year, marked Most popular (3 organizations); Agency $144/month or $1,440/year (10 organizations). The lookup keys keep the internal id `team` for Team Plus.

## A. Reference: approvals and decisions

- **A1 / A1b. Hotfix and full release approvals:** now L3 and L11 above.
- [x] **A2. Billing provider: Stripe** (decided). It is built and tested in test mode. GoHighLevel checkout links are no longer used; leave `GHL_WEBHOOK_SECRET` unset.
- [ ] **A3. Confirm limits per plan.**
  - Current defaults (organizations / members per organization / AI actions per organization per day / storage):

    | Plan | Organizations | Members per org | AI actions per org per day | Storage |
    |---|---|---|---|---|
    | Individual | 1 | 2 | 30 | 1 GB |
    | Team | 3 | 10 | 80 | 10 GB |
    | Agency | unlimited | 25 | 200 | 50 GB |

  - You can change these yourself after the full release, at **sidebar → Internal → Billing admin → Plan limits**. Every change is logged.
  - Also say whether there is a free trial. There is none today; add one in Stripe if you want it.
- [ ] **A4. Testimonials.** Send real ones with written permission when you have them. The generated ones were removed (D5).
- [ ] **A5. Optional: a free Supabase staging project** for rehearsing releases. $0 on the free tier.
- [ ] **A6. Outreach to data owners: review only, nothing is sent.**
  - Drafts for funders, procurement offices, school districts, universities and colleges, and health systems are in `docs/OUTREACH_DRAFTS.md`.
  - Drafts for each individual portal are in the app at **sidebar → Internal → Source registry → a source → Draft request**.
  - Process:
    1. Approve a draft.
    2. Send it yourself from your own mailbox.
    3. Click "I sent it".
    4. Record the answer when it comes.
  - Synara never sends these.
- [ ] **A7. Legal review of data sources.**
  - Some sources are used under "facts with a link": Synara stores only a notice's title, number, deadline and issuer, and links to the official page. It never copies the documents.
  - **Have counsel confirm this basis for a paid product.** Until then, treat every source marked `curated_facts_with_link` or `needs_permission` in sidebar → Internal → Source registry as needing legal review.
  - Sources that need a license or permission stay switched off. The database refuses to enable a source without an authorization basis.
  - The licensing record for each source (basis, terms link, date checked, contact) is kept in the Source registry and in `INTEGRATION_STATUS.md`.
  - **Publicly accessible doesn't mean redistributable.** Commercial databases such as GrantWatch, Candid and Instrumentl, and bid aggregators, are not ingested without a written license that allows it.
- **A8. Live billing approval:** now L12 above.
- [x] **A9. Hosting:** decided, Vercel (see "Decisions on record").

## B. Reference: credentials and settings (exact steps)

### B1. Resend: outgoing email (daily briefings, deadline alerts)
1. Go to https://resend.com/signup and create an account. The free plan is enough to start: 3,000 emails/month, 100/day, and received emails count towards it.
2. Add your sending domain. In **Domains → Add Domain**, enter a subdomain such as `mail.<your-domain>`. A subdomain keeps your main domain's email reputation separate.
3. Add DNS records. Resend shows several; add each one exactly as shown at your registrar:
   - a **TXT** record for SPF;
   - an **MX** record on `send.mail.<your-domain>`;
   - a **TXT** record `resend._domainkey…` for DKIM;
   - optionally a **TXT** `_dmarc` record.

   Wait until Resend shows **Verified**. This takes minutes to a few hours.
4. Create the API key. In **API Keys → Create API Key**:
   - Name: `synara-production`.
   - Permission: **Sending access**.
   - Domain: the domain from step 2.

   Copy the key once (it starts with `re_`) and don't save it anywhere else.
5. In **Lovable → Cloud → Secrets**, add:
   - `RESEND_API_KEY`: the key.
   - `EMAIL_FROM`: `Synara <briefings@mail.<your-domain>>`.
   - `SUPPORT_EMAIL`: your support address.
6. **Safe test:**
   - In the app, open Settings → Daily briefing, turn it on for your own account and pick a time 10 minutes from now.
   - At that time, Resend → **Emails** should show the message as *Delivered*, addressed only to you.
   - Deadline alerts use the same key.

### B2. Resend: incoming email (forward notices to Synara). Keep it off until tested.
The feature stays off until all three settings below exist. Until then, the page says "Email forwarding isn't switched on".
1. In Resend, open **Domains**, add a **separate** domain for receiving, such as `in.<your-domain>`, and enable **Receiving** on it.
2. Add the **MX** record Resend shows for receiving at your registrar. Use only the `in.` subdomain. Never change the MX of the domain your normal mail uses.
3. Add the webhook. In **Webhooks → Add Webhook**:
   - Endpoint URL: `https://cespjhumhcutpqhnkbmk.supabase.co/functions/v1/email-intake`.
   - Events: **email.received** only.
4. Open the new webhook and copy its **Signing secret** (it starts with `whsec_`).
5. Add the settings:
   - In Lovable → Cloud → Secrets:
     - `RESEND_INBOUND_WEBHOOK_SECRET`: the signing secret.
     - `INTAKE_EMAIL_DOMAIN`: `in.<your-domain>`.
   - In Lovable → Project settings → Environment: `VITE_INTAKE_EMAIL_DOMAIN`, the same domain.
6. **Signature verification (already built):** every delivery is checked against the Svix signature headers (`svix-id`, `svix-timestamp`, `svix-signature`) and the signing secret, within a 5-minute window. Unsigned, tampered or replayed deliveries are refused with 401 and nothing is stored.
7. **Safe test, using only your own addresses:**
   - In the app: **Import Opportunity → Create forwarding address**.
   - Forward one real public procurement notice from your own email account. It should appear under "Recent forwarded mail" as *Imported*.
   - Send one from an address that isn't on your team. It should show *Sender not allowed*.
   - In Resend → Webhooks → your endpoint, the deliveries should show **200**.
   - Only tell customers about forwarding after these pass.

### B3. SAM.gov: federal contract opportunities (high priority)
1. Sign in at https://sam.gov with Login.gov.
2. Click your name (top right) → **Account Details**.
3. Go to the **Public API Key** section → **Request API Key** (or "View" if you already have one). Enter the Login.gov one-time code, and the key is shown.
4. In **Lovable → Cloud → Secrets**, add **`SAM_GOV_API_KEY`** = the key. Optionally add `SAM_DAILY_REQUESTS` = `8`; a personal key allows about 10 calls a day.
5. **Personal keys expire after 90 days.** Set a calendar reminder to regenerate it (same place) and update the secret.
   - For more volume, request a free **system account** key: SAM.gov → Workspace → System Accounts. Approval takes 1–4 weeks, and the limit becomes about 1,000 calls a day.
6. **Test:**
   - Within about an hour (the hourly discovery job), sidebar → Internal → Source registry → "SAM.gov contract opportunities" shows *ok* with a date.
   - Discover → Contracts shows federal notices.
   - Never test by pasting a URL that contains the key into chat.

### B4. AI: works without Claude Code
- **Default:** Lovable AI Gateway. `LOVABLE_API_KEY` is provisioned automatically in Lovable Cloud, so nothing needs adding.
- **Provider-independent option:** set the secrets `AI_BASE_URL` (an https OpenAI-compatible endpoint) and `AI_API_KEY`, and optionally `AI_MODEL` and `AI_MODEL_DRAFTING`. See `docs/VERCEL_HOSTING.md` → AI.
- **Cost caps** (optional secrets; defaults in brackets):
  - `AI_DAILY_GLOBAL_LIMIT` (1000);
  - `AI_DRAFT_DAILY_PER_ORG` (40);
  - `AI_IMPORT_DAILY_PER_ORG` (20);
  - `AI_MATCH_REVIEW_DAILY_PER_ORG` (3);
  - `AI_PROFILE_ASSISTANT_DAILY_PER_ORG` (5).

  Each plan's daily AI allowance (A3) also applies.
- **Live test. AI application drafting is not production-ready until this passes; it can't be done from the development environment.**
  1. Use a test organization with a filled-in profile.
  2. Open an application → **Application** tab → **Proposal questions** → add a question with a 150-word limit → **Draft with AI** → select one vault document → **Draft answer**.
  3. Expected:
     - an answer under 150 words that uses only facts from the profile and document;
     - `[MISSING: …]` prompts for anything else;
     - "Drawn from: <your document>".
  4. Also try **Proposal drafts → Generate** on one section.
  5. Tell engineering the result, including anything invented. That is the main thing to look for.

### B5. Domain and app address
1. Connect your domain. Lovable: Project settings → Domains. Or Vercel: Project → Settings → Domains (see B9).
2. Add **`APP_URL`** = `https://app.<your-domain>` in Lovable → Cloud → Secrets. Email links and Stripe's return page use it.
3. Add the same address to the allowed sign-in redirects: **Lovable → Cloud → Authentication → URL configuration**, Site URL plus Redirect URLs.

### B6. Stripe: billing in TEST mode (live payments stay off)
1. Create an account at https://dashboard.stripe.com/register. Make sure **Test mode** is on (the toggle at the top right).
2. Create the products. In **Product catalog → Add product**, create three products: *Synara Individual*, *Synara Team Plus* and *Synara Agency*.
   - Give each product two recurring prices, monthly and annual.
   - Under each price, open **Advanced pricing options** and set the **Lookup key** exactly as below. The app finds prices by these keys, so no price IDs are needed.

     | Product | Monthly price | Monthly lookup key | Annual price | Annual lookup key |
     |---|---|---|---|---|
     | Individual | $33 | `synara_individual_monthly` | $330 | `synara_individual_annual` |
     | Team Plus | $88 | `synara_team_monthly` | $880 | `synara_team_annual` |
     | Agency | $144 | `synara_agency_monthly` | $1,440 | `synara_agency_annual` |
3. Create the API key. In **Developers → API keys**, use the **test** secret key (`sk_test_…`). A restricted test key (`rk_test_…`) also works if it has these permissions:
   - write: Customers, Checkout Sessions, Subscriptions, Customer portal;
   - read: Prices, Products, Invoices.

   **A live key is refused by the app** unless live billing is approved (A8).
4. Add the webhook. In **Developers → Webhooks → Add endpoint**:
   - URL: `https://cespjhumhcutpqhnkbmk.supabase.co/functions/v1/stripe-webhook`.
   - Events:
     - `checkout.session.completed`
     - `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`
     - `invoice.paid`, `invoice.payment_failed` and `invoice.payment_action_required`

   Then copy the **Signing secret** (`whsec_…`).
5. Add the secrets in **Lovable → Cloud → Secrets**:
   - `STRIPE_SECRET_KEY`: the test key from step 3.
   - `STRIPE_WEBHOOK_SECRET`: the signing secret from step 4.
   - Optional: `BILLING_RETURN_ORIGINS` = your Vercel preview address, if you test checkout from a preview (B9).
6. Configure the customer portal. In **Settings → Billing → Customer portal**:
   - allow cancelling, switching plans (add the three products), updating payment methods and viewing invoices;
   - save the configuration.

   Under **Settings → Billing → Subscriptions and emails**, turn on Smart Retries and the failed-payment emails.
7. **Test with Stripe's test cards only:**
   1. Sign in to the app with a test account → **Plans** → pick Team, monthly.
   2. Pay with `4242 4242 4242 4242`, any future date, any CVC. Settings → Subscription should show *Team, active*.
   3. Click **Manage billing** and switch to Agency. Within a minute the app shows *Agency*.
   4. Cancel in the portal. The app shows *cancels at period end*.
   5. Try card `4000 0000 0000 0341`, which attaches but then fails. The app shows a *payment failed* banner.
   6. **sidebar → Internal → Billing admin → Audit log** lists each event once.
   7. In Stripe → Webhooks, every delivery shows **200**.
8. **Live mode (later, needs A8):**
   1. Repeat steps 2–6 with Test mode off.
   2. Replace the two secrets with the live versions.
   3. Add `STRIPE_LIVE_MODE` = `approved`. Without that line, a live key is refused.

### B7. Support address
- `SUPPORT_EMAIL` (secret, used in emails) and `VITE_SUPPORT_EMAIL` (frontend).

### B8. Optional: leads intake API for partners
- `LEADS_INGEST_API_KEY` (secret). Generate a 40+ character random value in a password manager. Needed only if a partner integration is agreed. Share it with the partner directly, never through chat.

### B9. Vercel preview (safe, uses the existing backend)
Vercel already builds every commit of the development branch. Each commit's preview link is in GitHub: the commit's checks → **Vercel** → *Details*.
1. In **Lovable → Cloud → Authentication → URL configuration → Redirect URLs**, add `https://grantflow-ai-nexus-*-synthbridge-ai.vercel.app/**`. Without it, confirmation and reset emails go back to the Lovable address.
2. Open the preview link and sign in with a **test** account. The preview uses the production backend; RLS still applies.
3. Run the 5-minute checklist at the end of `docs/VERCEL_HOSTING.md`.
4. Your live Lovable site keeps running unchanged.
5. **Environment variables on Vercel:** none are required. The backend address and publishable (public) key are in the repository's `.env`, so every build points at the existing backend. Optional: `VITE_SUPPORT_EMAIL`, and `VITE_INTAKE_EMAIL_DOMAIN` once B2 is done. Never add a secret here.
6. **Security headers** (including a Content-Security-Policy) come from `vercel.json`; nothing to configure.

### No longer needed
- `CRON_SECRET`: the database generates and keeps it (D4).
- `SIMPLER_GRANTS_API_KEY`: not used.
- `VITE_CHECKOUT_URL_*` and `GHL_WEBHOOK_SECRET`: replaced by Stripe.

## C. Information engineering needs from you

- [ ] **C1. Sign in once with your founder account** in the app, then tell engineering.
  - Your two organizations, SynthBridge AI & Consulting and CelluRae Health LLC, can then be attached to **your** workspace, never another user's.
  - Engineering needs only your sign-in email, which it already has. Never send passwords or session cookies.
- [ ] **C2. Brand assets:** logo (SVG), colors if they differ, and the support email.
- [ ] **C3. Legal entity name and address** for the Terms and Privacy pages. Counsel should review the drafts.
- [ ] **C5. Commercial grant databases** (GrantWatch, Candid, Instrumentl). Tick one only if you hold a license that allows showing its data to your subscribers: [ ] GrantWatch [ ] Candid [ ] Instrumentl.
- [ ] **C6. CelluRae website.**
  - `cellurae.com` returned "Page not found" on 7 Dec 2026. Restore it or send the correct address.
  - Confirm which services are active and which are planned: collection only or laboratory testing; licenses; geography; delivery model.
- [ ] **C7. Confirm each organization's facts** in the app: open the organization → **Funding profile**. Nothing has been invented; empty fields stay empty.
  - Legal name, entity type, EIN, UBI, UEI/CAGE status, address and service area.
  - Revenue and employee range.
  - Certifications, licenses and insurance, each with its document uploaded to the vault.
  - Past performance, primary NAICS and target award size.
  - Sweet Home, Pathways and Quaint render only in a browser, so use **paste text** in the profile assistant.
- [ ] **C8. Vendor registrations.**
  - Work through `docs/VENDOR_REGISTRATION_CHECKLIST.md`: King County, Pierce County, Seattle, Bellevue, Tacoma, school districts, universities and colleges, health systems, WEBS and SAM. It gives official links and where to turn on email notifications.
  - Then forward the notices to your Synara forwarding address (B2), or upload the RFP in **Import Opportunity**. Synara never logs in to portals on your behalf.

## D. Paid items (nothing is enabled without your "yes")

| Item | Why | Cost estimate |
|---|---|---|
| Resend Pro | More than 3,000 emails a month, sent plus received | $20/month |
| Lovable plan with point-in-time backups | Production-grade data recovery | see Lovable pricing |
| Lovable AI credits top-up | AI use grows with customers; capped per organization | usage-based |
| Stripe | Card processing (test mode is free) | 2.9% + 30¢ per successful charge; Stripe Tax 0.5% if enabled |
| Vercel Pro (only if you move hosting and need team features or commercial use) | Hosting | $20 per member per month; the Hobby plan is for non-commercial use |
| Authorized web-search API (Brave, Bing or Google Programmable Search) | Finds new official solicitation pages to review | about $3–$15 per 1,000 queries; capped budget proposed first |
| Candid / Foundation Directory API | Private foundation grants (licensed) | paid subscription |
| Commercial bid aggregator license (GovSpend, BidNet, Periscope) | Local bids behind portals, only if the license allows redistribution | quote required |
| Connect-your-mailbox (Gmail/Outlook) | Reads notices without forwarding. Needs Google's paid security assessment (CASA) and Microsoft publisher verification. Forwarding (B2) needs neither. | about $500–$4,500/year |

## E. How production runs without anyone online

Nothing in production depends on Claude Code or a developer session.
- **Scheduled jobs** run inside the production database (pg_cron): discovery hourly, link checks every 6 hours, a daily status refresh, daily matching, AI match review, briefing preparation and sending, and deadline alerts.
  - Each job calls its edge function over HTTPS with a secret the database generated itself. Calls without it are refused.
- **Services:**
  - Email goes through Resend (B1/B2).
  - AI goes through the Lovable AI Gateway or your own provider (B4). Without AI, the rule-based results continue.
  - Billing goes through Stripe (B6).
- **Failures** are recorded in `job_runs`. They show on **sidebar → Internal → Coverage** (latest run of each job) and on the admin health card.
