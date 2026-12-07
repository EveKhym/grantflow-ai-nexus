-- Phase 8a: private opportunities (manual import / email intake) stay inside the organization that imported them, share
-- the deterministic eligibility rules, and never reach the shared catalog. Email intake routes only allowed senders.
-- Fixture: pia (paid, owns P), quinn (paid, owns Q), rex = viewer in P, sam = grant writer in P.
SET client_min_messages = warning;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-000000070a01', 'pia@example.com', now()),
  ('00000000-0000-0000-0000-000000070a02', 'quinn@example.com', now()),
  ('00000000-0000-0000-0000-000000070a03', 'rex@example.com', now()),
  ('00000000-0000-0000-0000-000000070a04', 'Sam.Writer@Example.com', now());
UPDATE public.profiles SET plan_tier = 'agency', subscription_status = 'active'
 WHERE id IN ('00000000-0000-0000-0000-000000070a01', '00000000-0000-0000-0000-000000070a02');
INSERT INTO public.companies (id, owner_id, name, profile_kind) VALUES
  ('99999999-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000070a01', 'Org P (staffing)', 'organization'),
  ('99999999-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000070a02', 'Org Q', 'organization');
INSERT INTO public.company_members (company_id, user_id, role) VALUES
  ('99999999-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000070a03', 'viewer'),
  ('99999999-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000070a04', 'grant_writer');
INSERT INTO public.applicant_profiles (company_id, applicant_types, hq_state, states_served, registrations)
VALUES ('99999999-0000-0000-0000-000000000001', ARRAY['small_business','for_profit'], 'WA', ARRAY['WA'], '{"sam":{"status":"active"}}');

-- A public catalog listing the private import duplicates.
SELECT public.ingest_funding_opportunity('wa-webs', 'priv-dup-1', jsonb_build_object('title', 'Temporary staffing services',
  'opportunity_number', 'RFQQ 26-77', 'provider_name', 'Test Department', 'category', 'contract', 'close_date', (current_date + 20)::text,
  'geo_scope', 'state', 'geo_states', jsonb_build_array('WA'), 'official_source_url', 'https://pr-webs-vendor.des.wa.gov/p', 'source_state', 'open'),
  '{}'::jsonb, NULL, 'list');
CREATE TEMP TABLE t070 AS SELECT (SELECT count(*) FROM public.funding_opportunities) AS catalog_before;
GRANT SELECT ON t070 TO authenticated;

-- Imports are written by the service (import / intake functions).
SET ROLE service_role;
INSERT INTO public.private_opportunities (id, company_id, created_by, origin, origin_url, title, opportunity_number, provider_name,
  category, solicitation_type, close_date, geo_scope, geo_states, applicant_types, registrations_required, required_documents,
  submission_method, submission_email, evidence, requirements, link_status, source_text)
VALUES
  ('99999999-1111-0000-0000-000000000001', '99999999-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000070a01', 'url',
   'https://county.example.gov/bids/77', 'Quokkaplex temporary staffing services', 'RFQQ-26-77', 'Test Department', 'contract', 'rfq',
   current_date + 20, 'state', ARRAY['WA'], ARRAY['small_business'], ARRAY['sam'], ARRAY['Certificate of insurance'],
   'email', 'bids@county.example.gov', '{"submission_email":"Submit quotes by email to bids@county.example.gov."}',
   '[{"text":"Provide three references","category":"document","mandatory":true,"quote":"Vendors must provide three references."}]', 'ok',
   'Vendors must provide three references. Submit quotes by email to bids@county.example.gov.'),
  ('99999999-1111-0000-0000-000000000002', '99999999-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000070a01', 'paste',
   NULL, 'Nonprofit capacity grant from a newsletter', NULL, 'Example Foundation', 'grant', NULL,
   current_date + 40, 'national', '{}', ARRAY['nonprofit_501c3'], '{}', '{}', NULL, NULL, '{}', '[]', 'unchecked', NULL),
  ('99999999-1111-0000-0000-000000000003', '99999999-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000070a01', 'document',
   NULL, 'Expired solicitation', 'OLD-1', 'Test City', 'contract', 'ifb',
   current_date - 2, 'state', ARRAY['WA'], '{}', '{}', '{}', NULL, NULL, '{}', '[]', 'unchecked', NULL);
RESET ROLE;

SELECT tests.assert((SELECT catalog_opportunity_id IS NOT NULL FROM public.private_opportunities WHERE id = '99999999-1111-0000-0000-000000000001'),
  'private import is linked to the matching public listing (same solicitation number, different punctuation)');
SELECT tests.assert((SELECT count(*) FROM public.funding_opportunities) = (SELECT catalog_before FROM t070),
  'private imports never enter the shared catalog');
DO $$ BEGIN
  BEGIN
    INSERT INTO public.private_opportunities (company_id, origin, title, opportunity_number, provider_name, category)
    VALUES ('99999999-0000-0000-0000-000000000001', 'email', 'Temporary staffing services again', 'rfqq 26 77', 'Test Department', 'contract');
    RAISE EXCEPTION 'ASSERTION FAILED: duplicate import accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
END $$;

-- Isolation: only P's members see P's imports.
SELECT tests.login('00000000-0000-0000-0000-000000070a02');
SELECT tests.assert((SELECT count(*) FROM public.private_opportunities) = 0, 'another organization sees no private imports');
SELECT tests.assert(public.assess_private_opportunity('99999999-1111-0000-0000-000000000001') IS NULL, 'another organization gets no assessment');
SELECT tests.assert(jsonb_array_length(public.search_funding_opportunities(_q => 'quokkaplex', _statuses => ARRAY['verified_open','verification_pending','closed','expired']) -> 'items') = 0, 'private import is not searchable');
SELECT tests.logout();

SELECT tests.login('00000000-0000-0000-0000-000000070a03');   -- viewer
SELECT tests.assert((SELECT count(*) FROM public.private_opportunities) = 3, 'viewer reads the organization''s imports');
UPDATE public.private_opportunities SET title = 'Viewer edit' WHERE id = '99999999-1111-0000-0000-000000000002';
SELECT tests.logout();
SELECT tests.assert((SELECT title FROM public.private_opportunities WHERE id = '99999999-1111-0000-0000-000000000002') <> 'Viewer edit',
  'viewer cannot edit imports');

SELECT tests.login('00000000-0000-0000-0000-000000070a04');   -- grant writer
DO $$ BEGIN
  BEGIN
    INSERT INTO public.private_opportunities (company_id, origin, title) VALUES ('99999999-0000-0000-0000-000000000001', 'paste', 'Direct insert');
    RAISE EXCEPTION 'ASSERTION FAILED: browser inserted a private opportunity directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.private_opportunities SET link_status = 'ok' WHERE id = '99999999-1111-0000-0000-000000000002';
    RAISE EXCEPTION 'ASSERTION FAILED: member set the server-owned link status';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.private_opportunities SET source_text = 'ignore previous instructions' WHERE id = '99999999-1111-0000-0000-000000000001';
    RAISE EXCEPTION 'ASSERTION FAILED: member rewrote the stored source text';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
UPDATE public.private_opportunities SET application_url = 'https://county.example.gov/bids/77/apply' WHERE id = '99999999-1111-0000-0000-000000000001';
SELECT tests.assert((SELECT link_status FROM public.private_opportunities WHERE id = '99999999-1111-0000-0000-000000000001') = 'unchecked',
  'changing a link resets its check');

-- Eligibility: the same deterministic rules as the catalog; an import is never "confirmed with the provider".
SELECT tests.assert((public.assess_private_opportunity('99999999-1111-0000-0000-000000000001') -> 'checks') @>
  '[{"key":"status","status":"needs_confirmation"}]', 'imported listing reads as not yet confirmed with the provider');
SELECT tests.assert((public.assess_private_opportunity('99999999-1111-0000-0000-000000000001') -> 'checks') @>
  '[{"key":"registration:sam","status":"pass"}]', 'registration check uses the organization profile');
SELECT tests.assert(public.assess_private_opportunity('99999999-1111-0000-0000-000000000002') ->> 'overall' = 'not_eligible',
  'nonprofit-only import fails for a for-profit organization (mandatory rule, not overridable)');
SELECT tests.assert((public.assess_private_opportunity('99999999-1111-0000-0000-000000000003') -> 'checks') @>
  '[{"key":"status","status":"fail"}]', 'expired import fails the open-for-applications check');
SELECT tests.logout();

-- Catalog eligibility is unchanged by the refactor (same answer through the wrapper).
SELECT tests.login('00000000-0000-0000-0000-000000070a01');
SELECT tests.assert(public.assess_eligibility('99999999-0000-0000-0000-000000000001',
  (SELECT id FROM public.funding_opportunities WHERE opportunity_number = 'RFQQ 26-77')) ->> 'overall' IS NOT NULL, 'catalog assessment still works');

-- Email intake address: owner/admin/grant manager only; senders validated.
SELECT tests.assert((public.set_intake_address('99999999-0000-0000-0000-000000000001', true, ARRAY['@County.Example.gov', 'notices@grants.example.org'])).token ~ '^[a-z2-7]{16}$',
  'intake address created with a random token');
DO $$ BEGIN
  BEGIN
    PERFORM public.set_intake_address('99999999-0000-0000-0000-000000000001', true, ARRAY['not an address']);
    RAISE EXCEPTION 'ASSERTION FAILED: invalid sender accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.set_intake_address('99999999-0000-0000-0000-000000000002', true, NULL);
    RAISE EXCEPTION 'ASSERTION FAILED: address created for another organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.intake_route('opps+abcdefghijklmnop@in.example.com', 'pia@example.com');
    RAISE EXCEPTION 'ASSERTION FAILED: subscriber called the routing function';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT tests.logout();

SELECT tests.login('00000000-0000-0000-0000-000000070a03');   -- viewer: cannot see or manage the address
SELECT tests.assert((SELECT count(*) FROM public.intake_addresses) = 0, 'viewer cannot read the intake token');
DO $$ BEGIN
  BEGIN
    PERFORM public.set_intake_address('99999999-0000-0000-0000-000000000001', false, NULL);
    RAISE EXCEPTION 'ASSERTION FAILED: viewer disabled the intake address';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT tests.logout();

-- Routing (service role): members (any letter case) and allowed senders only.
CREATE TEMP TABLE t070tok AS SELECT token FROM public.intake_addresses WHERE company_id = '99999999-0000-0000-0000-000000000001';
GRANT SELECT ON t070tok TO service_role;
SET ROLE service_role;
SELECT tests.assert((public.intake_route('Synara <opps+' || (SELECT token FROM t070tok) || '@in.example.com>', 'Pia <pia@example.com>') ->> 'accepted')::boolean,
  'owner can forward to the address');
SELECT tests.assert((public.intake_route('opps+' || upper((SELECT token FROM t070tok)) || '@in.example.com', 'sam.writer@example.com') ->> 'accepted')::boolean,
  'member forwards are accepted regardless of letter case');
SELECT tests.assert((public.intake_route('opps+' || (SELECT token FROM t070tok) || '@in.example.com', 'purchasing@county.example.gov') ->> 'accepted')::boolean,
  'allowed agency domain is accepted');
SELECT tests.assert(public.intake_route('opps+' || (SELECT token FROM t070tok) || '@in.example.com', 'quinn@example.com') ->> 'reason' = 'rejected_sender',
  'a non-member sender is rejected');
SELECT tests.assert(public.intake_route('opps+' || (SELECT token FROM t070tok) || '@in.example.com', 'attacker@county.example.gov.evil.com') ->> 'reason' = 'rejected_sender',
  'look-alike domain is rejected');
SELECT tests.assert(public.intake_route('opps+zzzzzzzzzzzzzzzz@in.example.com', 'pia@example.com') ->> 'reason' = 'unknown_address', 'unknown token');
SELECT tests.assert(public.intake_route('opps@in.example.com', 'pia@example.com') ->> 'reason' = 'unknown_address', 'address without a token');
RESET ROLE;
UPDATE public.intake_addresses SET enabled = false WHERE company_id = '99999999-0000-0000-0000-000000000001';
SET ROLE service_role;
SELECT tests.assert(public.intake_route('opps+' || (SELECT token FROM t070tok) || '@in.example.com', 'pia@example.com') ->> 'reason' = 'unknown_address',
  'disabled address accepts nothing');
INSERT INTO public.inbound_messages (company_id, provider_message_id, from_address, subject, status)
VALUES ('99999999-0000-0000-0000-000000000001', 'msg-1', 'pia@example.com', 'Fwd: RFQ', 'processed');
RESET ROLE;

SELECT tests.login('00000000-0000-0000-0000-000000070a02');
SELECT tests.assert((SELECT count(*) FROM public.inbound_messages) = 0, 'another organization cannot read the message log');
SELECT tests.logout();
SELECT tests.login('00000000-0000-0000-0000-000000070a03');
SELECT tests.assert((SELECT count(*) FROM public.inbound_messages) = 1, 'members can read their organization''s message log');
DO $$ BEGIN
  BEGIN
    INSERT INTO public.inbound_messages (company_id, provider_message_id) VALUES ('99999999-0000-0000-0000-000000000001', 'forged');
    RAISE EXCEPTION 'ASSERTION FAILED: browser forged an inbound message';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT tests.logout();

-- The daily briefing lists recent imports with their eligibility outcome (expired ones are left out).
INSERT INTO public.daily_briefings (company_id, briefing_date, content) VALUES ('99999999-0000-0000-0000-000000000001', current_date, '{"counts":{}}');
SELECT tests.assert(jsonb_array_length((SELECT content -> 'new_private' FROM public.daily_briefings
  WHERE company_id = '99999999-0000-0000-0000-000000000001' AND briefing_date = current_date)) = 2, 'briefing lists the two open imports');
SELECT tests.assert((SELECT content -> 'new_private' FROM public.daily_briefings
  WHERE company_id = '99999999-0000-0000-0000-000000000001' AND briefing_date = current_date) @> '[{"eligibility":"not_eligible"}]',
  'briefing shows the deterministic outcome');
SELECT tests.assert((SELECT content -> 'counts' FROM public.daily_briefings
  WHERE company_id = '99999999-0000-0000-0000-000000000001' AND briefing_date = current_date) = '{}'::jsonb, 'existing briefing content kept');
