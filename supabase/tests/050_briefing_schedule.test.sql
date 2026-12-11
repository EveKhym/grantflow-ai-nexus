-- Briefing schedule: per-user local time and time zone (DST-correct), the prepare pipeline (verification → matching →
-- briefing → delivery queue), the email worker's claim/finish protocol, and permissions.
-- Fixture: lou (Los Angeles, the default) owns Org L; nia (New York) owns Org N; tom (Tokyo) owns Org T; vic is a viewer in
-- Org L with email briefings off. All are paid.
SET client_min_messages = warning;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-0000000008a1', 'lou@example.com', now()),
  ('00000000-0000-0000-0000-0000000008a2', 'nia@example.com', now()),
  ('00000000-0000-0000-0000-0000000008a3', 'tom@example.com', now()),
  ('00000000-0000-0000-0000-0000000008a4', 'vic@example.com', now());
UPDATE public.profiles SET plan_tier = 'agency', subscription_status = 'active'
 WHERE id IN ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000008a2', '00000000-0000-0000-0000-0000000008a3');
INSERT INTO public.companies (id, owner_id, name) VALUES
  ('88888888-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000008a1', 'Org L'),
  ('88888888-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000008a2', 'Org N'),
  ('88888888-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000008a3', 'Org T');
INSERT INTO public.company_members (company_id, user_id, role) VALUES
  ('88888888-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000008a4', 'viewer');
INSERT INTO public.applicant_profiles (company_id, applicant_types, hq_state, services_summary) VALUES
  ('88888888-0000-0000-0000-0000000000a1', '{small_business}', 'WA', 'Home care'),
  ('88888888-0000-0000-0000-0000000000a2', '{small_business}', 'NY', 'Staffing'),
  ('88888888-0000-0000-0000-0000000000a3', '{small_business}', 'WA', 'Printing');

-- Defaults: 06:00 America/Los_Angeles with email on (the founder's setting).
SELECT tests.assert((SELECT briefing_timezone = 'America/Los_Angeles' AND briefing_local_time = '06:00' AND briefing_email
                       FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000008a1'), 'default schedule is 06:00 Los Angeles');

-- Daylight saving time: 06:00 Pacific is 14:00 UTC in winter and 13:00 UTC in summer, switching on the right days.
SELECT tests.assert(app_private.briefing_due_at('America/Los_Angeles', '06:00', '2027-01-15 12:00Z') = '2027-01-15 14:00Z', 'PST: 06:00 = 14:00 UTC');
SELECT tests.assert(app_private.briefing_due_at('America/Los_Angeles', '06:00', '2027-07-15 12:00Z') = '2027-07-15 13:00Z', 'PDT: 06:00 = 13:00 UTC');
SELECT tests.assert(app_private.briefing_due_at('America/Los_Angeles', '06:00', '2027-03-13 20:00Z') = '2027-03-13 14:00Z'
                AND app_private.briefing_due_at('America/Los_Angeles', '06:00', '2027-03-14 20:00Z') = '2027-03-14 13:00Z', 'spring forward (14 Mar 2027)');
SELECT tests.assert(app_private.briefing_due_at('America/Los_Angeles', '06:00', '2027-11-06 20:00Z') = '2027-11-06 13:00Z'
                AND app_private.briefing_due_at('America/Los_Angeles', '06:00', '2027-11-07 20:00Z') = '2027-11-07 14:00Z', 'fall back (7 Nov 2027)');
SELECT tests.assert(app_private.briefing_due_at('America/Los_Angeles', '06:00', '2027-01-15 07:30Z') = '2027-01-14 14:00Z',
  'the local date, not the UTC date, decides the day (07:30 UTC is still the 14th in Los Angeles)');

-- Users change their own schedule; bad zones are refused; billing columns stay protected.
SELECT tests.login('00000000-0000-0000-0000-0000000008a2');
UPDATE public.profiles SET briefing_timezone = 'America/New_York', briefing_local_time = '06:00:42' WHERE id = auth.uid();
DO $$ BEGIN
  UPDATE public.profiles SET briefing_timezone = 'Mars/Olympus' WHERE id = auth.uid();
  RAISE EXCEPTION 'ASSERTION FAILED: unknown time zone accepted';
EXCEPTION WHEN invalid_parameter_value THEN NULL; END $$;
DO $$ BEGIN
  UPDATE public.profiles SET briefing_timezone = 'EST5EDT' WHERE id = auth.uid();
  RAISE EXCEPTION 'ASSERTION FAILED: non-region zone accepted';
EXCEPTION WHEN invalid_parameter_value THEN NULL; END $$;
DO $$ BEGIN
  UPDATE public.profiles SET plan_tier = 'agency', briefing_local_time = '07:00' WHERE id = auth.uid();
  RAISE EXCEPTION 'ASSERTION FAILED: billing column changed with schedule';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT tests.assert((SELECT public.my_briefing_schedule() ->> 'timezone') = 'America/New_York'
                AND (SELECT public.my_briefing_schedule() ->> 'local_time') = '06:00', 'schedule saved, rounded to the minute');
SELECT tests.logout();
UPDATE public.profiles SET briefing_timezone = 'Asia/Tokyo' WHERE id = '00000000-0000-0000-0000-0000000008a3';
UPDATE public.profiles SET briefing_email = false WHERE id = '00000000-0000-0000-0000-0000000008a4';

-- A stale enabled source is reported in the briefing rather than hidden.
UPDATE public.funding_sources SET consecutive_failures = 2 WHERE slug = (SELECT slug FROM public.funding_sources WHERE ingestion_enabled ORDER BY slug LIMIT 1);

-- Prepare at 13:50 UTC on 15 Jan 2027 = 05:50 in Los Angeles, 08:50 in New York, 22:50 in Tokyo.
--   lou: due 06:00 PST (14:00 UTC) → prepared ahead · nia: 06:00 EST (11:00 UTC) missed < 6 h → caught up
--   tom: next is 06:00 JST on the 16th (21:00 UTC, 7 h away) → not yet · vic (viewer of Org L, LA default) → due, email off
SELECT app_private.prepare_briefings('2027-01-15 13:50Z') \gset prep_
-- (other test files' users have the default 06:00 Los Angeles schedule too, so they are due as well)
SELECT tests.assert((SELECT status = 'ok' AND (stats ->> 'users_due')::int >= 3 AND stats ? 'statuses_changed' AND (stats ->> 'companies_failed')::int = 0
                       FROM public.job_runs WHERE id = :'prep_prepare_briefings')
                AND (SELECT count(*) FROM public.briefing_deliveries WHERE user_id::text LIKE '00000000-0000-0000-0000-0000000008a_') = 3,
  'prep job: verification ran, exactly lou, nia and vic are due, nothing failed');
SELECT tests.assert((SELECT deliver_at = '2027-01-15 14:00Z' AND status = 'pending' AND briefing_date = '2027-01-15' AND company_ids = '{88888888-0000-0000-0000-0000000000a1}'
                       FROM public.briefing_deliveries WHERE user_id = '00000000-0000-0000-0000-0000000008a1'), 'Los Angeles user queued for 06:00 local');
SELECT tests.assert((SELECT deliver_at = '2027-01-15 11:00Z' AND status = 'pending' FROM public.briefing_deliveries WHERE user_id = '00000000-0000-0000-0000-0000000008a2'),
  'New York user caught up after a missed run');
SELECT tests.assert(NOT EXISTS (SELECT 1 FROM public.briefing_deliveries WHERE user_id = '00000000-0000-0000-0000-0000000008a3'), 'Tokyo user not due yet');
SELECT tests.assert((SELECT status = 'skipped' AND last_error LIKE '%turned off%' FROM public.briefing_deliveries WHERE user_id = '00000000-0000-0000-0000-0000000008a4'),
  'email turned off: recorded as skipped, briefing still in the app');
SELECT tests.assert((SELECT count(*) FROM public.daily_briefings WHERE company_id = '88888888-0000-0000-0000-0000000000a1' AND briefing_date = '2027-01-15') = 1
                AND EXISTS (SELECT 1 FROM public.profile_matches WHERE company_id = '88888888-0000-0000-0000-0000000000a1') IS NOT NULL,
  'briefing stored under the recipient''s local date');
SELECT tests.assert((SELECT content ->> 'catalog_note' FROM public.daily_briefings WHERE company_id = '88888888-0000-0000-0000-0000000000a1' AND briefing_date = '2027-01-15')
                      LIKE 'Some sources have not refreshed on schedule%', 'stale source disclosed in the briefing');

-- Idempotent within the day; the next local day is prepared again; Tokyo comes due in its own evening (UTC).
SELECT app_private.prepare_briefings('2027-01-15 13:55Z') \gset again_
SELECT tests.assert((SELECT (stats ->> 'users_due')::int FROM public.job_runs WHERE id = :'again_prepare_briefings') = 0
                AND (SELECT count(*) FROM public.briefing_deliveries WHERE user_id IN ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000008a2')) = 2,
  'second run the same hour prepares nothing');
SELECT app_private.prepare_briefings('2027-01-15 20:50Z');
SELECT tests.assert((SELECT deliver_at = '2027-01-15 21:00Z' AND briefing_date = '2027-01-16' FROM public.briefing_deliveries WHERE user_id = '00000000-0000-0000-0000-0000000008a3'),
  'Tokyo briefing prepared for 06:00 JST on its local date (the 16th)');
SELECT app_private.prepare_briefings('2027-01-16 13:50Z');
SELECT tests.assert((SELECT count(*) FROM public.briefing_deliveries WHERE user_id = '00000000-0000-0000-0000-0000000008a1') = 2, 'next day prepared again');
UPDATE public.funding_sources SET consecutive_failures = 0 WHERE consecutive_failures = 2;

-- Email worker protocol (service role): claim due rows once, retry failures with backoff, stop after three attempts.
UPDATE public.briefing_deliveries SET deliver_at = now() - interval '1 minute' WHERE user_id = '00000000-0000-0000-0000-0000000008a1' AND briefing_date = '2027-01-15';
SELECT public.claim_briefing_deliveries(10) AS claim \gset
SELECT tests.assert(jsonb_array_length(:'claim'::jsonb) = 1 AND (:'claim'::jsonb -> 0 ->> 'email') = 'lou@example.com'
                AND (:'claim'::jsonb -> 0 -> 'briefings' -> 0 ->> 'company_name') = 'Org L'
                AND (:'claim'::jsonb -> 0 -> 'briefings' -> 0 -> 'content' ->> 'date') = '2027-01-15', 'claim returns recipient and their briefings');
SELECT tests.assert(jsonb_array_length(public.claim_briefing_deliveries(10)) = 0, 'a claimed row is not handed out twice');
SELECT public.finish_briefing_delivery((:'claim'::jsonb -> 0 ->> 'id')::uuid, 'failed', 'Resend 503');
SELECT tests.assert((SELECT status = 'failed' AND attempts = 1 AND next_attempt_at > now() FROM public.briefing_deliveries WHERE id = (:'claim'::jsonb -> 0 ->> 'id')::uuid),
  'failure scheduled for retry with backoff');
UPDATE public.briefing_deliveries SET next_attempt_at = now() - interval '1 second' WHERE id = (:'claim'::jsonb -> 0 ->> 'id')::uuid;
SELECT tests.assert(jsonb_array_length(public.claim_briefing_deliveries(10)) = 1, 'retry claimed after backoff');
SELECT public.finish_briefing_delivery((:'claim'::jsonb -> 0 ->> 'id')::uuid, 'sent', NULL, 'msg_123');
SELECT tests.assert((SELECT status = 'sent' AND sent_at IS NOT NULL AND attempts = 2 AND provider_message_id = 'msg_123'
                       FROM public.briefing_deliveries WHERE id = (:'claim'::jsonb -> 0 ->> 'id')::uuid), 'sent on the second attempt');
UPDATE public.briefing_deliveries SET deliver_at = now() - interval '1 minute', attempts = 3, status = 'failed', next_attempt_at = now() - interval '1 minute'
 WHERE user_id = '00000000-0000-0000-0000-0000000008a2';
SELECT tests.assert(jsonb_array_length(public.claim_briefing_deliveries(10)) = 0, 'no fourth attempt');

-- Permissions
SELECT tests.login('00000000-0000-0000-0000-0000000008a1');
SELECT tests.assert((SELECT count(*) FROM public.briefing_deliveries) = 2 AND NOT EXISTS (SELECT 1 FROM public.briefing_deliveries WHERE user_id <> auth.uid()),
  'users see only their own deliveries');
SELECT tests.assert((public.my_briefing_schedule() ->> 'next_at')::timestamptz > now()
                AND (public.my_briefing_schedule() -> 'last' ->> 'status') = 'pending', 'schedule shows the next delivery and the latest status');
DO $$ BEGIN
  PERFORM public.claim_briefing_deliveries(1); RAISE EXCEPTION 'ASSERTION FAILED: subscriber claimed deliveries';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  INSERT INTO public.briefing_deliveries (user_id, briefing_date, timezone, deliver_at) VALUES (auth.uid(), '2030-01-01', 'UTC', now());
  RAISE EXCEPTION 'ASSERTION FAILED: subscriber queued an email';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT tests.logout();
SELECT tests.assert(NOT has_function_privilege('authenticated', 'app_private.prepare_briefings(timestamptz, interval)', 'EXECUTE')
                AND NOT has_function_privilege('authenticated', 'public.finish_briefing_delivery(uuid, text, text, text)', 'EXECUTE')
                AND NOT has_function_privilege('anon', 'public.my_briefing_schedule()', 'EXECUTE'), 'worker functions are service-role only');

-- Schedules: prep after the hourly discovery run (:35 → :50), email every 5 minutes with the cron secret.
SELECT tests.assert((SELECT schedule FROM cron.job WHERE jobname = 'briefing-prep') = '50 * * * *'
                AND (SELECT schedule FROM cron.job WHERE jobname = 'discovery-run-hourly') = '35 * * * *'
                AND (SELECT command FROM cron.job WHERE jobname = 'briefing-email') LIKE '%functions/v1/briefing-email%x-cron-secret%',
  'pipeline order: discovery :35 → prep :50 → email every 5 minutes');
