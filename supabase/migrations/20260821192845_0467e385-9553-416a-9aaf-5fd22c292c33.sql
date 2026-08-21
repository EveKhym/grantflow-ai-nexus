
-- 1) Human approval gate for submission
ALTER TABLE public.grants
  ADD COLUMN IF NOT EXISTS submitted_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz;

CREATE OR REPLACE FUNCTION public.enforce_submission_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.app_role;
BEGIN
  IF NEW.stage = 'submitted' AND OLD.stage IS DISTINCT FROM 'submitted' THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'Only a signed-in Owner, Admin or Grant Manager can submit a grant';
    END IF;
    r := public.company_role(NEW.company_id, auth.uid());
    IF r IS NULL OR r NOT IN ('owner','admin','grant_manager') THEN
      RAISE EXCEPTION 'Your role cannot move a grant to Submitted. Ask an Owner, Admin or Grant Manager.';
    END IF;
    IF OLD.stage <> 'ready_for_review' THEN
      RAISE EXCEPTION 'A grant must pass through Ready for Review before it can be Submitted';
    END IF;
    NEW.submitted_by := auth.uid();
    NEW.submitted_at := now();
    IF NEW.submission_date IS NULL THEN
      NEW.submission_date := current_date;
    END IF;
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_grants_submission_gate ON public.grants;
CREATE TRIGGER trg_grants_submission_gate
BEFORE UPDATE ON public.grants
FOR EACH ROW EXECUTE FUNCTION public.enforce_submission_gate();

-- 2) Deadline notification de-duplication log
CREATE TABLE IF NOT EXISTS public.notification_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  recipient_email text NOT NULL,
  days_out integer NOT NULL,
  channel text NOT NULL DEFAULT 'email',
  status text NOT NULL DEFAULT 'sent',
  error text,
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_type, entity_id, recipient_email, days_out, channel)
);

GRANT SELECT ON public.notification_log TO authenticated;
GRANT ALL ON public.notification_log TO service_role;
ALTER TABLE public.notification_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notif_select_member ON public.notification_log;
CREATE POLICY notif_select_member ON public.notification_log
  FOR SELECT TO authenticated
  USING (company_id IS NOT NULL AND public.is_company_member(company_id, auth.uid()));

INSERT INTO public.sync_jobs (job_name) VALUES ('deadline-alerts')
ON CONFLICT (job_name) DO NOTHING;

SELECT cron.unschedule('deadline-alerts-daily') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'deadline-alerts-daily');
SELECT cron.schedule(
  'deadline-alerts-daily',
  '0 13 * * *',
  $$
  SELECT net.http_post(
    url := 'https://cespjhumhcutpqhnkbmk.supabase.co/functions/v1/deadline-alerts',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"trigger":"cron"}'::jsonb
  );
  $$
);

-- 3) Curated lead ingestion support
ALTER TABLE public.grant_opportunities_raw
  ADD COLUMN IF NOT EXISTS submitted_by_source text;
