# PROJECT REQUIREMENTS — SYNARA AI · Synara Funding OS · powered by SynthBridge

This is the single source of truth for **approved requirements**. Anything recorded here as approved stays approved unless the founder changes it. Add new requirements as they arrive. Never delete one silently: mark it *superseded* and give the date.

Sources: **[F1]** founder brief (2026-12-07, session 1) · **[F2]** founder instruction (2026-12-07, session 1, persistence and phase execution) · **[R]** original Lovable build spec in `README.md` (still binding unless superseded) · **[X1]** founder spec "Nationwide Funding Intelligence Expansion and Data Quality Requirements" (2026-12-07, session 1): an extension of the approved production specification, recorded in §8. · **[X2]** founder Funding & Opportunity OS instruction (2026-12-07), recorded in §9 · **[X3]** founder instruction "alternative discovery, email intelligence, manual import, source partnerships, application preparation" (2026-12-07), recorded in §10.

---

## 1. Product identity [F1]
- **Product name:** SYNARA AI. **Product line:** Synara Funding OS. **Endorsement:** "powered by SynthBridge".
- **Previous name:** GrantFlow OS. Every user-facing reference gets rebranded.
- **Positioning:** a fully automated, subscription-based funding intelligence platform.
- **Customers:** businesses, nonprofits, startups and grant-writing agencies across the **United States**.
- **Visual style [R]:** premium, modern, high-trust. Black, charcoal, gold, platinum, white. Kept until the founder supplies new brand assets.
- **Brand constants** live in `src/lib/brand.ts` (frontend) and `supabase/functions/_shared/brand.ts` (emails). Never hard-code the name elsewhere.

## 2. Required platform capabilities [F1]
| # | Capability | Notes |
|---|---|---|
| C1 | Nationwide grant discovery | Federal (Grants.gov) plus state/local, foundation and corporate sources over time |
| C2 | ZIP code and geographic search | ZIP, county, state and radius. Company location is geocoded. |
| C3 | Government procurement | SAM.gov contract opportunities (NAICS/PSC/set-asides) |
| C4 | Intelligent eligibility matching | Entity type, geography, focus, amount and deadline, with an explanation |
| C5 | Secure document vault | Per company, role-gated, lockable [R §4] |
| C6 | Automated AI grant-writing agents | Requirements extraction → drafting → self-review. Human approval is required before submission. |
| C7 | Application preparation | Requirements checklist, tasks, versions, export |
| C8 | Daily funding alerts | Digest of new matches plus deadline reminders |
| C9 | Multi-company management | Agencies manage many client companies |
| C10 | Paid subscriptions | Plans with enforced limits and self-serve management |

## 3. Binding functional requirements from the original spec [R]
- Authentication: sign-up, login, forgot password, email verification, role-based access.
- Dashboard: grants found, applied, upcoming deadlines, approved, pending, companies, tasks due, recent activity. Every card links to the correct page.
- Company profile fields: name, entity type, EIN, website, address, contact email, phone, founder, mission, programs, target population, funding needs, focus categories.
- Vault categories (13) and access levels: owner_only, admin_only, grant_writer, team_view, no_access. Documents can be locked. **Users never see documents they lack access to.**
- Roles: Owner (everything), Admin (companies, grants, documents, team), Grant Manager (pipeline and tasks), Grant Writer (assigned grants and permitted docs), Reviewer (review drafts only), Viewer (read-only).
- Discovery filters: amount, deadline, business type, nonprofit/for-profit eligibility, industry, location, women-owned, minority-owned, healthcare, housing, workforce, senior care, dementia care, community impact.
- AI match labels: Strong Fit / Good Fit / Possible Fit / Not Recommended, each with a written explanation.
- AI proposal sections: executive summary, statement of need, program description, budget narrative, impact statement, founder bio, sustainability plan, and grant-specific answers. **Text is editable before saving. Nothing auto-submits without user approval.**
- Pipeline stages (10): New … Archived. Per-grant fields: assignee, deadline, notes, required docs, link, submission date, follow-up date, award amount, decision notes.
- Tasks connect to a grant and a company, with priority, status and notes.
- Deadline reminders at 30/14/7/1/0 days, shown in the dashboard. Email and SMS come later.
- Application workspace tabs: overview, eligibility, required documents, draft answers, budget, notes, team tasks, submission tracking.
- **No fake integrations. No fake data** unless it's clearly labeled as sample data.
- Mobile responsive. Loading, empty and error states throughout. Confirmation before deleting documents, companies or grants.
- A "Connect to SynthCore OS" setting exists but stays **disabled** until approved.

## 4. Operating constraints [F1][F2] (never violate)
1. **Preserve the existing Lovable application and production data.** Migrations are additive and reversible. No destructive data changes.
2. **Do not modify unrelated repositories.** Scope is `EveKhym/grantflow-ai-nexus` only.
3. **No duplicate infrastructure.** Production stays on the existing Lovable Cloud (Supabase) project `cespjhumhcutpqhnkbmk`.
4. **Do not activate paid services** without explicit founder approval.
5. **Never expose credentials.** Secrets go only in Lovable Cloud → Secrets, never in the repo, logs or chat.
6. **Never merge into `main` (production) without founder approval.** Work on the development branch.
7. **Minimize founder involvement.** Engineering makes technical decisions independently. Everything that needs authorization goes into `FOUNDER_ACTION_CHECKLIST.md`.
8. Keep the persistent files current: `CLAUDE.md`, `PROJECT_REQUIREMENTS.md`, `PROJECT_PROGRESS.md`, `IMPLEMENTATION_PLAN.md`, `FOUNDER_ACTION_CHECKLIST.md`. Consult them at every session start and after every context compaction. **Don't repeat completed work.**
9. Test each phase before moving on.

## 5. Security requirements
- **Tenant isolation:** a company is a tenant. Every table and storage path is protected by RLS that checks membership through the `app_private.*` SECURITY DEFINER helpers.
- **Billing state is server-owned.** Only `service_role` (webhooks) can change plan or subscription fields.
- **Subscription enforcement is server-side**, in RLS and edge functions, not only in the UI.
- **Every edge function authenticates:** a user JWT plus a tenant-membership check, `CRON_SECRET` for scheduled jobs, or a signed webhook.
- The vault enforces document access levels in both table and storage policies.
- The role matrix from §3 is enforced in the database.
- AI prompt-injection defenses: untrusted content goes inside data tags, and outputs are validated and clamped.
- Dependencies stay free of known high or critical vulnerabilities.
- Every security fix ships with an automated test (`supabase/tests/`).

## 6. Engineering decisions (made by engineering; recorded so they aren't relitigated)
| ID | Decision | Date |
|---|---|---|
| D1 | Stay on Lovable Cloud/Supabase. No migration. | 2026-12-07 |
| D2 | AI goes through the Lovable AI Gateway behind a shared module. Provider swap stays possible. | 2026-12-07 |
| D3 | Interim (pre-Phase-3): a company's access derives from its **owner's** subscription, so invited teammates inherit it. Phase 3 introduces `accounts`. | 2026-12-07 |
| D4 | Cron→function auth uses a DB-generated secret (`app_private.cron_secret`) that the cron job reads and the function verifies through the service-role RPC `verify_cron_secret`. No founder action needed. | 2026-12-07 |
| D5 | Unverified testimonials and statistics are removed from marketing pages until the founder supplies verified ones (FTC 16 CFR 465). Reversible. | 2026-12-07 |
| D6 | Geographic data: US Census Geocoder (free, no key) plus public ZIP/county crosswalks. | 2026-12-07 |
| D7 | [X1] One **shared canonical catalog** (`funding_opportunities`) fed by all sources, with per-source provenance (`opportunity_source_records`). Personalization (matches, checklists) stays private per tenant. The legacy `grant_opportunities_raw` is kept as the Grants.gov staging table and is backfilled into the catalog. | 2026-12-07 |
| D8 | [X1] A source can run automated ingestion only when its registry row has **licensing = permitted** and **technical status = ok**. The database enforces this with a check constraint, not just the UI. | 2026-12-07 |
| D9 | [X1] Verification status and completeness are computed **deterministically in SQL** (dates, link checks, required fields). AI may extract fields but never sets a status and never overrides a mandatory eligibility failure. | 2026-12-07 |
| D10 | [X1] Records from web search, Federal Register notices, newsletters and user/provider submissions enter as **leads** (`verification_pending`). They only become *Verified and open* after confirmation against the provider's official page or an official API. | 2026-12-07 |
| D11 | [X1] Unknown fields stay NULL, and `field_notes` records `unknown`, `not_published` or `not_applicable` per field. The UI renders those words and never invents values. | 2026-12-07 |
| D12 | [X1] The scholarship module ships behind the `scholarships` feature flag (off), with minimal student fields. | 2026-12-07 |
| D14 | [X1] Corporate, foundation and individual programs without an API are **curated from the provider's official pages** (facts only, with links back). They are ingested through a lead-trust source and become *verified* only when the automated monitor finds every recorded "marker" text on the live official pages. Any change withdraws the confirmation until re-curation. Recurring deadlines are read from the official page and never projected. | 2026-12-07 |
| D15 | [X1] Automated fetching respects robots.txt (e.g. data.ca.gov disallows `/api/`, so the published CSV is used) and sites that refuse automated access (FedEx 403, Hello Alice 429) are registered as *blocked*, never worked around. | 2026-12-07 |
| D16 | [X1] Subscriber search shows only provider-confirmed listings by default (verified open, upcoming, rolling, deadline changed). Pending, incomplete, expired and closed listings appear only when explicitly requested, and are labelled. | 2026-12-07 |
| D13 | Cloud dev-session network: a personal environment `grantflow-ai-nexus` allows read access to official free US-government APIs for live adapter tests. Production ingestion runs in Supabase edge functions, which aren't affected by this. | 2026-12-07 |
| D17 | [X2] Every profile is an **organization or an individual** (`companies.profile_kind`). Individuals are never asked for business registrations. *(Recorded retroactively; used since Phase 6.)* | 2026-12-07 |
| D18 | [X2] Founder and test profiles hold only founder-stated facts or facts quoted from the official website. Identifiers, revenue, certifications, licenses and ownership stay unconfirmed until the person confirms them. *(Recorded retroactively.)* | 2026-12-07 |
| D19 | [X2] Every profile field keeps its provenance (`field_provenance`: founder-stated, website quote, AI suggestion, confirmed). Unconfirmed AI suggestions never count in eligibility. *(Recorded retroactively.)* | 2026-12-07 |
| D20 | [X3] **robots.txt permission alone is not authorization.** An enabled source must record an `authorization_basis` (government public notice, open-data licence, API terms, written permission, commercial licence, or facts-with-link curation), and its redistribution terms must not be prohibited, private-use-only or awaiting permission. The database enforces this (`funding_sources_authorization_gate`). Requests for feeds or permission are drafted in the Source registry and sent only by a person. *(Migration `20261207242000` and test 090 call this "D17"; it is D20.)* | 2026-12-07 |
| D21 | [X3] **Private opportunities** (pasted, uploaded, linked or forwarded by a subscriber) live in `private_opportunities`, are visible only to that organization's members, and never enter the shared catalog or search. They link to a catalog listing when one matches. | 2026-12-07 |
| D22 | [X3] Imported text is **data, never instructions.** Facts are extracted by rules first; AI only fills gaps with verbatim quotes, and rule values win. Sentences that read like instructions to an AI are dropped from extraction, quotes, requirements and drafting prompts, with a warning. URLs are fetched once with an honest User-Agent and robots.txt; logins, 401/403/429, CAPTCHAs and private addresses are refused, never worked around. | 2026-12-07 |
| D23 | [X3] **Application approval is server-owned.** Only `approve_application` (Owner/Admin/Grant Manager) records it, after deterministic eligibility, deadline and blocked-item checks and an explicit acknowledgement of each open mandatory item. Any later edit withdraws it (content hash). A prepared application can't be marked Submitted without a current approval. Synara never submits on anyone's behalf; it shows only the official route (an email address only when the official text states it). | 2026-12-07 |
| D24 | **Billing is native Stripe** (founder decision A2, 7 Dec 2026). Test mode only until the founder approves live payments; the server refuses live keys unless `STRIPE_LIVE_MODE=approved`. Prices are found by lookup keys `synara_<plan>_<monthly\|annual>`. Plan limits live in `plan_limits` and are editable by platform admins with an audit log. GoHighLevel checkout is retired. | 2026-12-07 |
| D25 | **The AI layer is provider-neutral.** Edge functions call any OpenAI-compatible endpoint: the Lovable AI Gateway by default, or `AI_BASE_URL` + `AI_API_KEY`. Keys stay on the server. Cost controls are in the database: per-feature caps, the plan allowance and a global cap. AI features are not called production-ready until a live request has been tested. | 2026-12-07 |
| D26 | **Vercel may host the frontend; the backend stays on Lovable Cloud.** No database is created and no data is migrated. The production domain moves only with founder approval, after a tested preview. | 2026-12-07 |
| D27 | **Application questions.** Answers are drafted only from the confirmed profile and vault documents the user may open, with `[MISSING: …]` placeholders, and are never auto-saved. The database refuses a final answer over its word or character limit. Approval needs final answers or an acknowledgement per question. ZIP packages include vault attachments only after approval. | 2026-12-07 |

## 7. Pending founder decisions
These are tracked in `FOUNDER_ACTION_CHECKLIST.md`: billing provider (Stripe or GoHighLevel), pricing confirmation, testimonials, staging project, credentials, domain, and the production specification.

## 8. Nationwide Funding Intelligence Expansion and Data Quality [X1] (approved 2026-12-07)
This extends the approved production spec. Preserve all existing functionality, security, architecture, branding and completed work. Don't restart the app or create another repository.

**8.1 Core.** Discovery is **not Grants.gov-exclusive.** Sources include government, corporations, foundations, nonprofits, small-business organizations, philanthropic institutions and associations.

**8.2 Applicant types.**
- Supported: small businesses, established businesses, startups, entrepreneurs, nonprofits, individuals, independent professionals, artists/creatives, researchers, government contractors, consultants/agencies, students.
- **Individuals can register without a company** and add a business later.
- **An account can hold multiple applicant profiles.**
- A scholarship module is prepared without delaying release.

**8.3 Multi-source engine.**
- Access methods: official APIs, public datasets, RSS/Atom, official announcement pages, permitted websites, authorized web-search APIs, licensed databases, authorized newsletters, authorized CSV imports, user-submitted URLs, official PDFs, provider submissions.
- Discovery and monitoring run on a schedule.
- A source discovery service evaluates legality. A new source must pass **verification, licensing and technical-access checks** before automated ingestion.

**8.4 Source registry** covers:
- **Federal:** Grants.gov, Simpler.Grants.gov, agency announcements, USDA, HRSA, HHS, HUD, DOL, Commerce, DOE, NSF, SBIR/STTR and others.
- **State and local:** all 50 states plus DC, including state economic development/commerce, county, city, regional, workforce, community-development and tribal programs.
- **Corporate and small-business:** e.g. Hello Alice, IFundWomen, WomensNet/Amber Grant, NASE, Visa, Mastercard, FedEx, Verizon, Comcast, corporate foundations, banks, chambers, SBDCs, CDFIs, associations.
- **Foundations and nonprofits:** private, community, corporate, regional, family, healthcare and workforce foundations; United Way; faith-based funders.
- **Individual funding:** artist, professional development, fellowships, research, competitions, emergency/housing/educational assistance, career transition. **Distinguish personal-assistance benefits from competitive grants.**
- **Commercial databases** (GrantWatch, Candid, Instrumentl): verify licensing first. Don't purchase anything or assume redistribution rights. Don't assume a listed organization has an open opportunity.

**8.5 Authorized web search.**
- Query dimensions: ZIP, city, county, state, industry, NAICS, business type, applicant type, purpose, stage, ownership, certifications, population served, amount, application period.
- Results are **leads**: verify each with the original provider.
- Don't rely on snippets or AI summaries.
- Never bypass restrictions, CAPTCHAs, authentication or paywalls.

**8.6 Detail-page fields.**
- Title, provider, provider website, category, official source URL, direct application URL, instructions, amount/range, total pool, number of awards, open date, deadline and deadline timezone.
- Geographic eligibility, eligible applicant types, industries, business age, revenue, employee count, ownership, certifications, registrations.
- Supporting documents, application questions, eligible and ineligible expenses, matching funds, application fee, membership, award restrictions, reporting, notification timeline, contact, FAQ.
- Last verification date and verification status.
- Use *unknown*, *not published* or *not applicable* where needed. **Never fabricate.** Link official documents, and tie each requirement to its source section or page.

**8.7 Verification pipeline.**
- Statuses: **Verified and open · Upcoming · Rolling application · Verification pending · Incomplete information · Deadline changed · Closed · Expired · Withdrawn · Unable to verify.**
- A reachable page ≠ an active opportunity.
- A **completeness indicator**, separate from the match score.
- Recheck high-priority opportunities before preparation and before submission.

**8.8 Legitimacy checks.**
- Flags: suspicious provider, government impersonation, guaranteed awards, banking-credential requests, suspicious fees, unverified payment requests, broken links, inconsistent deadlines, recycled expired listings.
- Not all fees are fraud. Disclose legitimate fees.
- Distinguish the Synara subscription from external fees. SAM.gov and Grants.gov registration are **free**.
- Never guarantee legitimacy.

**8.9 Funding Readiness Center.**
- Registrations covered: EIN, SAM.gov, UEI, CAGE, Grants.gov, Login.gov, AOR, state registration, licenses, state vendor, city/county procurement, 501(c)(3), WOSB, EDWOSB, minority, veteran, SDB, 8(a), HUBZone and others.
- Each one shows: explanation, who needs it, when it's required, official link, verified cost, verified processing time, documents, status, expiration, renewal reminder, relevant opportunities.
- Not every registration applies to everyone. UEI ≠ CAGE. Organizations need SAM to apply on Grants.gov; individuals applying as individuals don't. Private and local grants are evaluated individually.

**8.10 Personalized eligibility checklist.**
- Results: satisfied, not satisfied, needs confirmation, missing documents, missing registrations, expiring certifications, geography, use restrictions, fees, membership, matching funds.
- **Deterministic checks run before AI. An AI score never overrides a mandatory failure.**
- Users can update their profile from the checklist, and it recommends registrations.

**8.11 Application experience.**
- Detail page with save, add to pipeline and assign.
- **"Prepare My Application"**: retrieve info and documents → identify gaps → draft answers → proposal → budget → completeness review → exportable package.
- **"Visit Official Application Portal"** with an explanation of the submission process.
- Never fabricate a URL. **Final user approval is required before external submission or disclosure of sensitive documents.**

**8.12 Scholarships** sit behind a feature flag with minimal data collection. No unnecessary sensitive student information. Don't delay the release for them.

**8.13 Automated monitoring.**
- Tracks: new opportunities, updates, new providers, deadline changes, closures, broken links and eligibility updates.
- Removes expired opportunities, recalculates matches and sends notifications.
- Runs daily plus on source-specific schedules, with caching, rate limits, retries and incremental sync.
- **One shared verified catalog with private personalized matching.** No per-subscriber searching.

**8.14 Admin source coverage dashboard.**
- Per-source metrics (counts, freshness, errors, costs), with enable/disable and configuration.
- Shows **actual** coverage.

**8.15 Transparency.**
- **Report Incorrect Information** on every opportunity. Explain missing information.
- No award guarantees.
- **Don't advertise comprehensive or nationwide coverage until it's demonstrated.**

**8.16 Release priorities.**
1. Security/stability.
2. Real multi-source discovery.
3. Complete verified detail pages.
4. ZIP/city/county/state/industry search.
5. Business, nonprofit and individual profiles.
6. Eligibility and readiness.
7. AI application preparation.
8. Automated daily discovery and notifications.
9. Subscription and billing verification.
10. Continuous expansion.
11. Scholarships later.

The **initial release must show multiple independent source categories**, not Grants.gov alone.

**8.17 Acceptance tests.**
1. WA small business by ZIP.
2. Nonprofit with a private foundation.
3. Individual without a business.
4. Startup, nationwide corporate.
5. Healthcare industry.
6. Applicant missing SAM.
7. Individual not requiring SAM.
8. Private grant without federal registration.
9. Expired opportunity.
10. Broken link.
11. Duplicates across sources.
12. Missing eligibility info.
13. Legitimate grant with a disclosed fee.
14. Scheduled discovery running independently of Claude Code.

Live tests use real verified opportunities. Simulated tests use clearly separated fixtures.

**8.18 Final delivery report** covers:
- Integrations and their exact URLs.
- Geographic coverage.
- Counts: verified active; private/corporate; individual; federal/state/local.
- Schedule and verification methods.
- Test results and limitations.
- Licensing.
- Founder actions.
- Recurring costs.
- Deployment status.

**8.19 Additional constraints.**
- Don't purchase subscriptions.
- Don't assume subscriber access permits commercial redistribution.
- Collect only information needed for matching.
- Implement working functionality with evidence, not UI placeholders.

## 9. Funding & Opportunity OS: grants **and** contracts [X2] (approved 2026-12-07)
The founder's "SYNARA AI Funding & Opportunity OS" instruction of 2026-12-07. It extends §8. Where it conflicts with earlier text, §9 wins. No separate master-specification file was supplied; §1–§9 here are the persistent record of every approved instruction. If a separate master document exists, the founder adds it to the repo (checklist C6) and it gets merged here.

**9.1 Nationwide discovery.**
- Expand beyond Grants.gov and California. **Washington State first**, then scalable coverage of all 50 states, counties, municipalities, private foundations, corporate programs, nonprofit funders and individual grant programs.
- Small grants ($500, $1,000, $2,000, $5,000) are in scope, as well as large ones.
- An **authorized intelligent web-discovery engine** continuously finds new funding *sources*, not only manually configured sites. It respects §4 constraints, robots.txt and terms (D15). Discovered sources and listings enter as leads (D10) and become verified only against official pages or APIs.

**9.2 Contracts & Projects (core launch requirement, not optional).** Discovery covers:
- SAM.gov contract opportunities.
- Washington WEBS.
- State procurement portals.
- City and county procurement.
- School districts, colleges and universities.
- Hospitals and healthcare organizations, and other public agencies.
- Commercial procurement.

It handles RFPs, RFQs, tenders, invitations to bid, sources sought and RFIs.
- The UI has three tabs: **Grants**, **Contracts & Projects**, **All Opportunities**.
- Every opportunity links directly to the **issuing organization's own application or submission destination**. Subscribers never need to buy another discovery subscription. Third-party aggregators are leads, never the destination.

**9.3 Multi-organization profiles.**
- One subscriber account holds many organizations.
- Each organization has its own business details, NAICS codes, certifications, registrations, documents, eligibility results and recommendations.
- Individual applicants work without a business profile.
- AI-assisted profile completion: suggestions only, confirmed by the user, never invented.
- **Authoritative NAICS recommendations**: codes are validated against the official Census NAICS 2022 list.

**9.4 Application preparation on the detail page.**
- Complete requirements, a personalized eligibility assessment and a missing-document checklist.
- Required registrations, official instructions and the direct application destination.
- AI application preparation, proposal and budget generation, and application tracking.
- **Preparing ≠ submitting.** Synara never submits on a subscriber's behalf without explicit final approval (§4).

**9.5 Autonomous operation.**
- Daily discovery, verification, updates and matching with no Claude Code involvement.
- Scheduled jobs, failure monitoring, retries, duplicate detection and cost controls (budgets for AI and paid APIs).
- Personalized **daily briefings** and "ready to apply" lists.

**9.6 Founder testing.** Washington State and King County come first. Each of these organizations must get distinct recommendations:
- Sweet Home Private Care LLC.
- Pathways of Hope Foundation.
- SynthBridge AI & Consulting.
- CelluRae Health.
- Quaint Management & Staffing.

Use verified business information only and never fabricate. Official websites: sweetprivatecare.org, pathwaysofhope.life, quaintmanagement.com, synthbridgeai.com (branding and printing, promotional products, school and sports uniforms, scrubs and professional apparel, marketing, consulting, AI solutions, automation, digital systems, professional development and corporate training) and cellurae.com (screening, specimen collection, workforce compliance, diagnostic collection and wellness; the site must be checked for active vs planned services). These profiles also test the **AI Business Profile Assistant** that subscribers will use. NAICS and PSC codes are recommended from authoritative datasets. EIN, UBI, UEI, CAGE, revenue, certifications, licenses and capabilities are never invented; missing facts are marked as needing founder confirmation. Profiles are built from facts the founder has supplied. Unknown facts stay unknown, and the founder confirms them in checklist C7.

**9.7 Quality controls.**
- A feature is never marked complete without working, tested functionality.
- No live billing, no merge to `main` and no production infrastructure change without approval.
- Interrupt the founder only for credentials, authorization, payment, licensing approval or a production release decision.

## 10. Authorized alternative discovery, private intake and application preparation [X3] (approved 2026-12-07)

### 10.1 Alternative opportunity discovery
Where a procurement portal restricts automated access, it is never bypassed. Authorized routes, in order of preference:
- official APIs and public data feeds;
- authorized web-search APIs (paid; checklist D);
- publicly indexed official solicitation announcements and official PDF documents;
- authorized RSS feeds;
- procurement notification emails and grant newsletters forwarded by subscribers;
- direct provider partnerships;
- licensed commercial data;
- subscriber-submitted URLs and documents.

robots.txt permission alone is not authorization for commercial collection or redistribution (D20).

### 10.2 Opportunity email intelligence (optional per organization)
Each organization can turn on a private forwarding address (`opps+<token>@<INTAKE_EMAIL_DOMAIN>`). The system:
- classifies grant and procurement notices;
- extracts title, number, issuer, deadline, instructions and official links;
- reads PDF, DOCX and TXT attachments (at most 5, 10 MB each);
- detects duplicates;
- assesses eligibility per organization;
- includes new private opportunities in the daily briefing.

Safeguards:
- **Senders:** only team members' addresses or listed senders are accepted.
- **Webhooks:** they are signature-verified with replay protection.
- **Prompt injection:** email content is data only (D22).
- **Privacy:** private opportunities stay out of the shared catalog (D21).

Connecting a mailbox by OAuth is prepared, not built (third-party security assessment required; checklist D).

### 10.3 Manual opportunity import
Subscribers can paste a URL or text, or upload an announcement, RFP, RFQ, IFB or solicitation (PDF, DOCX, TXT). Synara:
- extracts what is stated (each fact with its sentence);
- identifies requirements;
- assesses eligibility deterministically;
- lists missing documents;
- starts an application.

This works whether or not the opportunity is in the catalog.

### 10.4 Source partnership management
The source registry records, for each source:
- issuer and official website;
- procurement portal;
- public data, API and email notification availability;
- vendor registration requirements;
- licensing and redistribution terms;
- authorization basis;
- partnership contact;
- integration status;
- last verification date.

Draft requests for data feeds or written permission are generated for admins. They are never sent by the system; a person approves, sends and records the reply.

### 10.5 Application preparation (priority; not blocked by source coverage)
- grant and contract proposal drafting, including the capability statement;
- budget and pricing;
- a compliance matrix and missing-document checklist;
- official instructions, with direct-to-source application links;
- submission email shown only when quoted from the official text;
- exportable package (print/PDF, Markdown, CSV);
- human approval before anything is marked submitted (D23).

