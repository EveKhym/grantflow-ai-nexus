# Post-release checks

Run these right after a merge into `main`, once Lovable has finished deploying. This usually takes a few minutes; the Lovable project page shows the deploy. Each check takes under a minute.

Report anything unexpected to engineering with a screenshot. **Don't** roll back the database; see `RELEASE_PLAN.md §7`.

## Part 1: after the security hotfix

1. **Migration ran.**
   - Open Lovable → Cloud → Database → Tables. The table **`billing_events`** exists.
   - If not, follow `RELEASE_PLAN.md §5`: run `release/security-hotfix/hotfix.sql` once in the SQL editor.
2. **You still have full access.**
   - Sign in, open a grant and edit its notes. Saving works.
   - If it says "An active subscription is required", your account isn't in `platform_admins` (`RELEASE_PLAN.md §3`).
3. **Paying customers still have access.**
   - In `profiles`, pick one row with `subscription_status = active`.
   - If you can, ask that customer (or use a test account set up the same way) to confirm the dashboard loads and saves work.
4. **Billing fields are protected.**
   - In the browser console, while signed in as a test user, run `supabase.from('profiles').update({ plan_tier: 'agency' })`. It must leave the plan unchanged.
   - Engineering can do this for you. This check is optional; the database tests already prove it.
5. **Submitted works.** On a test grant, move the stage Ready for Review → Submitted as the owner. It succeeds. Before the fix it failed with "function company_role does not exist".
6. **Scheduled jobs are healthy.**
   - After the next full hour, Lovable → Cloud → Edge functions → `grants-gov-sync` (and the other workers) → Logs show the scheduled call answered 200.
   - A `401` from a worker in the first few minutes is expected and resolves on the next run.
7. **Vault access levels.** As a Viewer test member, an "Owner only" document doesn't open.

## Part 2: after the full release

1. **Migrations ran.**
   - The tables `funding_opportunities`, `private_opportunities`, `plan_limits`, `billing_subscriptions` and `billing_audit_log` exist.
   - The `grants` table has a `questions` column.
2. **Discover** shows open listings with official links. **sidebar → Internal → Coverage** shows per-state coverage and the latest run of each job.
   - It must not show "nationwide" unless every state is covered.
3. **Plans and billing (test mode).** Follow `FOUNDER_ACTION_CHECKLIST.md` B6 step 7 with test cards only. **sidebar → Internal → Billing admin → Audit log** shows each event once.
4. **Existing subscribers keep access.**
   - Accounts that were active before the release still have access.
   - Older plan names count as Individual until Stripe sets their plan (migration `20261207255000`).
5. **Import Opportunity.** Paste a public RFP's text. Title, deadline and requirements appear with the sentences they came from.
6. **Application workspace.** On a test application:
   1. **Prepare application**.
   2. **Find questions in the solicitation**.
   3. Answer one question.
   4. Approve.
   5. On the package page, download **Word (.docx)** and **ZIP package**.
   6. Open the Word file in Word or Google Docs.
7. **AI live test:** `FOUNDER_ACTION_CHECKLIST.md` B4. Until it passes, treat AI drafting as not production-ready.
8. **Emails** (only once B1 is set up): a briefing to your own account shows *Delivered* in Resend.
9. **Forwarding** (only once B2 is set up): the safe test in B2.

## If something fails

- **App or functions misbehave:** revert the merge commit in GitHub. Lovable redeploys the previous version.
- **Database:** leave it. Every migration is additive. The previous app works against the new schema.
- Send engineering the error text. Never send keys or passwords.
