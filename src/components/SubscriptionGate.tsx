import { Loader2 } from "lucide-react";
import { useSubscription } from "@/hooks/useSubscription";
import { usePlatformAdmin } from "@/hooks/usePlatformAdmin";
import Subscribe from "@/pages/Subscribe";

/**
 * Paid-only model: no feature access until the account's subscription is
 * active. Status is set by GoHighLevel through the billing webhook.
 * Internal team members bypass the gate.
 */
export function SubscriptionGate({ children }: { children: React.ReactNode }) {
  const { active, loading } = useSubscription();
  const { isAdmin, loading: adminLoading, refresh: refreshAdmin } = usePlatformAdmin();

  if (loading || adminLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }
  if (!active && !isAdmin) return <Subscribe onRefreshAccess={refreshAdmin} />;
  return <>{children}</>;
}
