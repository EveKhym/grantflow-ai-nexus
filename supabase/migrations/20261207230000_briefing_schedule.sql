-- Daily briefing on each subscriber's own clock (PROJECT_REQUIREMENTS §9.5; founder instruction 2026-12-07):
--   * every user chooses a local delivery time and an IANA time zone (default 06:00 America/Los_Angeles, the founder's
--     setting). The delivery instant is computed with Postgres time-zone rules, so daylight-saving changes are automatic.
--   * the pipeline runs in a fixed order before each delivery:
--       discovery (discovery-run, hourly at :35) → date-based verification (refresh_opportunity_statuses)
--       → matching (refresh_matches) → briefing (build_daily_briefing) → email (briefing-email, every 5 minutes)
--     `briefing-prep` runs hourly at :50, 15 minutes after discovery, and prepares every briefing due within the next
--     70 minutes, so a 06:00 briefing is built at 05:50 from the 05:35 discovery run and sent at 06:00.
--   * a briefing whose sources are stale says so (catalog note) instead of pretending the data is fresh.
--   * missed runs catch up for up to 6 hours; after that the next day's briefing is the next one.
-- This replaces the fixed 13:23 UTC `daily-matching` job (its function stays for manual/admin use).
--
-- ROLLBACK:
--   SELECT cron.unschedule('briefing-prep') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'briefing-prep');
--   SELECT cron.unschedule('briefing-email') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'briefing-email');
--   SELECT cron.schedule('daily-matching', '23 13 * * *', 'SELECT app_private.run_daily_matching()');
--   DROP FUNCTION IF EXISTS public.my_briefing_schedule(), public.claim_briefing_deliveries(integer),
--     public.finish_briefing_delivery(uuid, text, text, text), app_private.prepare_briefings(timestamptz, interval),
--     app_private.briefing_due_at(text, time, timestamptz), app_private.build_daily_briefing(uuid, date),
--     app_private.catalog_freshness(), app_private.validate_briefing_settings();
--   DROP TABLE IF EXISTS public.briefing_deliveries;
--   ALTER TABLE public.profiles DROP COLUMN IF EXISTS briefing_timezone, DROP COLUMN IF EXISTS briefing_local_time,
--     DROP COLUMN IF EXISTS briefing_email;
--   (then re-run the CREATE OR REPLACE of build_daily_briefing(uuid) and refresh_my_matches from 20261207220000)

-- ---------------------------------------------------------------------------------------------------------------------
-- Per-user schedule
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS briefing_timezone text NOT NULL DEFAULT 'America/Los_Angeles',
  ADD COLUMN IF NOT EXISTS briefing_local_time time NOT NULL DEFAULT '06:00',
  ADD COLUMN IF NOT EXISTS briefing_email boolean NOT NULL DEFAULT true;
GRANT UPDATE (briefing_timezone, briefing_local_time, briefing_email) ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION app_private.validate_briefing_settings()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW.briefing_timezone) OR NEW.briefing_timezone !~ '^[A-Za-z]+(/[A-Za-z0-9_+-]+)+$' THEN
    RAISE EXCEPTION 'Unknown time zone "%". Use a region name such as America/Los_Angeles.', NEW.briefing_timezone USING ERRCODE = '22023';
  END IF;
  NEW.briefing_local_time := date_trunc('minute', NEW.briefing_local_time);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_profiles_briefing_settings ON public.profiles;
CREATE TRIGGER trg_profiles_briefing_settings
  BEFORE INSERT OR UPDATE OF briefing_timezone, briefing_local_time ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION app_private.validate_briefing_settings();

-- The delivery instant for the local day containing _at (DST-aware: local wall time → UTC through the zone's rules).
CREATE OR REPLACE FUNCTION app_private.briefing_due_at(_tz text, _local time, _at timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT (((_at AT TIME ZONE _tz)::date + _local)::timestamp) AT TIME ZONE _tz;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Delivery queue (one row per user per local day)
CREATE TABLE IF NOT EXISTS public.briefing_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  briefing_date date NOT NULL,                 -- the user's local date
  timezone text NOT NULL,
  deliver_at timestamptz NOT NULL,
  company_ids uuid[] NOT NULL DEFAULT '{}',
  prepared_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz,
  claimed_at timestamptz,
  sent_at timestamptz,
  provider_message_id text,
  last_error text,
  UNIQUE (user_id, briefing_date)
);
CREATE INDEX IF NOT EXISTS briefing_deliveries_due_idx ON public.briefing_deliveries (status, deliver_at);
ALTER TABLE public.briefing_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.briefing_deliveries FROM anon, authenticated;
GRANT SELECT ON public.briefing_deliveries TO authenticated;
GRANT ALL ON public.briefing_deliveries TO service_role;
DROP POLICY IF EXISTS briefing_deliveries_own ON public.briefing_deliveries;
CREATE POLICY briefing_deliveries_own ON public.briefing_deliveries FOR SELECT TO authenticated USING (user_id = auth.uid());

-- ---------------------------------------------------------------------------------------------------------------------
-- Catalog freshness: enabled sources that failed or missed their schedule (same rule as job_health).
CREATE OR REPLACE FUNCTION app_private.catalog_freshness()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'sources_enabled', count(*) FILTER (WHERE ingestion_enabled),
    'sources_stale', coalesce(jsonb_agg(name ORDER BY name) FILTER (WHERE ingestion_enabled AND (consecutive_failures > 0 OR last_success_at IS NULL
        OR last_success_at < now() - CASE schedule WHEN 'hourly' THEN interval '6 hours' WHEN 'daily' THEN interval '2 days'
                                                   WHEN 'weekly' THEN interval '9 days' ELSE interval '100 years' END)), '[]'),
    'last_success_at', max(last_success_at))
  FROM public.funding_sources;
$$;
REVOKE ALL ON FUNCTION app_private.catalog_freshness() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Briefing for a given local date (the one-argument form now uses the company owner's local date).
CREATE OR REPLACE FUNCTION app_private.build_daily_briefing(_company_id uuid, _date date)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  prev timestamptz := (SELECT max(created_at) FROM public.daily_briefings WHERE company_id = _company_id AND briefing_date < _date);
  item text := $q$jsonb_build_object('opportunity_id', o.id, 'title', o.title, 'provider_name', o.provider_name,
    'opportunity_kind', o.opportunity_kind, 'close_date', o.close_date, 'tier', m.tier, 'score', m.score, 'eligibility', m.eligibility)$q$;
  fresh jsonb := app_private.catalog_freshness();
  content jsonb;
BEGIN
  EXECUTE format($f$
    SELECT jsonb_build_object(
      'date', $3,
      'counts', (SELECT jsonb_object_agg(tier, n) FROM (SELECT tier, count(*) n FROM public.profile_matches
                  WHERE company_id = $1 AND is_current AND status <> 'dismissed' GROUP BY tier) t),
      'new', coalesce((SELECT jsonb_agg(%1$s ORDER BY m.score DESC) FROM (SELECT * FROM public.profile_matches
                  WHERE company_id = $1 AND is_current AND status <> 'dismissed' AND tier NOT IN ('not_eligible', 'no_go')
                    AND first_matched_at > coalesce($2, '-infinity') ORDER BY score DESC LIMIT 10) m
                  JOIN public.funding_opportunities o ON o.id = m.opportunity_id), '[]'),
      'ready_to_apply', coalesce((SELECT jsonb_agg(%1$s ORDER BY o.close_date NULLS LAST, m.score DESC)
                  FROM public.profile_matches m JOIN public.funding_opportunities o ON o.id = m.opportunity_id
                 WHERE m.company_id = $1 AND m.is_current AND m.status <> 'dismissed'
                   AND m.tier IN ('high_priority', 'go') AND m.eligibility IN ('eligible', 'eligible_with_actions')
                   AND o.verification_status IN ('verified_open', 'rolling', 'deadline_changed')
                   AND (o.close_date IS NULL OR o.close_date - $3 >= 7)), '[]'),
      'closing_soon', coalesce((SELECT jsonb_agg(%1$s ORDER BY o.close_date)
                  FROM public.profile_matches m JOIN public.funding_opportunities o ON o.id = m.opportunity_id
                 WHERE m.company_id = $1 AND m.status <> 'dismissed' AND (m.is_current OR m.status = 'saved')
                   AND m.tier NOT IN ('not_eligible', 'no_go') AND o.close_date BETWEEN $3 AND $3 + 14
                   AND o.verification_status NOT IN ('closed', 'expired', 'withdrawn')), '[]'),
      'registration_gaps', coalesce((SELECT jsonb_agg(jsonb_build_object('label', g.label, 'url', g.url, 'matches', g.n) ORDER BY g.n DESC)
                  FROM (SELECT a ->> 'label' AS label, a ->> 'url' AS url, count(*) AS n
                          FROM public.profile_matches m, jsonb_array_elements(m.actions) a
                         WHERE m.company_id = $1 AND m.is_current AND m.status <> 'dismissed' AND a ->> 'url' IS NOT NULL
                         GROUP BY 1, 2) g), '[]'),
      'catalog', $4,
      'catalog_note', CASE WHEN jsonb_array_length($4 -> 'sources_stale') > 0
                      THEN 'Some sources have not refreshed on schedule: ' || ($4 -> 'sources_stale')::text || '. Listings from them may be out of date; check the official page before applying.' END,
      'note', 'Recommendations are suggestions based on your profile and published requirements. Funders decide eligibility and awards.'
    )$f$, item)
  INTO content USING _company_id, prev, _date, fresh;
  INSERT INTO public.daily_briefings (company_id, briefing_date, content) VALUES (_company_id, _date, content)
  ON CONFLICT (company_id, briefing_date) DO UPDATE SET content = EXCLUDED.content, created_at = now();
  RETURN content;
END $$;
REVOKE ALL ON FUNCTION app_private.build_daily_briefing(uuid, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.build_daily_briefing(_company_id uuid)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT app_private.build_daily_briefing(_company_id,
    (now() AT TIME ZONE coalesce((SELECT p.briefing_timezone FROM public.companies c JOIN public.profiles p ON p.id = c.owner_id
                                   WHERE c.id = _company_id), 'America/Los_Angeles'))::date);
$$;
REVOKE ALL ON FUNCTION app_private.build_daily_briefing(uuid) FROM PUBLIC, anon, authenticated;

-- Manual refresh builds the briefing for the caller's own local date.
CREATE OR REPLACE FUNCTION public.refresh_my_matches(_company_id uuid)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE last timestamptz; tz text;
BEGIN
  IF auth.uid() IS NULL OR NOT app_private.is_company_member(_company_id, auth.uid()) OR NOT app_private.company_has_access(_company_id) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT max(last_matched_at) INTO last FROM public.profile_matches WHERE company_id = _company_id;
  IF last IS NOT NULL AND last > now() - interval '5 minutes' THEN
    RETURN jsonb_build_object('refreshed', false, 'reason', 'Recommendations were refreshed less than 5 minutes ago.');
  END IF;
  SELECT briefing_timezone INTO tz FROM public.profiles WHERE id = auth.uid();
  PERFORM app_private.refresh_matches(_company_id);
  RETURN jsonb_build_object('refreshed', true,
    'briefing', app_private.build_daily_briefing(_company_id, (now() AT TIME ZONE coalesce(tz, 'America/Los_Angeles'))::date));
END $$;
REVOKE ALL ON FUNCTION public.refresh_my_matches(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_my_matches(uuid) TO authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- The hourly preparation step: verification → matching → briefing → queue, for every user whose briefing is due soon.
CREATE OR REPLACE FUNCTION app_private.prepare_briefings(_now timestamptz DEFAULT now(), _horizon interval DEFAULT interval '70 minutes')
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  run_id uuid;
  due record;
  c record;
  statuses_changed int := 0;
  users_due int := 0;
  companies_ok int := 0;
  rematched int := 0;
  failed jsonb := '[]'::jsonb;
  done_companies jsonb := '{}'::jsonb;   -- company_id → local date already built in this run
  ok_ids uuid[];
  attempt int;
  err text;
BEGIN
  INSERT INTO public.job_runs (job, started_at) VALUES ('briefing-prep', clock_timestamp()) RETURNING id INTO run_id;

  CREATE TEMP TABLE IF NOT EXISTS _due (user_id uuid, tz text, local_date date, deliver_at timestamptz, email_on boolean) ON COMMIT DROP;
  TRUNCATE _due;
  INSERT INTO _due
  SELECT p.id, p.briefing_timezone, (d.at AT TIME ZONE p.briefing_timezone)::date, d.at, p.briefing_email
    FROM public.profiles p
    CROSS JOIN LATERAL (SELECT app_private.briefing_due_at(p.briefing_timezone, p.briefing_local_time, _now) AS today_at,
                               app_private.briefing_due_at(p.briefing_timezone, p.briefing_local_time, _now + interval '1 day') AS tomorrow_at) t
    -- the next delivery inside the window: today's if it is ahead (or missed by < 6 h), else tomorrow's
    CROSS JOIN LATERAL (SELECT CASE WHEN t.today_at > _now - interval '6 hours' THEN t.today_at ELSE t.tomorrow_at END AS at) d
   WHERE d.at <= _now + _horizon
     AND EXISTS (SELECT 1 FROM public.companies co JOIN public.applicant_profiles ap ON ap.company_id = co.id
                  WHERE app_private.is_company_member(co.id, p.id) AND app_private.company_has_access(co.id))
     AND NOT EXISTS (SELECT 1 FROM public.briefing_deliveries b WHERE b.user_id = p.id AND b.briefing_date = (d.at AT TIME ZONE p.briefing_timezone)::date);
  SELECT count(*) INTO users_due FROM _due;

  IF users_due > 0 THEN
    -- 1. verification: date-driven statuses (expired, upcoming → open) must be current before anything is ranked.
    statuses_changed := app_private.refresh_opportunity_statuses();

    FOR due IN SELECT * FROM _due ORDER BY deliver_at, user_id LOOP
      ok_ids := '{}';
      FOR c IN SELECT co.id FROM public.companies co JOIN public.applicant_profiles ap ON ap.company_id = co.id
                WHERE app_private.is_company_member(co.id, due.user_id) AND app_private.company_has_access(co.id) ORDER BY co.id LOOP
        IF done_companies ->> c.id::text = due.local_date::text THEN ok_ids := ok_ids || c.id; CONTINUE; END IF;
        attempt := 0;
        LOOP
          attempt := attempt + 1;
          BEGIN
            -- 2. matching (shared by all members; skipped if refreshed within the last 2 hours, a cost control)
            IF coalesce((SELECT max(last_matched_at) FROM public.profile_matches WHERE company_id = c.id), '-infinity') < _now - interval '2 hours' THEN
              PERFORM app_private.refresh_matches(c.id); rematched := rematched + 1;
            END IF;
            -- 3. briefing for the recipient's local date
            PERFORM app_private.build_daily_briefing(c.id, due.local_date);
            done_companies := done_companies || jsonb_build_object(c.id::text, due.local_date::text);
            ok_ids := ok_ids || c.id; companies_ok := companies_ok + 1;
            EXIT;
          EXCEPTION WHEN OTHERS THEN
            GET STACKED DIAGNOSTICS err = MESSAGE_TEXT;
            IF attempt >= 2 THEN failed := failed || jsonb_build_object('company_id', c.id, 'error', left(err, 300)); EXIT; END IF;
          END;
        END LOOP;
      END LOOP;
      -- 4. queue the delivery (email is sent by the briefing-email worker at deliver_at)
      INSERT INTO public.briefing_deliveries (user_id, briefing_date, timezone, deliver_at, company_ids, status, last_error)
      VALUES (due.user_id, due.local_date, due.tz, due.deliver_at, ok_ids,
              CASE WHEN NOT due.email_on THEN 'skipped' WHEN cardinality(ok_ids) = 0 THEN 'failed' ELSE 'pending' END,
              CASE WHEN NOT due.email_on THEN 'Email briefings are turned off' WHEN cardinality(ok_ids) = 0 THEN 'No briefing could be prepared' END)
      ON CONFLICT (user_id, briefing_date) DO NOTHING;
    END LOOP;
  END IF;

  UPDATE public.job_runs SET finished_at = clock_timestamp(),
         status = CASE WHEN jsonb_array_length(failed) = 0 THEN 'ok' WHEN companies_ok > 0 THEN 'partial' ELSE 'failed' END,
         stats = jsonb_build_object('users_due', users_due, 'statuses_changed', statuses_changed, 'companies_ok', companies_ok,
                                    'companies_rematched', rematched, 'companies_failed', jsonb_array_length(failed),
                                    'catalog', app_private.catalog_freshness(), 'failures', failed)
   WHERE id = run_id;
  RETURN run_id;
END $$;
REVOKE ALL ON FUNCTION app_private.prepare_briefings(timestamptz, interval) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Email worker RPCs (service role only). Claims due rows with SKIP LOCKED; a claim older than 15 minutes is reclaimed.
CREATE OR REPLACE FUNCTION public.claim_briefing_deliveries(_limit integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE out jsonb;
BEGIN
  WITH picked AS (
    SELECT id FROM public.briefing_deliveries
     WHERE (status = 'pending' AND deliver_at <= now())
        OR (status = 'failed' AND attempts BETWEEN 1 AND 2 AND next_attempt_at <= now())
        OR (status = 'sending' AND claimed_at < now() - interval '15 minutes' AND attempts < 3)
     ORDER BY deliver_at LIMIT greatest(1, least(_limit, 200)) FOR UPDATE SKIP LOCKED
  ), upd AS (
    UPDATE public.briefing_deliveries b SET status = 'sending', attempts = b.attempts + 1, claimed_at = now()
      FROM picked WHERE b.id = picked.id RETURNING b.*
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', u.id, 'briefing_date', u.briefing_date, 'timezone', u.timezone, 'deliver_at', u.deliver_at, 'attempts', u.attempts,
           'email', p.email, 'display_name', p.display_name,
           'briefings', coalesce((SELECT jsonb_agg(jsonb_build_object('company_id', co.id, 'company_name', co.name, 'content', db.content) ORDER BY co.name)
                                    FROM public.companies co JOIN public.daily_briefings db ON db.company_id = co.id AND db.briefing_date = u.briefing_date
                                   WHERE co.id = ANY (u.company_ids)), '[]'))), '[]')
    INTO out
    FROM upd u JOIN public.profiles p ON p.id = u.user_id;
  RETURN out;
END $$;
REVOKE ALL ON FUNCTION public.claim_briefing_deliveries(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_briefing_deliveries(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.finish_briefing_delivery(_id uuid, _status text, _error text DEFAULT NULL, _provider_id text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF _status NOT IN ('sent', 'failed', 'skipped') THEN RAISE EXCEPTION 'bad status %', _status USING ERRCODE = '22023'; END IF;
  UPDATE public.briefing_deliveries SET status = _status, last_error = left(_error, 500), provider_message_id = _provider_id,
         sent_at = CASE WHEN _status = 'sent' THEN now() END,
         next_attempt_at = CASE WHEN _status = 'failed' AND attempts < 3 THEN now() + attempts * interval '15 minutes' END
   WHERE id = _id AND status = 'sending';
END $$;
REVOKE ALL ON FUNCTION public.finish_briefing_delivery(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_briefing_delivery(uuid, text, text, text) TO service_role;

-- The signed-in user's schedule and the next delivery instant (for the settings page).
CREATE OR REPLACE FUNCTION public.my_briefing_schedule()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'timezone', p.briefing_timezone, 'local_time', to_char(p.briefing_local_time, 'HH24:MI'), 'email', p.briefing_email,
    'next_at', CASE WHEN app_private.briefing_due_at(p.briefing_timezone, p.briefing_local_time, now()) > now()
                    THEN app_private.briefing_due_at(p.briefing_timezone, p.briefing_local_time, now())
                    ELSE app_private.briefing_due_at(p.briefing_timezone, p.briefing_local_time, now() + interval '1 day') END,
    'last', (SELECT jsonb_build_object('date', b.briefing_date, 'status', b.status, 'deliver_at', b.deliver_at, 'sent_at', b.sent_at, 'error', b.last_error)
               FROM public.briefing_deliveries b WHERE b.user_id = p.id ORDER BY b.briefing_date DESC LIMIT 1))
  FROM public.profiles p WHERE p.id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.my_briefing_schedule() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_briefing_schedule() TO authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Schedules (cron jobs authenticate to edge functions with the database-held secret, decision D4)
SELECT cron.unschedule('daily-matching') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'daily-matching');
SELECT cron.unschedule('briefing-prep') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'briefing-prep');
SELECT cron.schedule('briefing-prep', '50 * * * *', 'SELECT app_private.prepare_briefings()');
SELECT cron.unschedule('briefing-email') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'briefing-email');
SELECT cron.schedule('briefing-email', '*/5 * * * *', $cmd$
  SELECT net.http_post(
    url := 'https://cespjhumhcutpqhnkbmk.supabase.co/functions/v1/briefing-email',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (SELECT secret FROM app_private.cron_secret WHERE id = 1)),
    body := '{"trigger":"cron"}'::jsonb);
$cmd$);
