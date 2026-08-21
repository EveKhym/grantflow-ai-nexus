
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS auto_import_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS auto_import_min_score integer NOT NULL DEFAULT 70;

ALTER TABLE public.grants
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS source_opportunity_id text;

CREATE UNIQUE INDEX IF NOT EXISTS grants_company_source_opp_uniq
  ON public.grants (company_id, source, source_opportunity_id)
  WHERE source_opportunity_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.opportunity_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  opportunity_row_id uuid NOT NULL REFERENCES public.grant_opportunities_raw(id) ON DELETE CASCADE,
  fit_score integer,
  fit_label text,
  match_reason text,
  promoted boolean NOT NULL DEFAULT false,
  grant_id uuid REFERENCES public.grants(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, opportunity_row_id)
);

GRANT SELECT ON public.opportunity_matches TO authenticated;
GRANT ALL ON public.opportunity_matches TO service_role;
ALTER TABLE public.opportunity_matches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS opp_matches_select_member ON public.opportunity_matches;
CREATE POLICY opp_matches_select_member ON public.opportunity_matches
  FOR SELECT TO authenticated
  USING (public.is_company_member(company_id, auth.uid()));

CREATE INDEX IF NOT EXISTS opp_matches_company_idx ON public.opportunity_matches (company_id, created_at DESC);

INSERT INTO public.sync_jobs (job_name) VALUES ('grants-automatch')
ON CONFLICT (job_name) DO NOTHING;

SELECT cron.unschedule('grants-automatch-worker') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'grants-automatch-worker');
SELECT cron.schedule(
  'grants-automatch-worker',
  '*/10 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://cespjhumhcutpqhnkbmk.supabase.co/functions/v1/grants-automatch',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"trigger":"cron"}'::jsonb
  );
  $$
);
