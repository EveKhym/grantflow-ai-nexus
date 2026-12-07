import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

export type AccessVia = "own" | "team" | "platform_admin" | null;

export type SubscriptionState = {
  planTier: string;
  status: string;
  /** True when the user may use the app: own plan, a paid company they belong to, or internal staff. */
  active: boolean;
  via: AccessVia;
  loading: boolean;
  refresh: () => Promise<void>;
};

/**
 * Effective access comes from the `my_access` database function. Billing state
 * is written only by the billing webhook; the server (RLS + edge functions)
 * enforces it — this hook only drives the UI.
 */
export function useSubscription(): SubscriptionState {
  const { user } = useAuth();
  const [state, setState] = useState<Omit<SubscriptionState, "loading" | "refresh">>({
    planTier: "none", status: "inactive", active: false, via: null,
  });
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    setLoading(true);
    const { data, error } = await supabase.rpc("my_access");
    let row = Array.isArray(data) ? data[0] : null;
    if (error) {
      // Fallback for the window between a frontend deploy and the migration
      // that adds my_access(): read the user's own profile as before.
      const { data: p } = await supabase
        .from("profiles").select("plan_tier, subscription_status").eq("id", user.id).maybeSingle();
      const st = p?.subscription_status ?? "inactive";
      row = {
        plan_tier: p?.plan_tier ?? "none", subscription_status: st,
        active: ["active", "trialing", "past_due"].includes(st), via: null, is_platform_admin: false,
      };
    }
    setState({
      planTier: row?.plan_tier ?? "none",
      status: row?.subscription_status ?? "inactive",
      active: Boolean(row?.active),
      via: (row?.via as AccessVia) ?? null,
    });
    setLoading(false);
  }, [user]);

  useEffect(() => { refresh(); }, [refresh]);

  return { ...state, loading, refresh };
}
