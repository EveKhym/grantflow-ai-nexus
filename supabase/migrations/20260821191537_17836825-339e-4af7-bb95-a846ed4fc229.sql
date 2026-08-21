ALTER TABLE public.grant_opportunities_raw
  ADD COLUMN extracted_funder text,
  ADD COLUMN eligibility_categories text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN summary text,
  ADD COLUMN extraction_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN extraction_error text,
  ADD COLUMN extraction_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN extracted_at timestamptz,
  ADD COLUMN content_hash text;

CREATE INDEX idx_gor_extraction_status ON public.grant_opportunities_raw (extraction_status, fetched_at);

INSERT INTO public.sync_jobs (job_name) VALUES ('grants-extract')
ON CONFLICT (job_name) DO NOTHING;

SELECT cron.schedule(
  'grants-extract-worker',
  '*/5 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://cespjhumhcutpqhnkbmk.supabase.co/functions/v1/grants-extract',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"trigger":"cron"}'::jsonb
  );
  $$
);