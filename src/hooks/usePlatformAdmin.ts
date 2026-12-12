import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

/** True when the signed-in user is on the internal GrantFlow team (platform_admins). */
export function usePlatformAdmin() {
  const { user } = useAuth();
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async (showLoading = true) => {
    if (!user) { setIsAdmin(false); setLoading(false); return; }
    if (showLoading) setLoading(true);
    const { data } = await supabase
      .from("platform_admins")
      .select("user_id")
      .eq("user_id", user.id)
      .maybeSingle();
    setIsAdmin(!!data);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    void refresh();
    const handleFocus = () => { void refresh(false); };
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [refresh]);

  return { isAdmin, loading, refresh };
}
