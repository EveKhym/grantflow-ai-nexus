# PROJECT PROGRESS

Branch: `claude/magical-wozniak-79hhdt` (from `main` @ `ffa1677`). **Nothing is merged to `main`.** Production and the Lovable app are untouched until the founder approves (checklist A1).

## Status: Phases 0–2 are done and verified. Phase 3 (funding catalog foundation) is in progress.

| Date | Phase | Item | Status / evidence |
|---|---|---|---|
| 2026-12-07 | Audit | Full code, schema, RLS, storage, edge-function and integration review. Six docs written. | ✅ |
| 2026-12-07 | Docs | `CLAUDE.md`, `PROJECT_REQUIREMENTS.md` (persistent requirements, decisions D1–D13) | ✅ |
| 2026-12-07 | 0 | Security hotfix migration `20261207120000_phase0_security_hardening.sql` covering S1, S4, S5, S6 and S7 (billing ledger, pending subscriptions after email confirmation) plus cron secret (D4) | ✅ `npm run test:db` passes. The same test fails without the fix. |
| 2026-12-07 | 0 | Edge functions: `_shared/auth.ts` (user, tenant role, paid access, cron/platform-admin). S2 fix in grant-match and proposal-generate. S3 fix in the 4 workers. Hardened GHL webhook. | ✅ Deno type-check plus 6 tests |
| 2026-12-07 | 1 | CI (`.github/workflows/ci.yml`: web, database, functions), lint 0 errors, `any` removed, react-router 7 / zod 4, code splitting (largest chunk 233 kB), vitest tests | ✅ CI green on `af60af5` |
| 2026-12-07 | 2 | Rebrand to SYNARA AI — Synara Funding OS, powered by SynthBridge (`src/lib/brand.ts`, `_shared/brand.ts`). Unverified testimonials and "2,000+" removed (D5). Env-configured checkout URLs and support email. | ✅ Playwright smoke check of landing and legal pages |
| 2026-12-07 | Spec | Expansion spec [X1] recorded in `PROJECT_REQUIREMENTS.md §8`. Plan re-phased (Phases 3–11). | ✅ |
| 2026-12-07 | Env | Cloud dev environment `grantflow-ai-nexus` (personal): official free US-gov APIs reachable for live adapter tests (D13). Live check: Grants.gov search2 200, Federal Register 200, Census geocoder 200, Simpler.Grants.gov 401 (needs key), SBIR API 403 (refuses automated access). | ✅ |
| 2026-12-07 | 3 | Funding catalog foundation | 🔄 in progress |

## Known limitations / follow-ups
- When RLS silently updates 0 rows (e.g. for viewers), the UI should say "no permission" instead of showing success. This is tracked for Phase 5 UI work.
- Dev-only `npm audit` findings remain (esbuild via vite 5, vitest). Production dependencies are clean.
- `bun.lockb` can't be regenerated here because Lovable's private mirror returns 403. Lovable regenerates it on sync.
- Migrations reach production only after the merge (A1). Lovable applies them; confirm in the Lovable dashboard.

## Next up
1. Phase 3: catalog schema, deterministic statuses, ingestion RPC, SQL tests.
2. Phase 4: Grants.gov and Federal Register adapters into the catalog, a state portal, curated official-page sources, `discovery-run` and `link-check` workers, admin coverage dashboard.
3. Phase 5: Discover search (ZIP/city/county/state/industry) and complete detail pages.

## Open blockers (all in `FOUNDER_ACTION_CHECKLIST.md`)
| Blocker | Needed for | Item |
|---|---|---|
| Merge approval | Anything reaching production | A1 |
| Billing provider decision | Phase 9 | A2 |
| SAM.gov API key | Procurement and SAM registration lookups | B3 |
| Simpler.Grants.gov API key | Richer federal data | B7 |
| Web-search API decision | Web-search leads (§8.5) | D |
| Verified email domain + Resend | Alerts | B1 |
