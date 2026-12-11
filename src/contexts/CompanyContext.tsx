import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./AuthContext";

export type Company = {
  id: string;
  owner_id: string;
  name: string;
  entity_type: string;
  ein: string | null;
  website: string | null;
  address: string | null;
  contact_email: string | null;
  phone: string | null;
  founder_name: string | null;
  mission: string | null;
  programs: string | null;
  target_population: string | null;
  funding_needs: string | null;
  focus_categories: string[] | null;
  niche: string | null;
  auto_import_enabled: boolean;
  auto_import_min_score: number;
  profile_kind?: string;
  profile_data: unknown;
  created_at: string;
};

type CompanyCtx = {
  companies: Company[];
  activeCompany: Company | null;
  setActiveCompanyId: (id: string | null) => void;
  refresh: () => Promise<void>;
  loading: boolean;
};

const Ctx = createContext<CompanyCtx>({
  companies: [],
  activeCompany: null,
  setActiveCompanyId: () => {},
  refresh: async () => {},
  loading: true,
});

export const CompanyProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [activeId, setActiveId] = useState<string | null>(() => localStorage.getItem("gf_active_company"));
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!user) { setCompanies([]); setLoading(false); return; }
    setLoading(true);
    const { data, error } = await supabase
      .from("companies")
      .select("*")
      .order("created_at", { ascending: false });
    if (!error && data) setCompanies(data as Company[]);
    setLoading(false);
  }, [user]);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    if (!activeId && companies.length > 0) {
      setActiveId(companies[0].id);
      localStorage.setItem("gf_active_company", companies[0].id);
    }
    if (activeId && companies.length > 0 && !companies.find(c => c.id === activeId)) {
      setActiveId(companies[0].id);
      localStorage.setItem("gf_active_company", companies[0].id);
    }
  }, [companies, activeId]);

  const setActiveCompanyId = (id: string | null) => {
    setActiveId(id);
    if (id) localStorage.setItem("gf_active_company", id);
    else localStorage.removeItem("gf_active_company");
  };

  const activeCompany = companies.find(c => c.id === activeId) ?? null;

  return (
    <Ctx.Provider value={{ companies, activeCompany, setActiveCompanyId, refresh, loading }}>
      {children}
    </Ctx.Provider>
  );
};

export const useCompanies = () => useContext(Ctx);
