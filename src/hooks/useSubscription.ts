import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

export type SubscriptionState = {
  planTier: string;
  status: string;
  active: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
};

/**
 * Subscription state comes from GoHighLevel via the billing webhook and is
 * mirrored on the user's profile. The app never writes it.
 */
export function useSubscription(): SubscriptionState {
  const { user } = useAuth();
  const [planTier, setPlanTier] = useState("none");
  const [status, setStatus] = useState("inactive");
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    setLoading(true);
    const { data } = await supabase
      .from("profiles")
      .select("plan_tier, subscription_status")
      .eq("id", user.id)
      .maybeSingle();
    setPlanTier(data?.plan_tier ?? "none");
    setStatus(data?.subscription_status ?? "inactive");
    setLoading(false);
  }, [user?.id]);

  useEffect(() => { refresh(); }, [refresh]);

  return { planTier, status, active: status === "active", loading, refresh };
}
