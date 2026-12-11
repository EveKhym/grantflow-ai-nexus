-- Subscribers with an active status but a plan name from before Stripe keep access (as Individual); inactive ones don't.
SET client_min_messages = warning;
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-000000140a01', 'legacy-pro@example.com', now()),
  ('00000000-0000-0000-0000-000000140a02', 'legacy-none@example.com', now()),
  ('00000000-0000-0000-0000-000000140a03', 'lapsed@example.com', now()),
  ('00000000-0000-0000-0000-000000140a04', 'team@example.com', now());
UPDATE public.profiles SET plan_tier = 'pro', subscription_status = 'active' WHERE id = '00000000-0000-0000-0000-000000140a01';
UPDATE public.profiles SET plan_tier = 'none', subscription_status = 'trialing' WHERE id = '00000000-0000-0000-0000-000000140a02';
UPDATE public.profiles SET plan_tier = 'pro', subscription_status = 'canceled' WHERE id = '00000000-0000-0000-0000-000000140a03';
UPDATE public.profiles SET plan_tier = 'team', subscription_status = 'active' WHERE id = '00000000-0000-0000-0000-000000140a04';

SELECT tests.assert(app_private.effective_plan('00000000-0000-0000-0000-000000140a01') = 'individual', 'active legacy plan name counts as individual');
SELECT tests.assert(app_private.effective_plan('00000000-0000-0000-0000-000000140a02') = 'individual', 'trialing with no plan name counts as individual');
SELECT tests.assert(app_private.effective_plan('00000000-0000-0000-0000-000000140a03') IS NULL, 'canceled legacy subscriber has no access');
SELECT tests.assert(app_private.effective_plan('00000000-0000-0000-0000-000000140a04') = 'team', 'known plans unchanged');
SELECT tests.assert(app_private.user_has_active_subscription('00000000-0000-0000-0000-000000140a01'), 'legacy subscriber still has access');
SELECT tests.assert(app_private.plan_limit('00000000-0000-0000-0000-000000140a01', 'storage_mb') > 0, 'legacy subscriber gets storage');
