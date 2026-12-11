-- Source partnership registry (founder instruction 2026-12-07, "Source partnership management").
-- Every source in funding_sources now records how its data may be obtained and reused, and who to ask:
--   procurement portal, public data / API availability, vendor registration, email notifications, licensing and
--   redistribution, a public partnership contact, integration status and the last verification date.
-- D17: robots.txt permission alone is NOT authorization. Automated ingestion now also needs a recorded authorization
-- basis (government public notice with link-back, an open-data licence, API terms, written permission or a commercial
-- licence). The check constraint enforces it for every enabled source.
-- source_outreach drafts requests for a data feed or written permission. Drafts are never sent by Synara: a platform admin
-- approves, then sends from their own mailbox and records that it was sent.
--
-- ROLLBACK:
--   ALTER TABLE public.funding_sources DROP CONSTRAINT IF EXISTS funding_sources_authorization_gate;
--   DROP FUNCTION IF EXISTS public.draft_source_outreach(text, text), public.set_source_outreach_status(uuid, text, text), public.source_registry();
--   DROP TABLE IF EXISTS public.source_outreach;
--   ALTER TABLE public.funding_sources DROP COLUMN IF EXISTS procurement_portal_url, DROP COLUMN IF EXISTS public_data,
--     DROP COLUMN IF EXISTS api_available, DROP COLUMN IF EXISTS api_docs_url, DROP COLUMN IF EXISTS vendor_registration,
--     DROP COLUMN IF EXISTS vendor_registration_url, DROP COLUMN IF EXISTS email_notifications, DROP COLUMN IF EXISTS email_notification_url,
--     DROP COLUMN IF EXISTS redistribution, DROP COLUMN IF EXISTS authorization_basis, DROP COLUMN IF EXISTS partnership_contact,
--     DROP COLUMN IF EXISTS partnership_contact_url, DROP COLUMN IF EXISTS integration_status, DROP COLUMN IF EXISTS last_verified_at;

ALTER TABLE public.funding_sources
  ADD COLUMN IF NOT EXISTS procurement_portal_url text CHECK (procurement_portal_url IS NULL OR procurement_portal_url ~* '^https?://'),
  ADD COLUMN IF NOT EXISTS public_data text NOT NULL DEFAULT 'unknown'
    CHECK (public_data IN ('api','bulk_download','rss','html_listing','pdf_notices','email_only','login_only','none','unknown')),
  ADD COLUMN IF NOT EXISTS api_available text NOT NULL DEFAULT 'unknown'
    CHECK (api_available IN ('yes_open','yes_key_required','yes_agreement_required','no','unknown')),
  ADD COLUMN IF NOT EXISTS api_docs_url text CHECK (api_docs_url IS NULL OR api_docs_url ~* '^https?://'),
  ADD COLUMN IF NOT EXISTS vendor_registration text CHECK (length(vendor_registration) <= 500),
  ADD COLUMN IF NOT EXISTS vendor_registration_url text CHECK (vendor_registration_url IS NULL OR vendor_registration_url ~* '^https?://'),
  ADD COLUMN IF NOT EXISTS email_notifications text NOT NULL DEFAULT 'unknown' CHECK (email_notifications IN ('available','registered_vendors_only','not_available','unknown')),
  ADD COLUMN IF NOT EXISTS email_notification_url text CHECK (email_notification_url IS NULL OR email_notification_url ~* '^https?://'),
  ADD COLUMN IF NOT EXISTS redistribution text NOT NULL DEFAULT 'unknown'
    CHECK (redistribution IN ('permitted','facts_with_link','link_only','private_use_only','prohibited','needs_permission','unknown')),
  ADD COLUMN IF NOT EXISTS authorization_basis text NOT NULL DEFAULT 'none'
    CHECK (authorization_basis IN ('government_public_notice','open_data_license','api_terms','written_permission','commercial_license',
                                   'curated_facts_with_link','none')),
  ADD COLUMN IF NOT EXISTS partnership_contact text CHECK (length(partnership_contact) <= 300),
  ADD COLUMN IF NOT EXISTS partnership_contact_url text CHECK (partnership_contact_url IS NULL OR partnership_contact_url ~* '^https?://'),
  ADD COLUMN IF NOT EXISTS integration_status text NOT NULL DEFAULT 'not_started'
    CHECK (integration_status IN ('integrated','ready_needs_key','awaiting_review','permission_drafted','permission_requested',
                                  'partner','blocked','not_pursued','not_started')),
  ADD COLUMN IF NOT EXISTS last_verified_at timestamptz;

-- Backfill from what the registry already records (each value below restates an existing licensing/technical note).
UPDATE public.funding_sources SET
  authorization_basis = CASE
    WHEN slug IN ('grants-gov','simpler-grants-gov','sam-gov-opportunities','sbir-gov','federal-register-nofo') THEN 'api_terms'
    WHEN slug = 'ca-grants-portal' THEN 'open_data_license'
    WHEN slug IN ('wa-webs','city-of-tacoma-purchasing','wa-doh-business-opportunities','wa-hca-bids') THEN 'government_public_notice'
    WHEN slug LIKE 'curated-%' THEN 'curated_facts_with_link'
    ELSE 'none' END,
  redistribution = CASE
    WHEN category IN ('federal','state','local','tribal') AND licensing_status = 'public_domain' THEN 'facts_with_link'
    WHEN slug LIKE 'curated-%' THEN 'facts_with_link'
    WHEN category = 'commercial_database' THEN 'needs_permission'
    WHEN category = 'user_submitted' THEN 'private_use_only'
    ELSE 'unknown' END,
  public_data = CASE
    WHEN access_method = 'official_api' THEN 'api'
    WHEN access_method = 'public_dataset' THEN 'bulk_download'
    WHEN access_method = 'rss' THEN 'rss'
    WHEN technical_status = 'requires_credentials' THEN 'login_only'
    WHEN access_method = 'official_page' AND technical_status = 'ok' THEN 'html_listing'
    ELSE 'unknown' END,
  api_available = CASE
    WHEN slug IN ('grants-gov','federal-register-nofo','sbir-gov') THEN 'yes_open'
    WHEN slug IN ('simpler-grants-gov','sam-gov-opportunities') THEN 'yes_key_required'
    WHEN slug = 'candid-foundation-directory' THEN 'yes_agreement_required'
    ELSE 'unknown' END,
  integration_status = CASE
    WHEN ingestion_enabled THEN 'integrated'
    WHEN required_secret IS NOT NULL AND licensing_status IN ('public_domain','permitted_by_terms','licensed') THEN 'ready_needs_key'
    WHEN technical_status = 'blocked' THEN 'blocked'
    WHEN category = 'commercial_database' THEN 'not_pursued'
    ELSE 'not_started' END,
  last_verified_at = coalesce(licensing_reviewed_at, updated_at);

UPDATE public.funding_sources SET
  vendor_registration = 'Washington Electronic Business Solution (WEBS) vendor registration, free',
  vendor_registration_url = 'https://pr-webs-vendor.des.wa.gov/', email_notifications = 'registered_vendors_only'
 WHERE slug = 'wa-webs';
UPDATE public.funding_sources SET
  vendor_registration = 'SAM.gov entity registration (UEI), free', vendor_registration_url = 'https://sam.gov/entity-registration',
  api_docs_url = 'https://open.gsa.gov/api/get-opportunities-public-api/', email_notifications = 'available'
 WHERE slug = 'sam-gov-opportunities';
UPDATE public.funding_sources SET vendor_registration = 'Grants.gov applicant registration (Login.gov + UEI), free',
  vendor_registration_url = 'https://www.grants.gov/applicants/applicant-registration', email_notifications = 'available',
  email_notification_url = 'https://www.grants.gov/connect/manage-subscriptions'
 WHERE slug = 'grants-gov';
UPDATE public.funding_sources SET vendor_registration = 'King County supplier registration, free', procurement_portal_url = homepage_url,
  email_notifications = 'registered_vendors_only'
 WHERE slug = 'king-county-eprocurement';
UPDATE public.funding_sources SET procurement_portal_url = endpoint_url, vendor_registration = 'OpenGov vendor account, free',
  email_notifications = 'registered_vendors_only', redistribution = 'needs_permission'
 WHERE slug IN ('pierce-county-opengov', 'city-of-seattle-opengov');
UPDATE public.funding_sources SET redistribution = 'needs_permission', email_notifications = 'registered_vendors_only'
 WHERE slug IN ('seattle-public-schools-bid-locker','city-of-bellevue-public-purchase','tacoma-public-schools-bonfire','builders-exchange-wa');
UPDATE public.funding_sources SET redistribution = 'needs_permission' WHERE slug IN ('wa-omwbe-bid-board','tacoma-pierce-county-health','puget-sound-esd');

ALTER TABLE public.funding_sources DROP CONSTRAINT IF EXISTS funding_sources_authorization_gate;
ALTER TABLE public.funding_sources ADD CONSTRAINT funding_sources_authorization_gate
  CHECK (NOT ingestion_enabled OR (authorization_basis <> 'none' AND redistribution NOT IN ('prohibited','needs_permission','private_use_only')));

-- ---------------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.source_outreach (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES public.funding_sources(id) ON DELETE CASCADE,
  request_kind text NOT NULL CHECK (request_kind IN ('data_feed','written_permission','api_access','partnership')),
  subject text NOT NULL CHECK (length(subject) BETWEEN 5 AND 200),
  body text NOT NULL CHECK (length(body) BETWEEN 50 AND 6000),
  recipient_hint text CHECK (length(recipient_hint) <= 300),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','sent_manually','answered_yes','answered_no','no_reply','withdrawn')),
  status_note text CHECK (length(status_note) <= 2000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.source_outreach ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.source_outreach FROM anon, authenticated;
GRANT SELECT ON public.source_outreach TO authenticated;
GRANT UPDATE (subject, body, recipient_hint) ON public.source_outreach TO authenticated;
GRANT ALL ON public.source_outreach TO service_role;
DROP POLICY IF EXISTS source_outreach_admin_read ON public.source_outreach;
CREATE POLICY source_outreach_admin_read ON public.source_outreach FOR SELECT TO authenticated USING (app_private.is_platform_admin(auth.uid()));
DROP POLICY IF EXISTS source_outreach_admin_edit ON public.source_outreach;
CREATE POLICY source_outreach_admin_edit ON public.source_outreach FOR UPDATE TO authenticated
  USING (app_private.is_platform_admin(auth.uid()) AND status = 'draft') WITH CHECK (app_private.is_platform_admin(auth.uid()) AND status = 'draft');

-- Draft a request from the registry facts. Nothing is sent.
CREATE OR REPLACE FUNCTION public.draft_source_outreach(_slug text, _kind text DEFAULT 'written_permission')
RETURNS public.source_outreach
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  s public.funding_sources;
  r public.source_outreach;
  ask text;
  subj text;
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.is_platform_admin(auth.uid()) THEN RAISE EXCEPTION 'Platform admins only' USING ERRCODE = '42501'; END IF;
  IF _kind NOT IN ('data_feed','written_permission','api_access','partnership') THEN RAISE EXCEPTION 'bad request kind' USING ERRCODE = '22023'; END IF;
  SELECT * INTO s FROM public.funding_sources WHERE slug = _slug;
  IF NOT FOUND THEN RAISE EXCEPTION 'No such source' USING ERRCODE = 'P0002'; END IF;
  ask := CASE _kind
    WHEN 'data_feed' THEN 'Could you tell us whether a public data feed (an RSS feed, a CSV or JSON export, or an API) of open solicitations is available, and on what terms we may use it?'
    WHEN 'api_access' THEN 'Could you tell us how to request API access to your open solicitations, and the terms that apply to a commercial service that links back to you?'
    WHEN 'partnership' THEN 'We would welcome a conversation about listing your funding or procurement opportunities directly, with links back to your official pages.'
    ELSE 'May we read your public list of open solicitations automatically (about once a day, identifying ourselves) and show the title, reference number, deadline and a link to your official page to our subscribers? If you prefer a different method or limits, we will follow them.' END;
  subj := CASE _kind WHEN 'data_feed' THEN 'Request: public data feed of open solicitations'
                     WHEN 'api_access' THEN 'Request: API access for open solicitations'
                     WHEN 'partnership' THEN 'Partnership inquiry: listing your opportunities'
                     ELSE 'Request for permission: listing your public solicitations with links back' END
          || ' (' || left(s.name, 120) || ')';
  INSERT INTO public.source_outreach (source_id, request_kind, subject, body, recipient_hint, created_by)
  VALUES (s.id, _kind, left(subj, 200),
    'Hello,' || E'\n\n' ||
    'Synara Funding OS helps small businesses and nonprofits find public funding and contracting opportunities they are eligible for, and sends them to the issuing agency''s own pages to apply.' || E'\n\n' ||
    'We would like to include opportunities published by ' || s.name || coalesce(' (' || coalesce(s.procurement_portal_url, s.homepage_url) || ')', '') || '. ' ||
    CASE WHEN s.technical_status = 'blocked' THEN 'Your site currently declines automated requests, and we have not attempted to work around that. '
         WHEN s.technical_status = 'requires_credentials' THEN 'Your listings are shown after supplier sign-in, so we do not read them. ' ELSE '' END ||
    ask || E'\n\n' ||
    'We never charge vendors to see your notices, we always link to your official documents, and we remove anything you ask us to remove.' || E'\n\n' ||
    'Thank you,' || E'\n' || '[Name]' || E'\n' || 'Synara AI, powered by SynthBridge' || E'\n' || '[Reply-to address]',
    s.partnership_contact, auth.uid())
  RETURNING * INTO r;
  UPDATE public.funding_sources SET integration_status = 'permission_drafted', updated_at = now()
   WHERE id = s.id AND integration_status IN ('not_started','blocked','awaiting_review');
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.draft_source_outreach(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.draft_source_outreach(text, text) TO authenticated;

-- Approve a draft, record that it was sent manually, or record the answer. Status moves forward only.
CREATE OR REPLACE FUNCTION public.set_source_outreach_status(_id uuid, _status text, _note text DEFAULT NULL)
RETURNS public.source_outreach
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r public.source_outreach;
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.is_platform_admin(auth.uid()) THEN RAISE EXCEPTION 'Platform admins only' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.source_outreach WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT ((r.status = 'draft' AND _status IN ('approved','withdrawn'))
       OR (r.status = 'approved' AND _status IN ('sent_manually','withdrawn'))
       OR (r.status = 'sent_manually' AND _status IN ('answered_yes','answered_no','no_reply'))) THEN
    RAISE EXCEPTION 'Cannot move a request from % to %', r.status, _status USING ERRCODE = '22023';
  END IF;
  UPDATE public.source_outreach SET status = _status, status_note = coalesce(left(_note, 2000), status_note), updated_at = now(),
         approved_by = CASE WHEN _status = 'approved' THEN auth.uid() ELSE approved_by END,
         approved_at = CASE WHEN _status = 'approved' THEN now() ELSE approved_at END,
         sent_at = CASE WHEN _status = 'sent_manually' THEN now() ELSE sent_at END
   WHERE id = _id RETURNING * INTO r;
  UPDATE public.funding_sources SET integration_status = CASE _status WHEN 'sent_manually' THEN 'permission_requested'
           WHEN 'answered_yes' THEN 'awaiting_review' WHEN 'answered_no' THEN 'not_pursued' ELSE integration_status END, updated_at = now()
   WHERE id = r.source_id AND _status IN ('sent_manually','answered_yes','answered_no');
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.set_source_outreach_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_source_outreach_status(uuid, text, text) TO authenticated;

-- The admin registry view (platform admins): every source with its partnership facts, health and open requests.
CREATE OR REPLACE FUNCTION public.source_registry()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.is_platform_admin(auth.uid()) THEN RAISE EXCEPTION 'Platform admins only' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
    'slug', s.slug, 'name', s.name, 'category', s.category, 'states', s.jurisdiction_states, 'homepage_url', s.homepage_url,
    'procurement_portal_url', s.procurement_portal_url, 'public_data', s.public_data, 'api_available', s.api_available,
    'api_docs_url', s.api_docs_url, 'vendor_registration', s.vendor_registration, 'vendor_registration_url', s.vendor_registration_url,
    'email_notifications', s.email_notifications, 'email_notification_url', s.email_notification_url,
    'licensing_status', s.licensing_status, 'licensing_notes', s.licensing_notes, 'redistribution', s.redistribution,
    'authorization_basis', s.authorization_basis, 'partnership_contact', s.partnership_contact, 'partnership_contact_url', s.partnership_contact_url,
    'integration_status', s.integration_status, 'technical_status', s.technical_status, 'technical_notes', s.technical_notes,
    'ingestion_enabled', s.ingestion_enabled, 'last_verified_at', s.last_verified_at, 'last_success_at', s.last_success_at,
    'last_error', s.last_error, 'consecutive_failures', s.consecutive_failures, 'required_secret', s.required_secret,
    'listings', (SELECT count(*) FROM public.opportunity_source_records r WHERE r.source_id = s.id),
    'outreach', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.request_kind, 'status', o.status, 'subject', o.subject,
                   'body', o.body, 'recipient_hint', o.recipient_hint, 'updated_at', o.updated_at) ORDER BY o.created_at DESC), '[]')
                 FROM public.source_outreach o WHERE o.source_id = s.id)
  ) ORDER BY s.category, s.name) FROM public.funding_sources s), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.source_registry() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.source_registry() TO authenticated;
