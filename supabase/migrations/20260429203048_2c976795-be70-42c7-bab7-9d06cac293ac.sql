-- =========================
-- ENUMS
-- =========================
CREATE TYPE public.app_role AS ENUM ('owner','admin','grant_manager','grant_writer','reviewer','viewer');
CREATE TYPE public.entity_type AS ENUM ('for_profit','nonprofit','foundation','llc','corporation','other');
CREATE TYPE public.doc_category AS ENUM (
  'grant_proposal','ein','business_license','501c3','financial_statement','budget',
  'program_description','founder_bio','impact_report','insurance','certification','contract','other'
);
CREATE TYPE public.doc_access AS ENUM ('owner_only','admin_only','grant_writer','team_view','no_access');
CREATE TYPE public.grant_stage AS ENUM (
  'new','reviewing','preparing_documents','drafting_application','ready_for_review',
  'submitted','follow_up_needed','approved','rejected','archived'
);
CREATE TYPE public.task_priority AS ENUM ('low','medium','high','urgent');
CREATE TYPE public.task_status AS ENUM ('todo','in_progress','done','blocked');

-- =========================
-- PROFILES
-- =========================
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  display_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "profiles_select_own" ON public.profiles FOR SELECT TO authenticated USING (auth.uid() = id);
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id);
CREATE POLICY "profiles_insert_own" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email,'@',1)));
  RETURN NEW;
END; $$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- =========================
-- COMPANIES
-- =========================
CREATE TABLE public.companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  entity_type public.entity_type NOT NULL DEFAULT 'llc',
  ein TEXT,
  website TEXT,
  address TEXT,
  contact_email TEXT,
  phone TEXT,
  founder_name TEXT,
  mission TEXT,
  programs TEXT,
  target_population TEXT,
  funding_needs TEXT,
  focus_categories TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;

-- =========================
-- COMPANY MEMBERS (roles per company)
-- =========================
CREATE TABLE public.company_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL DEFAULT 'viewer',
  invited_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(company_id, user_id)
);
ALTER TABLE public.company_members ENABLE ROW LEVEL SECURITY;

-- Security definer helper functions to avoid recursive RLS
CREATE OR REPLACE FUNCTION public.is_company_member(_company_id UUID, _user_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.companies WHERE id = _company_id AND owner_id = _user_id
    UNION
    SELECT 1 FROM public.company_members WHERE company_id = _company_id AND user_id = _user_id
  );
$$;

CREATE OR REPLACE FUNCTION public.company_role(_company_id UUID, _user_id UUID)
RETURNS public.app_role LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.companies WHERE id = _company_id AND owner_id = _user_id)
      THEN 'owner'::public.app_role
    ELSE (SELECT role FROM public.company_members WHERE company_id = _company_id AND user_id = _user_id LIMIT 1)
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_company_admin(_company_id UUID, _user_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.company_role(_company_id, _user_id) IN ('owner','admin');
$$;

-- Companies policies
CREATE POLICY "companies_select_member" ON public.companies FOR SELECT TO authenticated
  USING (public.is_company_member(id, auth.uid()));
CREATE POLICY "companies_insert_owner" ON public.companies FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "companies_update_admin" ON public.companies FOR UPDATE TO authenticated
  USING (public.is_company_admin(id, auth.uid()));
CREATE POLICY "companies_delete_owner" ON public.companies FOR DELETE TO authenticated
  USING (auth.uid() = owner_id);

-- Company members policies
CREATE POLICY "members_select_member" ON public.company_members FOR SELECT TO authenticated
  USING (public.is_company_member(company_id, auth.uid()));
CREATE POLICY "members_insert_admin" ON public.company_members FOR INSERT TO authenticated
  WITH CHECK (public.is_company_admin(company_id, auth.uid()));
CREATE POLICY "members_update_admin" ON public.company_members FOR UPDATE TO authenticated
  USING (public.is_company_admin(company_id, auth.uid()));
CREATE POLICY "members_delete_admin" ON public.company_members FOR DELETE TO authenticated
  USING (public.is_company_admin(company_id, auth.uid()));

-- =========================
-- DOCUMENTS
-- =========================
CREATE TABLE public.documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES auth.users(id),
  file_name TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  file_size BIGINT,
  mime_type TEXT,
  category public.doc_category NOT NULL DEFAULT 'other',
  access_level public.doc_access NOT NULL DEFAULT 'team_view',
  is_locked BOOLEAN NOT NULL DEFAULT false,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;

-- Permission helper for documents
CREATE OR REPLACE FUNCTION public.can_access_document(_doc_id UUID, _user_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d RECORD;
  r public.app_role;
BEGIN
  SELECT * INTO d FROM public.documents WHERE id = _doc_id;
  IF d IS NULL THEN RETURN false; END IF;
  r := public.company_role(d.company_id, _user_id);
  IF r IS NULL THEN RETURN false; END IF;
  IF d.access_level = 'no_access' AND r <> 'owner' THEN RETURN false; END IF;
  IF d.access_level = 'owner_only' AND r <> 'owner' THEN RETURN false; END IF;
  IF d.access_level = 'admin_only' AND r NOT IN ('owner','admin') THEN RETURN false; END IF;
  IF d.access_level = 'grant_writer' AND r NOT IN ('owner','admin','grant_manager','grant_writer') THEN RETURN false; END IF;
  -- team_view: any company member
  RETURN true;
END; $$;

CREATE POLICY "docs_select_permitted" ON public.documents FOR SELECT TO authenticated
  USING (public.can_access_document(id, auth.uid()));
CREATE POLICY "docs_insert_member" ON public.documents FOR INSERT TO authenticated
  WITH CHECK (public.is_company_member(company_id, auth.uid()) AND uploaded_by = auth.uid());
CREATE POLICY "docs_update_admin" ON public.documents FOR UPDATE TO authenticated
  USING (public.is_company_admin(company_id, auth.uid()));
CREATE POLICY "docs_delete_admin" ON public.documents FOR DELETE TO authenticated
  USING (public.is_company_admin(company_id, auth.uid()));

-- =========================
-- GRANTS
-- =========================
CREATE TABLE public.grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  name TEXT NOT NULL,
  funder TEXT,
  amount NUMERIC,
  deadline DATE,
  eligibility TEXT,
  focus_area TEXT,
  application_url TEXT,
  description TEXT,
  stage public.grant_stage NOT NULL DEFAULT 'new',
  assigned_to UUID REFERENCES auth.users(id),
  fit_score INT,
  fit_label TEXT,
  fit_explanation TEXT,
  submission_date DATE,
  follow_up_date DATE,
  award_amount NUMERIC,
  decision_notes TEXT,
  notes TEXT,
  draft_content JSONB DEFAULT '{}'::jsonb,
  required_documents TEXT[] DEFAULT '{}',
  tags TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.grants ENABLE ROW LEVEL SECURITY;

CREATE POLICY "grants_select_member" ON public.grants FOR SELECT TO authenticated
  USING (public.is_company_member(company_id, auth.uid()));
CREATE POLICY "grants_insert_member" ON public.grants FOR INSERT TO authenticated
  WITH CHECK (public.is_company_member(company_id, auth.uid()) AND created_by = auth.uid());
CREATE POLICY "grants_update_member" ON public.grants FOR UPDATE TO authenticated
  USING (public.is_company_member(company_id, auth.uid()));
CREATE POLICY "grants_delete_admin" ON public.grants FOR DELETE TO authenticated
  USING (public.is_company_admin(company_id, auth.uid()));

-- =========================
-- TASKS
-- =========================
CREATE TABLE public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  grant_id UUID REFERENCES public.grants(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  assigned_to UUID REFERENCES auth.users(id),
  title TEXT NOT NULL,
  description TEXT,
  due_date DATE,
  priority public.task_priority NOT NULL DEFAULT 'medium',
  status public.task_status NOT NULL DEFAULT 'todo',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tasks_select_member" ON public.tasks FOR SELECT TO authenticated
  USING (public.is_company_member(company_id, auth.uid()));
CREATE POLICY "tasks_insert_member" ON public.tasks FOR INSERT TO authenticated
  WITH CHECK (public.is_company_member(company_id, auth.uid()) AND created_by = auth.uid());
CREATE POLICY "tasks_update_member" ON public.tasks FOR UPDATE TO authenticated
  USING (public.is_company_member(company_id, auth.uid()));
CREATE POLICY "tasks_delete_admin" ON public.tasks FOR DELETE TO authenticated
  USING (public.is_company_admin(company_id, auth.uid()));

-- =========================
-- ACTIVITY LOG
-- =========================
CREATE TABLE public.activity_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES auth.users(id),
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id UUID,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "activity_select_member" ON public.activity_log FOR SELECT TO authenticated
  USING (public.is_company_member(company_id, auth.uid()));
CREATE POLICY "activity_insert_member" ON public.activity_log FOR INSERT TO authenticated
  WITH CHECK (public.is_company_member(company_id, auth.uid()) AND actor_id = auth.uid());

-- =========================
-- updated_at triggers
-- =========================
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

CREATE TRIGGER trg_companies_updated BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER trg_grants_updated BEFORE UPDATE ON public.grants
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER trg_tasks_updated BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- =========================
-- STORAGE BUCKET for vault
-- =========================
INSERT INTO storage.buckets (id, name, public) VALUES ('vault', 'vault', false)
  ON CONFLICT (id) DO NOTHING;

-- Storage policies: file path is "<company_id>/<doc_id>/<filename>"
CREATE POLICY "vault_select" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'vault'
    AND public.is_company_member(((storage.foldername(name))[1])::uuid, auth.uid())
  );

CREATE POLICY "vault_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'vault'
    AND public.is_company_member(((storage.foldername(name))[1])::uuid, auth.uid())
  );

CREATE POLICY "vault_update" ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'vault'
    AND public.is_company_admin(((storage.foldername(name))[1])::uuid, auth.uid())
  );

CREATE POLICY "vault_delete" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'vault'
    AND public.is_company_admin(((storage.foldername(name))[1])::uuid, auth.uid())
  );

-- Helpful indexes
CREATE INDEX idx_companies_owner ON public.companies(owner_id);
CREATE INDEX idx_members_company ON public.company_members(company_id);
CREATE INDEX idx_members_user ON public.company_members(user_id);
CREATE INDEX idx_documents_company ON public.documents(company_id);
CREATE INDEX idx_grants_company ON public.grants(company_id);
CREATE INDEX idx_grants_stage ON public.grants(stage);
CREATE INDEX idx_grants_deadline ON public.grants(deadline);
CREATE INDEX idx_tasks_company ON public.tasks(company_id);
CREATE INDEX idx_tasks_grant ON public.tasks(grant_id);
CREATE INDEX idx_tasks_assigned ON public.tasks(assigned_to);
CREATE INDEX idx_activity_company ON public.activity_log(company_id);