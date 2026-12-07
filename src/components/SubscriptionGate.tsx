import { Loader2 } from "lucide-react";
import { useSubscription } from "@/hooks/useSubscription";
import { usePlatformAdmin } from "@/hooks/usePlatformAdmin";
import Subscribe from "@/pages/Subscribe";

/**
 * Paid-only model: no feature access until the user has access through their
 * own subscription, a paid company they belong to, or internal staff status.
 * This is UX only — RLS and edge functions enforce the same rule server-side.
 */
export function SubscriptionGate({ children }: { children: React.ReactNode }) {
  const { active, loading } = useSubscription();
  const { isAdmin, loading: adminLoading } = usePlatformAdmin();

  if (loading || adminLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background" role="status" aria-label="Loading">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }
  if (!active && !isAdmin) return <Subscribe />;
  return <>{children}</>;
}
