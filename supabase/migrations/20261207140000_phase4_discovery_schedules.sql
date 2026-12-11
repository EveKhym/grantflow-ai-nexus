-- Phase 4: schedule multi-source discovery and official-link monitoring (PROJECT_REQUIREMENTS §8.13).
-- Both jobs authenticate with the database-held cron secret (decision D4); no founder action needed.
--   discovery-run: hourly at :35. Each source decides if it is due (daily listing, incremental detail backlog).
--   link-check:    every 6 hours at :50, up to 50 official links per run, each rechecked weekly.
-- The legacy grants-gov-daily-sync job is left in place: the existing matching worker still reads its table.
--
-- ROLLBACK:
--   SELECT cron.unschedule('discovery-run-hourly') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'discovery-run-hourly');
--   SELECT cron.unschedule('link-check-6h') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'link-check-6h');
DO $$
DECLARE
  _base text := 'https://cespjhumhcutpqhnkbmk.supabase.co/functions/v1/';
  _jobs text[][] := ARRAY[
    ARRAY['discovery-run-hourly', '35 * * * *',   'discovery-run'],
    ARRAY['link-check-6h',        '50 */6 * * *', 'link-check']
  ];
  _j text[];
BEGIN
  FOREACH _j SLICE 1 IN ARRAY _jobs LOOP
    PERFORM cron.unschedule(_j[1]) WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = _j[1]);
    PERFORM cron.schedule(_j[1], _j[2], format($cmd$
      SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', (SELECT secret FROM app_private.cron_secret WHERE id = 1)),
        body := '{"trigger":"cron"}'::jsonb
      );
    $cmd$, _base || _j[3]));
  END LOOP;
END $$;
