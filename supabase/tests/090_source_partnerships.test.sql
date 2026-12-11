-- Source partnership registry: an authorization basis beyond robots.txt for every enabled source (D20; the migration comment calls it D17), outreach drafts
-- that are never sent by the system, admin-only access.
SET client_min_messages = warning;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-000000090a01', 'admin90@example.com', now()),
  ('00000000-0000-0000-0000-000000090a02', 'user90@example.com', now());
INSERT INTO public.platform_admins (user_id) VALUES ('00000000-0000-0000-0000-000000090a01');

SELECT tests.assert(NOT EXISTS (SELECT 1 FROM public.funding_sources WHERE ingestion_enabled AND authorization_basis = 'none'),
  'every enabled source records its authorization basis');
SELECT tests.assert((SELECT authorization_basis FROM public.funding_sources WHERE slug = 'city-of-tacoma-purchasing') = 'government_public_notice',
  'agency notice pages are read as public notices with links back');
SELECT tests.assert((SELECT redistribution FROM public.funding_sources WHERE slug = 'pierce-county-opengov') = 'needs_permission',
  'third-party portals need permission');
SELECT tests.assert((SELECT integration_status FROM public.funding_sources WHERE slug = 'sam-gov-opportunities') = 'ready_needs_key',
  'SAM.gov is ready and waiting for its key');

-- robots.txt alone is not enough: a source with permissive licensing but no basis cannot be enabled.
INSERT INTO public.funding_sources (slug, name, category, access_method, trust_level, licensing_status, technical_status)
VALUES ('fixture-robots-only', 'Fixture: robots allows, nothing else', 'local', 'official_page', 'lead', 'permitted_by_terms', 'ok');
DO $$ BEGIN
  BEGIN
    UPDATE public.funding_sources SET ingestion_enabled = true WHERE slug = 'fixture-robots-only';
    RAISE EXCEPTION 'ASSERTION FAILED: source enabled without an authorization basis';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE public.funding_sources SET ingestion_enabled = true, authorization_basis = 'written_permission', redistribution = 'needs_permission'
     WHERE slug = 'fixture-robots-only';
    RAISE EXCEPTION 'ASSERTION FAILED: source enabled while redistribution still needs permission';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
UPDATE public.funding_sources SET ingestion_enabled = true, authorization_basis = 'written_permission', redistribution = 'permitted'
 WHERE slug = 'fixture-robots-only';

-- Subscribers can't see the registry or drafts, and can't draft.
SELECT tests.login('00000000-0000-0000-0000-000000090a02');
DO $$ BEGIN
  BEGIN PERFORM public.source_registry(); RAISE EXCEPTION 'ASSERTION FAILED: subscriber read the registry';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.draft_source_outreach('pierce-county-opengov', 'written_permission'); RAISE EXCEPTION 'ASSERTION FAILED: subscriber drafted outreach';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM partnership_contact FROM public.funding_sources LIMIT 1; RAISE EXCEPTION 'ASSERTION FAILED: subscriber read partnership columns';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT tests.logout();

-- Admin drafts a permission request; it moves forward only (draft → approved → sent manually → answered).
SELECT tests.login('00000000-0000-0000-0000-000000090a01');
CREATE TEMP TABLE t090 AS SELECT * FROM public.draft_source_outreach('pierce-county-opengov', 'written_permission');
SELECT tests.assert((SELECT status FROM t090) = 'draft', 'request drafted, not sent');
SELECT tests.assert((SELECT body FROM t090) LIKE '%declines automated requests%' AND (SELECT body FROM t090) NOT LIKE '%guarantee%',
  'draft states the blocked status honestly');
SELECT tests.assert((SELECT x ->> 'integration_status' FROM jsonb_array_elements(public.source_registry()) x WHERE x ->> 'slug' = 'pierce-county-opengov') = 'permission_drafted', 'registry updated');
DO $$ BEGIN
  BEGIN PERFORM public.set_source_outreach_status((SELECT id FROM t090), 'sent_manually', NULL);
    RAISE EXCEPTION 'ASSERTION FAILED: marked sent without approval';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
UPDATE public.source_outreach SET body = body || E'\n\nP.S. edited by the admin.' WHERE id = (SELECT id FROM t090);
SELECT public.set_source_outreach_status((SELECT id FROM t090), 'approved', NULL);
UPDATE public.source_outreach SET body = 'Changed after approval, which must not stick.' WHERE id = (SELECT id FROM t090);
SELECT tests.assert((SELECT body FROM public.source_outreach WHERE id = (SELECT id FROM t090)) LIKE '%edited by the admin.',
  'approved text is frozen');
SELECT public.set_source_outreach_status((SELECT id FROM t090), 'sent_manually', 'Sent from the founder mailbox');
SELECT tests.assert((SELECT x ->> 'integration_status' FROM jsonb_array_elements(public.source_registry()) x WHERE x ->> 'slug' = 'pierce-county-opengov') = 'permission_requested',
  'registry shows the request is out');
SELECT tests.assert(jsonb_array_length((SELECT x -> 'outreach' FROM jsonb_array_elements(public.source_registry()) x
  WHERE x ->> 'slug' = 'pierce-county-opengov')) = 1, 'registry lists the request');
SELECT tests.logout();
