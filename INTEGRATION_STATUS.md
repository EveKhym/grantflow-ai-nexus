# INTEGRATION STATUS

Audit date 2026-12-07. Status key: ✅ working in code · ⚠️ partial or misconfigured · ❌ missing · 🔒 needs founder credential or decision · ❓ can't verify from the repo (live config not reachable from the audit environment).

| Integration | Purpose | Status | Evidence / notes | Credential owner |
|---|---|---|---|---|
| Supabase (Lovable Cloud) | DB, auth, storage, functions, cron | ✅ | project `cespjhumhcutpqhnkbmk`; `src/integrations/supabase/client.ts` | Lovable (managed) |
| Supabase Auth email | Verification and reset emails | ❓ | Whether confirmation is required and whether a custom SMTP is set are dashboard settings | Founder (dashboard) |
| Grants.gov API | Federal grant discovery | ✅ (dev branch) | **New `discovery-run` adapter:** full coverage of all posted and forecasted opportunities (1,348 live on 2026-12-07) in one listing call, incremental per-item detail enrichment, and closure of items no longer listed. Legacy `grants-gov-sync` (500 cap) stays in place for the existing matching worker until Phase 7. No key. | none |
| Federal Register API | Federal funding notices (leads) | ✅ (dev branch) | Funding-notice titles only (NOFO/NOFA, applications for new awards). Stored as leads (verification pending) unless they merge with an official record by opportunity number. No key. | none |
| Simpler.Grants.gov API | Richer federal data | ⏸ not used | Returns 401 without a key. Registered in the source registry, disabled. No adapter uses it yet; Grants.gov's own API covers federal grants. | — (not requested) |
| SAM.gov opportunities API | Procurement | ⛔ needs key | Registered, disabled. | `SAM_GOV_API_KEY` (B3) |
| SBIR.gov API | SBIR/STTR solicitations | ⛔ blocked | Returns 403 to automated requests. SBIR/STTR grant opportunities are covered through Grants.gov. | none |
| California Grants Portal (data.ca.gov CSV) | State grants (CA) | ✅ (dev branch) | Official State Library dataset, public domain, daily. 2,041 rows; 156 active or forecasted ingested on 2026-12-07. Items leaving the active set are closed automatically. Uses the CSV because robots.txt disallows the API. | none |
| Curated official pages (`curated-corporate`, `curated-individual`) | Corporate, association and individual programs | ✅ (dev branch) | 4 programs curated 2026-12-07: WomensNet Amber Grant (with disclosed $15 fee), NASE Growth Grants (membership required), Walmart Local Community Grants (FY27, expired), FCA Emergency Grants for Artists (individuals). All 4 confirmed live against their official pages. Daily re-confirmation, robots.txt respected. | none |
| FedEx, Hello Alice | Corporate | ⛔ blocked | Refuse automated access (403 / 429). Registered as blocked; manual curation only. | none |
| GrantWatch, Candid, Instrumentl | Commercial databases | ⛔ not licensed | Registered, disabled. Needs a license that permits redistribution (C5). | paid |
| Official-link monitor (`link-check`) | Broken-link detection | ✅ (dev branch) | Every 6 h, 50 links, weekly recheck. Only 404/410/DNS failures mark a link broken; bot protection is inconclusive. | none |
| Lovable AI Gateway (Gemini) | Extraction, matching, drafting | ✅ / ❓ | `LOVABLE_API_KEY` is auto-provisioned; usage spends Lovable credits. One function uses a *preview* model. | Lovable (billing) |
| Resend | Deadline alerts, daily briefing email | ⚠️ 🔒 | Sender is the sandbox `onboarding@resend.dev`, so mail only reaches the Resend account owner. Needs `RESEND_API_KEY` and a verified domain (`EMAIL_FROM`). | Founder (B1) |
| Resend inbound (receiving) | Subscribers forward procurement notices to Synara | 🔒 off until configured | `email-intake` function built and tested (Svix signature, replay window, sender allow-list, attachment limits). Needs `RESEND_INBOUND_WEBHOOK_SECRET`, `INTAKE_EMAIL_DOMAIN`, `VITE_INTAKE_EMAIL_DOMAIN`. | Founder (B2) |
| GoHighLevel | Checkout (retired) | ⛔ | Replaced by Stripe (D24). The webhook function remains for old events; leave `GHL_WEBHOOK_SECRET` unset. | — |
| Stripe (direct) | Checkout, portal, subscriptions | ✅ built, test mode 🔒 | `billing-checkout`, `billing-portal` and `stripe-webhook`. Tested locally against a Stripe stand-in (`scripts/billing-sim.ts`). Waiting for the test key and webhook secret (checklist B6). Live mode is refused without approval. | Founder |
| Leads ingest API | Curated/foundation leads | ✅ 🔒 | Needs `LEADS_INGEST_API_KEY` set | Founder (or engineering generates it) |
| SAM.gov Opportunities API | Government procurement | ❌ 🔒 | Not built. Needs a free SAM.gov public API key (requires a login.gov account). | Founder |
| SAM.gov Entity API | UEI/CAGE validation, registration status | ❌ 🔒 | Same key as above | Founder |
| State / local grant portals | Geographic discovery | ❌ | Not built. Sources vary by state: CA Grants Portal API, NY, TX, and others. Engineering will start with the states that offer open data. | none (mostly public) |
| Foundation / corporate grants | Private funding | ❌ | No free comprehensive API exists. Options: Candid/Foundation Directory (paid), IRS 990-PF bulk data (free), curated leads. | Founder (only if paid) |
| US Census Geocoder | Address → ZIP/county/FIPS | ❌ | Free, no key. Engineering can build it without you. | none |
| ZIP/County crosswalk (HUD/Census) | ZIP search | ❌ | Free public data | none |
| Error monitoring (e.g. Sentry) | Production observability | ❌ 🔒 | Free tier is sufficient at launch | Founder (account) |
| GitHub Actions CI | Lint/type/test/build/RLS tests | ❌ | No cost on a private repo within the free minutes | none |
| Google Drive / Dropbox / Gmail / Zapier / Twilio | Listed as "Coming soon" | ❌ | Placeholder list in `Settings.tsx`. Not needed for launch. | — |
| SynthCore OS | Future SynthBridge connection | ❌ | Disabled switch in `Settings.tsx`. Not needed for launch. | — |
| Custom domain | Synara branding | ❌ 🔒 | The app runs on `*.lovable.app`. Alert links are hard-coded to it. | Founder |

## Secrets referenced by code
| Name | Required by | Set? |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | all functions | auto (Lovable) |
| `LOVABLE_API_KEY` | 4 AI functions | auto (Lovable) |
| `RESEND_API_KEY` | `deadline-alerts` | ❓ |
| `GHL_WEBHOOK_SECRET` | `ghl-billing-webhook` | ❓ |
| `LEADS_INGEST_API_KEY` | `leads-ingest` | ❓ |
| `CRON_SECRET` *(new, planned)* | all cron-invoked functions | to create (engineering generates; set in Lovable Cloud secrets) |
| `SAM_GOV_API_KEY` *(planned)* | procurement sync | 🔒 founder |

Secret values must never be committed to this repo. Set them in Lovable Cloud → Secrets.
