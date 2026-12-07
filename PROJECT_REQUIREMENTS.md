# PROJECT REQUIREMENTS — SYNARA AI · Synara Funding OS · powered by SynthBridge

This is the single source of truth for **approved requirements**. Anything recorded here as approved stays approved unless the founder changes it. Add new requirements as they arrive. Never delete one silently: mark it *superseded* and give the date.

Sources: **[F1]** founder brief (2026-12-07, session 1) · **[F2]** founder instruction (2026-12-07, session 1, persistence and phase execution) · **[R]** original Lovable build spec in `README.md` (still binding unless superseded) · **[SPEC]** the founder's comprehensive production specification, *not yet received*.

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

## 7. Pending founder decisions
These are tracked in `FOUNDER_ACTION_CHECKLIST.md`: billing provider (Stripe or GoHighLevel), pricing confirmation, testimonials, staging project, credentials, domain, and the production specification.
