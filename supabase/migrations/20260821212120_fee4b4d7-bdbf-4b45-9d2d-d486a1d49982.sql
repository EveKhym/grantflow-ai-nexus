CREATE TABLE IF NOT EXISTS public.pending_subscriptions (
  email text PRIMARY KEY,
  plan_tier text NOT NULL DEFAULT 'none',
  subscription_status text NOT NULL DEFAULT 'inactive',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.pending_subscriptions TO service_role;
ALTER TABLE public.pending_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.apply_pending_subscription()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE p record;
BEGIN
  SELECT * INTO p FROM public.pending_subscriptions
   WHERE lower(email) = lower(coalesce(NEW.email, ''));
  IF FOUND THEN
    NEW.plan_tier := p.plan_tier;
    NEW.subscription_status := p.subscription_status;
    NEW.subscription_updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_apply_pending_sub ON public.profiles;
CREATE TRIGGER trg_profiles_apply_pending_sub
BEFORE INSERT ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.apply_pending_subscription();

REVOKE ALL ON FUNCTION public.apply_pending_subscription() FROM PUBLIC, anon, authenticated;