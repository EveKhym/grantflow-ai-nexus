import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

/** True when the signed-in user is on the internal GrantFlow team (platform_admins). */
export function usePlatformAdmin() {
  const { user } = useAuth();
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!user) { setIsAdmin(false); setLoading(false); return; }
      const { data } = await supabase
        .from("platform_admins")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (!cancelled) { setIsAdmin(!!data); setLoading(false); }
    };
    run();
    return () => { cancelled = true; };
  }, [user?.id]);

  return { isAdmin, loading };
}
