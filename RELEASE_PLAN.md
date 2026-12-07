# RELEASE PLAN: security hotfix first, then the full branch

Nothing here has been released. Each step waits for the founder's written approval ("approve hotfix release", then later "approve full release").

## 1. What is wrong in production today

These findings come from `PROJECT_AUDIT.md §11`. All of them were confirmed in the code on `main` as of 7 Dec 2026, including Lovable's latest commits.

| # | Problem | Severity | What someone could do |
|---|---|---|---|
| S1 | Billing fields on a user's own profile row can be edited by that user | **Critical** | Any signed-in user can give themselves a paid plan with one browser-console call. This means lost revenue and makes the paywall meaningless. |
| S2 | The AI functions `grant-match` and `proposal-generate` load data with the service key without checking membership | **High** | A signed-in user who knows another customer's grant ID can make the AI read that customer's organization profile and overwrite its fit score. This is a cross-customer data leak. |
| S3 | The scheduled workers (`grants-gov-sync`, `grants-extract`, `grants-automatch`, `deadline-alerts`) accept calls from anyone | **High** | Anyone on the internet can trigger them repeatedly and use up AI credits. `grants-automatch` accepts any company ID. |
| S4 | The storage policy on the document vault ignores each document's access level | **High** | A Viewer can download "owner only" or "admin only" files such as EIN letters, financials and 501(c)(3) letters. |
| S5 | The subscription is checked only in the browser | **High** | A cancelled or never-paid account can keep using the full API, AI included. |
| S6 | Role checks are weak | Medium | Viewers can edit grants and tasks. Admins can add members as "owner". |
| S7 | The billing webhook compares a static secret with no replay protection, and its email matching is unsafe (`_` and `%` act as wildcards) | Medium | A forged or replayed billing event could attach a plan to the wrong account. |
| Bug | The Submitted step fails for everyone ("function company_role does not exist") | Functional | No grant can be marked Submitted. |

## 2. Can the security fixes ship on their own? Yes

The isolated hotfix is in `release/security-hotfix/`. It was built and tested on top of current `main` (344f035, which includes Lovable's founder-profile commits):

| Patch | Contents |
|---|---|
| `0001-Phase-0-…patch` | Migration `20261207120000_phase0_security_hardening.sql`, plus the edge-function changes that close S1–S7: shared auth, a membership check in the AI functions, a cron secret on the workers, and the hardened billing webhook. It also includes the subscription-gate and team-screen changes in the app, and the security test suite. |
| `0002-Fix-the-Submitted-step…patch` | Migration `20261207251000_fix_submission_gate.sql` and the test `015_submission_gate.test.sql`. |
| `hotfix.sql` | Both migrations in one file. This is the fallback if Lovable doesn't apply migrations from GitHub (see §5). |

The hotfix contains no other features: no catalog, no new sources, no billing provider change and no rebrand.

**Tested on top of `main`:**
- Security RLS tests pass (`010_security`), and so does `015_submission_gate`.
- `015` fails on `main` without the fix, which shows the test catches the bug.
- Deno type-check of every function passes, and the auth unit tests pass (6).
- The app type-checks and builds, and its 11 unit tests pass.
- `main` already has 63 lint errors; the hotfix adds none.

**How to release it.** Once you say "approve hotfix release", engineering pushes the branch `claude/security-hotfix`, which is `main` plus these two commits. You then merge it into `main` in GitHub (or tell engineering to open the PR for you to merge). Lovable deploys from `main`.

## 3. What to do before release

1. **Make sure you keep access.** After the hotfix, creating and editing data requires an active subscription or platform-admin status, enforced by the database.
   - Make sure your own account is in `platform_admins`. Lovable → Cloud → Database → Tables → `platform_admins`: one row with your user ID, which you can see in `profiles`.
   - If the row isn't there, ask engineering for the one-line SQL. Don't paste anything secret anywhere.
   - Accounts without a paid plan keep **read** access to their own data, so nothing is lost or hidden.
2. **Check for real paying customers.** In Lovable → Cloud → Database → `profiles`, filter `subscription_status = active`.
   - Existing active subscribers keep access.
   - Anyone who gave themselves a plan through S1 also shows as active. Review that list.
   - For the later full release: active accounts whose `plan_tier` isn't individual, team or agency (for example `none` or an older name) keep access as Individual until Stripe or an admin grant sets their plan. This is migration `20261207255000`, tested by `140_legacy_tier_access`.
3. **Take a backup.** See §6.

## 4. What happens to dependent changes

- **Hotfix:** its two migrations depend only on what is already in production.
- **Full branch:** 23 migrations after the hotfix (for the catalog, profiles, matching, briefings, imports, the application workspace, sources and billing). They depend on the hotfix migration, so it must go first. They are timestamped, so a merge of the full branch applies them in the right order even if the hotfix was never merged separately.
- Every migration is additive. None deletes or rewrites customer rows. Each file starts with a ROLLBACK note.
- The full branch already contains all of `main`, so merging it later causes no conflicts.

## 5. Deployment implications

- **Lovable deploys from `main`.** It redeploys the edge functions automatically.
  - Database migrations in `supabase/migrations/` have historically been applied by Lovable on merge.
  - Lovable's latest change on `main` used a different path (`drizzle/migrations/…`) to add one column. Because of that, **confirm after the merge** that the migration ran: Lovable → Cloud → Database → Tables shows the new table **`billing_events`**.
  - If it doesn't, paste `release/security-hotfix/hotfix.sql` into Lovable → Cloud → Database → SQL editor and run it, or ask Lovable's chat to "apply the pending Supabase migrations". It is safe to run once. It is **not** safe to edit.
- **Order doesn't matter much.**
  - If the functions update before the migration, the four scheduled workers refuse cron calls for those few minutes (401) and catch up on their next run.
  - If the migration runs first, cron sends a header the old functions ignore.
- **Backend address.** Lovable's last commit changed `.env` to `https://c--…-prod.lovable.cloud` with a new publishable key, but the project ID is still `cespjhumhcutpqhnkbmk`. The hotfix doesn't touch `.env`. The cron jobs keep calling the project's `supabase.co` function address, as the existing jobs already do.

## 6. Backup requirements

- **Before the release:** in Lovable → Cloud → Database, export these tables to CSV: `profiles`, `companies`, `company_members`, `grants`, `documents`, `tasks` and `platform_admins`. If the UI doesn't offer an export, ask Lovable's chat for a database backup.
  - The vault files in Storage aren't changed by the hotfix; only access rules are.
- **Ongoing:** consider the Lovable plan with point-in-time recovery (checklist D). Also consider a free staging project for rehearsals (checklist A5).

## 7. Rollback procedure

- **App and functions:** revert the merge commit on `main` in GitHub (Revert button on the merged PR). Lovable redeploys the previous functions.
- **Database:** **don't** roll back the hotfix migration; that would reopen S1–S5. It changes no customer data, and the old app works against it. The one visible difference is that writes are refused for accounts without a plan.
- If that blocks a legitimate customer, the quick fix is to add them to `platform_admins` or set their plan through the billing webhook. Don't revert.
- **If a migration fails half-way:** Postgres runs each migration in one transaction, so a failed migration leaves no partial changes. Report the error text to engineering.

## 8. Expected downtime

**None.**
- The migrations only replace policies, functions and triggers, and add three small tables. Each takes well under a second of locking.
- Signed-in users stay signed in.
- The scheduled jobs pick up the secret on their next run.

## 9. Latest CI results

| Commit | Lint, types, unit tests, build | Database (migrations and RLS tests) | Edge functions | Vercel preview |
|---|---|---|---|---|
| 7ba6bef | ✅ | ✅ | ✅ | ✅ |
| 74fd4ad | ✅ | ✅ | ✅ | ✅ |
| e54176f | ✅ | ✅ | ✅ | ✅ |
| 1e82f52, 66f34be, f872218, 59a06a7 | ✅ | ✅ | ✅ | ✅ (Vercel deployment completed) |
| Hotfix (local, on top of `main`) | ✅ (types, unit tests, build) | ✅ (010, 015) | ✅ | — |

The commits pushed in this block are listed in `PROJECT_PROGRESS.md` with their CI results.

## 10. After the hotfix: the full release

This needs separate approval ("approve full release"). It brings in:
- the catalog and discovery jobs;
- contracts, profiles, matching and briefings;
- imports and email intake;
- the application workspace and packages;
- the source registry;
- Stripe billing in test mode.

New production behaviour once merged:
- Discovery jobs start calling the official APIs (Grants.gov and others; SAM.gov only once its key is set).
- AI features run within the per-organization caps.
- Emails send only once Resend is configured.
- Checkout stays in Stripe **test** mode until you approve live keys.

Engineering will give you a 5-minute verification list at that time (`docs/POST_RELEASE_CHECKS.md`).
