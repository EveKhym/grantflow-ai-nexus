-- Founder testing (§9.6): the five founder test organizations, profiled from FOUNDER_TEST_PROFILES.md (founder-stated
-- services and website facts; applicant types assumed from the legal form and still to be confirmed in C7), matched against
-- the live-loaded catalog by the same daily job that runs in production. Run after live data is loaded:
--   AFTER_LOAD="psql -X -f scripts/founder-matching-check.sql" scripts/live-catalog-check.sh
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000f0001', 'founder-test@example.invalid', now())
ON CONFLICT DO NOTHING;
UPDATE public.profiles SET plan_tier = 'agency', subscription_status = 'active' WHERE id = '00000000-0000-0000-0000-0000000f0001';
INSERT INTO public.companies (id, owner_id, name, website, profile_kind) VALUES
  ('f0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000f0001', 'Sweet Home Private Care LLC', 'https://www.sweetprivatecare.org', 'organization'),
  ('f0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000f0001', 'Pathways of Hope Foundation', 'https://www.pathwaysofhope.life', 'organization'),
  ('f0000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000f0001', 'SynthBridge AI & Consulting', 'https://www.synthbridgeai.com', 'organization'),
  ('f0000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000f0001', 'CelluRae Health LLC', 'https://www.cellurae.com', 'organization'),
  ('f0000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000f0001', 'QUAINT MANAGEMENT & Staffing', 'https://www.quaintmanagement.com', 'organization')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.applicant_profiles (company_id, applicant_types, hq_state, hq_county_fips, states_served, counties_served, naics_codes, psc_codes,
  services_summary, focus_areas, populations_served, field_provenance, needs_confirmation) VALUES
 ('f0000000-0000-0000-0000-000000000001', '{small_business,for_profit}', 'WA', '53033', '{WA}', '{53033,53053,53061}', '{624120}', '{R401}',
  'Non-medical home care: personal care, activities of daily living, companionship, meal preparation, light housekeeping, mobility assistance, respite care, dementia and Alzheimer''s care, live-in care, hospital-to-home transition support, family caregiver relief',
  '{home care,caregiving,aging in place,dementia care}', '{seniors,older adults,people with disabilities,veterans}',
  '{"services_summary":{"source":"founder","confirmed":true}}', '{ein,uei,state_business_registration,licenses,ownership}'),
 ('f0000000-0000-0000-0000-000000000002', '{nonprofit_501c3}', 'WA', '53033', '{WA}', '{53033,53053}', '{624120,624310}', '{Q402}',
  'Caregiver training and healthcare workforce development, CNA career pathways, job readiness, digital and AI literacy training, transitional and supportive housing for veterans, women and young adults, adult day and community programs, family caregiver support',
  '{workforce development,job training,housing,homelessness,veterans,aging,disability}', '{veterans,seniors,people with disabilities,women,single mothers,young adults,family caregivers}',
  '{"services_summary":{"source":"founder","confirmed":true}}', '{ein,uei,irs_501c3,state_charity_registration}'),
 ('f0000000-0000-0000-0000-000000000003', '{small_business,for_profit}', 'WA', '53033', '{WA}', '{53033}', '{323111,541613,611430}', '{R302}',
  'Branding, printing and promotional products; scrubs, uniforms and professional apparel; school and sports uniforms; marketing and brand growth; business and strategic consulting; AI, automation and digital systems; corporate training and professional development',
  '{printing,promotional products,uniforms,apparel,marketing,consulting,training}', '{schools,universities,healthcare organizations,small businesses,public agencies}',
  '{"services_summary":{"source":"website","confirmed":true}}', '{ein,uei,state_business_registration,ownership}'),
 ('f0000000-0000-0000-0000-000000000004', '{small_business,for_profit}', 'WA', '53033', '{WA}', '{53033}', '{621511}', '{Q301,Q533}',
  'Healthcare screening, specimen collection, drug and alcohol testing for workforce compliance, diagnostic collection, wellness screening',
  '{occupational health,screening,drug testing,wellness}', '{employers,workers}',
  '{"services_summary":{"source":"founder","confirmed":true}}', '{ein,uei,licenses,active_vs_planned_services,website}'),
 ('f0000000-0000-0000-0000-000000000005', '{small_business,for_profit}', 'WA', '53033', '{WA}', '{53033}', '{561320,561311}', '{}',
  'Temporary staffing and recruitment: caregivers, certified nursing assistants, healthcare support staff, administrative and clerical staff, customer service and call center staff',
  '{staffing,healthcare staffing,temporary staffing,recruitment}', '{healthcare facilities,government agencies,employers}',
  '{"services_summary":{"source":"founder","confirmed":true}}', '{ein,uei,licenses,insurance}')
ON CONFLICT (company_id) DO NOTHING;

SELECT app_private.run_daily_matching() \gset run_
\echo '== Daily matching job run'
SELECT status, stats FROM public.job_runs WHERE id = :'run_run_daily_matching';
\echo '== Top recommendations per founder organization (grants and contracts)'
SELECT left(c.name, 22) AS org, m.tier, m.score, o.opportunity_kind AS kind, left(o.title, 70) AS title, o.close_date,
       left(m.reasons ->> 0, 70) AS why
  FROM public.companies c
  CROSS JOIN LATERAL (SELECT * FROM public.profile_matches m WHERE m.company_id = c.id AND m.is_current
                       ORDER BY (m.tier IN ('not_eligible','no_go')), m.score DESC LIMIT 6) m
  JOIN public.funding_opportunities o ON o.id = m.opportunity_id
 WHERE c.owner_id = '00000000-0000-0000-0000-0000000f0001'
 ORDER BY c.name, (m.tier IN ('not_eligible','no_go')), m.score DESC;
\echo '== Overlap: share of each organization''s top 10 that also appears in another organization''s top 10'
WITH top AS (SELECT company_id, opportunity_id FROM (SELECT *, row_number() OVER (PARTITION BY company_id ORDER BY (tier IN ('not_eligible','no_go')), score DESC) rn
               FROM public.profile_matches WHERE is_current) x WHERE rn <= 10)
SELECT left(c.name, 28) AS org, count(*) AS top10,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM top t2 WHERE t2.opportunity_id = t.opportunity_id AND t2.company_id <> t.company_id)) AS shared
  FROM top t JOIN public.companies c ON c.id = t.company_id GROUP BY c.name ORDER BY c.name;
\echo '== Daily briefings'
SELECT left(c.name, 28) AS org, b.content -> 'counts' AS counts, jsonb_array_length(b.content -> 'ready_to_apply') AS ready,
       jsonb_array_length(b.content -> 'closing_soon') AS closing_14d, b.content -> 'registration_gaps' -> 0 ->> 'label' AS top_gap
  FROM public.daily_briefings b JOIN public.companies c ON c.id = b.company_id ORDER BY c.name;
\echo '== Eligibility of current matches (why ready-to-apply may be short)'
SELECT left(c.name, 28) AS org, m.eligibility, count(*) FROM public.profile_matches m JOIN public.companies c ON c.id = m.company_id
 WHERE m.is_current GROUP BY 1, 2 ORDER BY 1, 2;
