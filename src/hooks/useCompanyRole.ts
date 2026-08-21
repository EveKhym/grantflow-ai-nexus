import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

export type CompanyRole = "owner" | "admin" | "grant_manager" | "grant_writer" | "reviewer" | "viewer" | null;

/** Roles allowed to move a grant from Ready for Review into Submitted. */
export const SUBMIT_ROLES: CompanyRole[] = ["owner", "admin", "grant_manager"];

export function useCompanyRole(companyId?: string | null) {
  const { user } = useAuth();
  const [role, setRole] = useState<CompanyRole>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!companyId || !user) { setRole(null); setLoading(false); return; }
      setLoading(true);
      const { data: company } = await supabase.from("companies").select("owner_id").eq("id", companyId).maybeSingle();
      if (company?.owner_id === user.id) {
        if (!cancelled) { setRole("owner"); setLoading(false); }
        return;
      }
      const { data: member } = await supabase
        .from("company_members")
        .select("role")
        .eq("company_id", companyId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (!cancelled) { setRole((member?.role as CompanyRole) ?? null); setLoading(false); }
    };
    run();
    return () => { cancelled = true; };
  }, [companyId, user?.id]);

  return { role, loading, canSubmit: SUBMIT_ROLES.includes(role) };
}
