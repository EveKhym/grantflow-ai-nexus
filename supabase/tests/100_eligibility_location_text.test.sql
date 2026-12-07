-- The Location check never prints an empty place name: an unknown location says so, and a contract elsewhere names the state.
SET client_min_messages = warning;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('00000000-0000-0000-0000-000000100a01', 'owner100@example.com', now());
UPDATE public.profiles SET plan_tier = 'pro', subscription_status = 'active' WHERE id = '00000000-0000-0000-0000-000000100a01';
INSERT INTO public.companies (id, owner_id, name) VALUES ('10010010-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000100a01', 'Loc Test Co');
INSERT INTO public.applicant_profiles (company_id, hq_state, applicant_types, states_served)
  VALUES ('10010010-0000-0000-0000-000000000001', 'WA', '{small_business}', '{WA}');

SELECT tests.login('00000000-0000-0000-0000-000000100a01');
CREATE TEMP TABLE t100 AS
SELECT k, (SELECT c FROM jsonb_array_elements(app_private.assess_eligibility_for('10010010-0000-0000-0000-000000000001',
         jsonb_populate_record(NULL::public.funding_opportunities, base || j)) -> 'checks') c WHERE c ->> 'key' = 'geography') AS chk
  FROM (VALUES
    ('unknown', '{"id":"10010010-0000-0000-0000-0000000000f1","title":"x","category":"contract","opportunity_kind":"contract","geo_scope":"unknown","geo_states":[]}'::jsonb),
    ('elsewhere', '{"id":"10010010-0000-0000-0000-0000000000f1","title":"x","category":"contract","opportunity_kind":"contract","geo_scope":"state","geo_states":["OR"]}'::jsonb),
    ('grant_unknown', '{"id":"10010010-0000-0000-0000-0000000000f1","title":"x","category":"grant","opportunity_kind":"grant","geo_scope":"unknown","geo_states":[]}'::jsonb)) v(k, j),
  -- Real rows default every array column to '{}'.
  (SELECT jsonb_object_agg(column_name, '[]'::jsonb) AS base FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'funding_opportunities' AND data_type = 'ARRAY') b;

SELECT tests.assert((SELECT chk ->> 'status' FROM t100 WHERE k = 'unknown') = 'needs_confirmation', 'unknown location needs confirmation');
SELECT tests.assert((SELECT chk ->> 'detail' FROM t100 WHERE k = 'unknown') LIKE 'The listing doesn''t say where the work is%', 'unknown location says so');
SELECT tests.assert(NOT EXISTS (SELECT 1 FROM t100 WHERE chk ->> 'detail' ~ ' in \.|buyer in $'), 'no empty place name in any detail');
SELECT tests.assert((SELECT chk ->> 'detail' FROM t100 WHERE k = 'elsewhere') LIKE 'Work is for a buyer in OR.%', 'out-of-state contract names the state');
SELECT tests.assert((SELECT chk ->> 'status' FROM t100 WHERE k = 'elsewhere') = 'info', 'out-of-state contract is information, not a failure');
SELECT tests.assert((SELECT chk ->> 'detail' FROM t100 WHERE k = 'grant_unknown') LIKE 'The listing doesn''t say%', 'grants too');
SELECT tests.assert((SELECT count(*) FROM t100 WHERE chk IS NOT NULL) = 3, 'all three assessed for a member');
SELECT tests.logout();
