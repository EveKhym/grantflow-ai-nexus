CREATE OR REPLACE FUNCTION public.mark_opportunity_stale()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.extraction_status = 'done' AND (
       NEW.title IS DISTINCT FROM OLD.title OR
       NEW.description IS DISTINCT FROM OLD.description OR
       NEW.close_date IS DISTINCT FROM OLD.close_date OR
       NEW.opp_status IS DISTINCT FROM OLD.opp_status
     ) AND NEW.extracted_at IS NOT DISTINCT FROM OLD.extracted_at THEN
    NEW.extraction_status := 'stale';
    NEW.extraction_attempts := 0;
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_gor_mark_stale
BEFORE UPDATE ON public.grant_opportunities_raw
FOR EACH ROW EXECUTE FUNCTION public.mark_opportunity_stale();

CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;