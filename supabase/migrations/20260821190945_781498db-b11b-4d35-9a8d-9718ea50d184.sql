CREATE TABLE public.grant_opportunities_raw (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL DEFAULT 'grants.gov',
  opportunity_id text NOT NULL,
  opportunity_number text,
  title text NOT NULL,
  agency text,
  agency_code text,
  description text,
  posted_date date,
  close_date date,
  archive_date date,
  award_floor numeric,
  award_ceiling numeric,
  eligible_applicant_types text[] NOT NULL DEFAULT '{}'::text[],
  funding_categories text[] NOT NULL DEFAULT '{}'::text[],
  cfda_numbers text[] NOT NULL DEFAULT '{}'::text[],
  opp_status text,
  source_url text,
  raw jsonb NOT NULL DEFAULT '{}'::jsonb,
  details_fetched_at timestamptz,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT grant_opportunities_raw_source_opp_key UNIQUE (source, opportunity_id)
);

CREATE INDEX idx_gor_close_date ON public.grant_opportunities_raw (close_date);
CREATE INDEX idx_gor_details_null ON public.grant_opportunities_raw (details_fetched_at NULLS FIRST);

GRANT SELECT ON public.grant_opportunities_raw TO authenticated;
GRANT ALL ON public.grant_opportunities_raw TO service_role;
ALTER TABLE public.grant_opportunities_raw ENABLE ROW LEVEL SECURITY;
CREATE POLICY gor_select_authenticated ON public.grant_opportunities_raw FOR SELECT TO authenticated USING (true);

CREATE TABLE public.sync_jobs (
  job_name text PRIMARY KEY,
  status text NOT NULL DEFAULT 'idle',
  lease_until timestamptz,
  last_run_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  paused_reason text,
  items_synced integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.sync_jobs TO authenticated;
GRANT ALL ON public.sync_jobs TO service_role;
ALTER TABLE public.sync_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY sync_jobs_select_authenticated ON public.sync_jobs FOR SELECT TO authenticated USING (true);

CREATE TRIGGER trg_sync_jobs_updated BEFORE UPDATE ON public.sync_jobs FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

INSERT INTO public.sync_jobs (job_name) VALUES ('grants-gov-sync');

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

SELECT cron.schedule(
  'grants-gov-daily-sync',
  '0 8 * * *',
  $$
  SELECT net.http_post(
    url := 'https://cespjhumhcutpqhnkbmk.supabase.co/functions/v1/grants-gov-sync',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"trigger":"cron"}'::jsonb
  );
  $$
);