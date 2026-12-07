-- Stripe billing: server-owned entitlement, idempotent and ordered webhook processing, failed payments, cancellation,
-- upgrades, configurable limits (organizations, members, storage, AI), founder and complimentary access, audit log.
SET client_min_messages = warning;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-000000110a01', 'founder110@example.com', now()),
  ('00000000-0000-0000-0000-000000110a02', 'buyer110@example.com', now()),
  ('00000000-0000-0000-0000-000000110a03', 'other110@example.com', now()),
  ('00000000-0000-0000-0000-000000110a04', 'mate110@example.com', now());
INSERT INTO public.profiles (id, email) VALUES
  ('00000000-0000-0000-0000-000000110a01', 'founder110@example.com'), ('00000000-0000-0000-0000-000000110a02', 'buyer110@example.com'),
  ('00000000-0000-0000-0000-000000110a03', 'other110@example.com'), ('00000000-0000-0000-0000-000000110a04', 'mate110@example.com')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.platform_admins (user_id) VALUES ('00000000-0000-0000-0000-000000110a01');

CREATE FUNCTION pg_temp.as_service() RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false); SET ROLE service_role; END $$;

-- 1. A subscriber cannot write any billing table or call the service functions.
SELECT tests.login('00000000-0000-0000-0000-000000110a02');
DO $$ BEGIN
  BEGIN INSERT INTO public.billing_subscriptions (stripe_subscription_id, user_id, stripe_customer_id, plan_tier, stripe_status, last_event_at)
    VALUES ('sub_x', '00000000-0000-0000-0000-000000110a02', 'cus_x', 'agency', 'active', now());
    RAISE EXCEPTION 'ASSERTION FAILED: user wrote a subscription'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.stripe_apply_subscription('evt_1', 'x', now(), 'cus_x', 'sub_x', 'active', 'agency', 'month', NULL, NULL, false, false,
      '00000000-0000-0000-0000-000000110a02');
    RAISE EXCEPTION 'ASSERTION FAILED: user called stripe_apply_subscription'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE public.plan_limits SET max_organizations = 99 WHERE plan_tier = 'individual';
    IF FOUND THEN RAISE EXCEPTION 'ASSERTION FAILED: user edited plan limits'; END IF; END;
  BEGIN PERFORM public.grant_entitlement('buyer110@example.com', 'agency', 'self grant');
    RAISE EXCEPTION 'ASSERTION FAILED: user granted themselves access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.companies (owner_id, name) VALUES ('00000000-0000-0000-0000-000000110a02', 'No plan yet');
    RAISE EXCEPTION 'ASSERTION FAILED: org created without a plan'; EXCEPTION WHEN insufficient_privilege OR raise_exception THEN NULL; END;
END $$;
SELECT tests.assert((SELECT plan_tier FROM public.my_access()) = 'none' AND NOT (SELECT active FROM public.my_access()), 'no plan, no access');
SELECT tests.logout();

-- 2. Checkout completes: the webhook applies an Individual monthly subscription.
SELECT pg_temp.as_service();
SELECT public.stripe_link_customer('00000000-0000-0000-0000-000000110a02', 'cus_B110', false);
SELECT tests.assert(public.stripe_apply_subscription('evt_a1', 'customer.subscription.created', now() - interval '10 minutes', 'cus_B110', 'sub_B110',
  'active', 'individual', 'month', 'price_ind_m', now() + interval '30 days', false, false, NULL) = 'applied', 'subscription applied');
-- Same event again (Stripe retry): ignored.
SELECT tests.assert(public.stripe_apply_subscription('evt_a1', 'customer.subscription.created', now() - interval '10 minutes', 'cus_B110', 'sub_B110',
  'active', 'individual', 'month', 'price_ind_m', now() + interval '30 days', false, false, NULL) = 'duplicate', 'duplicate event ignored');
SELECT tests.logout();
SELECT tests.assert((SELECT plan_tier || '/' || subscription_status FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000110a02') = 'individual/active',
  'profile shows individual/active');
SELECT tests.assert((SELECT count(*) FROM public.billing_events WHERE provider = 'stripe' AND idempotency_key = 'evt_a1') = 1, 'one ledger row per event');

-- 3. Organization and member limits from plan_limits (individual: 1 org, 2 members incl. owner).
SELECT tests.login('00000000-0000-0000-0000-000000110a02');
INSERT INTO public.companies (id, owner_id, name) VALUES ('11011011-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000110a02', 'Buyer Org');
DO $$ BEGIN
  BEGIN INSERT INTO public.companies (owner_id, name) VALUES ('00000000-0000-0000-0000-000000110a02', 'Second org');
    RAISE EXCEPTION 'ASSERTION FAILED: second org on individual plan'; EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE '%allows 1 organization%' THEN RAISE; END IF; END;
END $$;
SELECT tests.assert(public.add_company_member('11011011-0000-0000-0000-000000000001', 'mate110@example.com', 'grant_writer') = 'added', 'first teammate fits');
DO $$ BEGIN
  BEGIN PERFORM public.add_company_member('11011011-0000-0000-0000-000000000001', 'other110@example.com', 'viewer');
    RAISE EXCEPTION 'ASSERTION FAILED: third member on individual plan'; EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE '%allows 2 team member%' THEN RAISE; END IF; END;
END $$;
-- Storage: 1024 MB on individual.
INSERT INTO public.documents (company_id, uploaded_by, file_name, storage_path, file_size, category)
VALUES ('11011011-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000110a02', 'a.pdf', '11011011-0000-0000-0000-000000000001/a.pdf', 1000 * 1024 * 1024, 'other');
DO $$ BEGIN
  BEGIN INSERT INTO public.documents (company_id, uploaded_by, file_name, storage_path, file_size, category)
    VALUES ('11011011-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000110a02', 'b.pdf', '11011011-0000-0000-0000-000000000001/b.pdf', 50 * 1024 * 1024, 'other');
    RAISE EXCEPTION 'ASSERTION FAILED: storage over the plan'; EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE '%1024 MB%' THEN RAISE; END IF; END;
END $$;
SELECT tests.assert((public.my_billing() -> 'limits' ->> 'organizations')::int = 1, 'my_billing shows the limits');
SELECT tests.assert(public.my_billing() -> 'subscription' ->> 'interval' = 'month', 'my_billing shows the interval');
SELECT tests.logout();

-- 4. AI allowance: plan allows 30 units/org/day across features, even if the per-feature cap is higher.
SELECT pg_temp.as_service();
SELECT tests.assert(public.claim_ai_budget('11011011-0000-0000-0000-000000000001', NULL, 'application_prep', 29, 100, 1000), 'within plan allowance');
SELECT tests.assert(NOT public.claim_ai_budget('11011011-0000-0000-0000-000000000001', NULL, 'extraction', 2, 100, 1000), 'plan allowance stops the 31st unit');

-- 5. Upgrade to Team yearly (later event); an older, delayed event arriving afterwards is ignored.
SELECT tests.assert(public.stripe_apply_subscription('evt_a2', 'customer.subscription.updated', now() - interval '5 minutes', 'cus_B110', 'sub_B110',
  'active', 'team', 'year', 'price_team_y', now() + interval '365 days', false, false, NULL) = 'applied', 'upgrade applied');
SELECT tests.assert(public.stripe_apply_subscription('evt_a0', 'customer.subscription.updated', now() - interval '20 minutes', 'cus_B110', 'sub_B110',
  'canceled', 'individual', 'month', 'price_ind_m', NULL, false, false, NULL) = 'stale', 'out-of-order event ignored');
SELECT tests.logout();
SELECT tests.assert((SELECT plan_tier || '/' || subscription_status FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000110a02') = 'team/active',
  'upgrade reflected, stale event did not downgrade');
SELECT tests.login('00000000-0000-0000-0000-000000110a02');
SELECT tests.assert(public.add_company_member('11011011-0000-0000-0000-000000000001', 'other110@example.com', 'viewer') = 'added', 'team plan allows more members');
SELECT tests.logout();

-- 6. Failed payment: past_due keeps access (grace); unpaid after retries removes write access, data stays readable.
SELECT pg_temp.as_service();
SELECT tests.assert(public.stripe_log_event('evt_f1', 'invoice.payment_failed', 'cus_B110', '{"attempt":1}') = 'logged', 'payment failure logged');
SELECT tests.assert(public.stripe_log_event('evt_f1', 'invoice.payment_failed', 'cus_B110', '{"attempt":1}') = 'duplicate', 'logged once');
SELECT public.stripe_apply_subscription('evt_a3', 'customer.subscription.updated', now() - interval '4 minutes', 'cus_B110', 'sub_B110',
  'past_due', 'team', 'year', 'price_team_y', now() + interval '365 days', false, false, NULL);
SELECT tests.logout();
SELECT tests.login('00000000-0000-0000-0000-000000110a02');
SELECT tests.assert((SELECT active FROM public.my_access()), 'past_due keeps access during retries');
SELECT tests.logout();
SELECT pg_temp.as_service();
SELECT public.stripe_apply_subscription('evt_a4', 'customer.subscription.updated', now() - interval '3 minutes', 'cus_B110', 'sub_B110',
  'unpaid', 'team', 'year', 'price_team_y', now() + interval '365 days', false, false, NULL);
SELECT tests.logout();
SELECT tests.assert((SELECT plan_tier || '/' || subscription_status FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000110a02') = 'none/inactive',
  'unpaid removes the plan');
SELECT tests.login('00000000-0000-0000-0000-000000110a02');
SELECT tests.assert(NOT (SELECT active FROM public.my_access()), 'no access when unpaid');
SELECT tests.assert((SELECT count(*) FROM public.companies WHERE owner_id = '00000000-0000-0000-0000-000000110a02') = 1, 'data still readable');
DO $$ BEGIN
  UPDATE public.companies SET name = 'Renamed' WHERE id = '11011011-0000-0000-0000-000000000001';
  IF FOUND THEN RAISE EXCEPTION 'ASSERTION FAILED: write allowed without a plan'; END IF;
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT tests.logout();

-- 7. Payment fixed, then cancellation at period end (still active), then deleted → canceled.
SELECT pg_temp.as_service();
SELECT public.stripe_apply_subscription('evt_a5', 'customer.subscription.updated', now() - interval '2 minutes', 'cus_B110', 'sub_B110',
  'active', 'team', 'year', 'price_team_y', now() + interval '365 days', true, false, NULL);
SELECT tests.assert((SELECT subscription_status FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000110a02') = 'active', 'active until period end');
SELECT public.stripe_apply_subscription('evt_a6', 'customer.subscription.deleted', now() - interval '1 minute', 'cus_B110', 'sub_B110',
  'canceled', 'team', 'year', 'price_team_y', now(), false, false, NULL);
SELECT tests.logout();
SELECT tests.assert((SELECT plan_tier || '/' || subscription_status FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000110a02') = 'none/canceled',
  'cancellation removes the plan');

-- 8. Unknown customer without a valid hint is not attached to anyone.
SELECT pg_temp.as_service();
SELECT tests.assert(public.stripe_apply_subscription('evt_u1', 'customer.subscription.created', now(), 'cus_Unknown', 'sub_Unknown',
  'active', 'agency', 'month', NULL, NULL, false, false, NULL) = 'unmatched', 'unknown customer unmatched');
-- A hint cannot hijack a user who already has a different customer.
SELECT tests.assert(public.stripe_apply_subscription('evt_u2', 'customer.subscription.created', now(), 'cus_Other', 'sub_Other',
  'active', 'agency', 'month', NULL, NULL, false, false, '00000000-0000-0000-0000-000000110a02') = 'unmatched', 'hint ignored for linked user');
SELECT tests.logout();
SELECT tests.assert((SELECT subscription_status FROM public.profiles WHERE id = '00000000-0000-0000-0000-000000110a02') = 'canceled', 'still canceled');

-- 9. Founder (platform admin): unlimited without paying; can grant and revoke complimentary access and edit limits.
SELECT tests.login('00000000-0000-0000-0000-000000110a01');
INSERT INTO public.companies (owner_id, name) SELECT '00000000-0000-0000-0000-000000110a01', 'Founder org ' || g FROM generate_series(1, 5) g;
SELECT tests.assert(public.my_billing() ->> 'effective_plan' = 'founder', 'founder plan');
SELECT tests.assert(public.grant_entitlement('other110@example.com', 'agency', 'Pilot partner', now() + interval '30 days') = 'granted', 'grant made');
UPDATE public.plan_limits SET max_organizations = 2 WHERE plan_tier = 'individual';
SELECT tests.assert((SELECT max_organizations FROM public.plan_limits WHERE plan_tier = 'individual') = 2, 'founder edits plan limits');
SELECT tests.logout();
SELECT tests.login('00000000-0000-0000-0000-000000110a03');
SELECT tests.assert((SELECT via FROM public.my_access()) = 'grant' AND (SELECT plan_tier FROM public.my_access()) = 'agency', 'complimentary access applies');
SELECT tests.assert((SELECT count(*) FROM public.billing_audit_log WHERE user_id <> '00000000-0000-0000-0000-000000110a03') = 0, 'audit log is private');
SELECT tests.logout();
SELECT tests.login('00000000-0000-0000-0000-000000110a01');
SELECT public.revoke_entitlement('00000000-0000-0000-0000-000000110a03');
SELECT tests.logout();
SELECT tests.login('00000000-0000-0000-0000-000000110a03');
SELECT tests.assert(NOT (SELECT active FROM public.my_access()), 'revoked access ends');
SELECT tests.logout();

-- 10. Audit trail.
SELECT tests.assert((SELECT count(*) FROM public.billing_audit_log WHERE user_id = '00000000-0000-0000-0000-000000110a02'
  AND action = 'subscription.entitlement_changed') >= 4, 'entitlement changes audited');
SELECT tests.assert(EXISTS (SELECT 1 FROM public.billing_audit_log WHERE action = 'invoice.payment_failed'), 'payment failure audited');
SELECT tests.assert(EXISTS (SELECT 1 FROM public.billing_audit_log WHERE action = 'plan_limits.updated'
  AND actor = '00000000-0000-0000-0000-000000110a01'), 'limit change audited with the actor');
SELECT tests.assert(EXISTS (SELECT 1 FROM public.billing_audit_log WHERE action = 'grant.revoked'), 'grant revoke audited');
