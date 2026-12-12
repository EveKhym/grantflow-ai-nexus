import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ArrowUpRight, Check, RefreshCw, ShieldCheck } from "lucide-react";
import { PLANS } from "@/lib/plans";
import { tierChip } from "@/lib/statusStyles";
import { useAuth } from "@/contexts/AuthContext";
import { useSubscription } from "@/hooks/useSubscription";
import { ThemeToggle } from "@/components/ThemeToggle";

/** Shown when an account has no active subscription. Checkout is hosted by GoHighLevel. */
export default function Subscribe({ onRefreshAccess }: { onRefreshAccess?: () => Promise<void> }) {
  const { user, signOut } = useAuth();
  const { status, loading, refresh } = useSubscription();

  const refreshAccess = async () => {
    await Promise.all([refresh(), onRefreshAccess?.()]);
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border/70">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <Link to="/" className="flex items-center gap-2">
            <span className="gradient-brand flex h-8 w-8 items-center justify-center rounded-lg">
              <ShieldCheck className="h-4 w-4 text-primary-foreground" />
            </span>
            <span className="font-display text-lg">GrantFlow OS</span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button variant="ghost" size="sm" onClick={signOut}>Sign out</Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 py-14">
        <div className="text-center">
          <Badge variant="outline" className="mb-3">Subscription required</Badge>
          <h1 className="font-display text-3xl sm:text-4xl">Choose your plan to activate GrantFlow OS</h1>
          <p className="mx-auto mt-3 max-w-2xl text-muted-foreground">
            Every plan is paid from day one — there's no free tier or trial. Complete checkout with the
            plan that fits your organization and your workspace unlocks automatically.
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Signed in as {user?.email} · current status: <span className="font-medium">{status}</span>
          </p>
        </div>

        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          {PLANS.map(p => (
            <Card key={p.id} className={`flex flex-col p-7 ${p.highlighted ? "border-primary shadow-brand" : "border-border/70"}`}>
              <span className={`self-start rounded-full border px-2.5 py-1 text-xs font-medium ${tierChip(p.id)}`}>{p.name}</span>
              <div className="mt-5 flex items-baseline gap-1">
                <span className="font-display text-4xl">{p.monthly}</span>
                <span className="text-sm text-muted-foreground">/month</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">or {p.annual}/year</p>
              <ul className="mt-6 flex-1 space-y-2.5 text-sm">
                {p.features.map(f => (
                  <li key={f} className="flex gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span className="text-muted-foreground">{f}</span>
                  </li>
                ))}
              </ul>
              <Button asChild className={`mt-7 ${p.highlighted ? "gradient-brand text-primary-foreground hover:opacity-90" : ""}`} variant={p.highlighted ? "default" : "outline"}>
                <a href={p.checkoutUrl} target="_blank" rel="noopener noreferrer">
                  Subscribe to {p.name} <ArrowUpRight className="ml-1.5 h-4 w-4" />
                </a>
              </Button>
            </Card>
          ))}
        </div>

        <div className="mt-10 flex flex-col items-center gap-3">
          <Button variant="outline" onClick={refreshAccess} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh my access
          </Button>
          <p className="max-w-xl text-center text-xs text-muted-foreground">
            Checkout is handled by our billing partner. Activation can take a moment after payment; refresh
            here or sign back in. Questions? <a className="underline" href="mailto:support@grantflowos.com">support@grantflowos.com</a>
          </p>
        </div>
      </main>
    </div>
  );
}
