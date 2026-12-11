import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import type { BillingOverview, Interval } from "@/lib/billing";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Check, RefreshCw, ShieldCheck } from "lucide-react";
import { PLANS } from "@/lib/plans";
import { tierChip } from "@/lib/statusStyles";
import { useAuth } from "@/contexts/AuthContext";
import { useSubscription } from "@/hooks/useSubscription";
import { ThemeToggle } from "@/components/ThemeToggle";
import { BRAND } from "@/lib/brand";
import { CheckoutButton } from "@/components/PlanLink";

/** Plans and checkout (Stripe). Shown when an account has no active plan, and at /plans to change plan. */
export default function Subscribe() {
  const { user, signOut } = useAuth();
  const { status, active, loading, refresh } = useSubscription();
  const [params] = useSearchParams();
  const [interval, setInterval] = useState<Interval>(params.get("interval") === "year" ? "year" : "month");
  const [billing, setBilling] = useState<BillingOverview | null>(null);
  const loadBilling = async () => { const { data } = await supabase.rpc("my_billing"); setBilling((data as unknown as BillingOverview) ?? null); };
  useEffect(() => { loadBilling(); }, []);
  const sub = billing?.subscription;
  const currentPlan = sub && ["active", "trialing", "past_due"].includes(sub.status) ? sub.plan_tier : null;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border/70">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <Link to="/" className="flex items-center gap-2">
            <span className="gradient-brand flex h-8 w-8 items-center justify-center rounded-lg">
              <ShieldCheck className="h-4 w-4 text-primary-foreground" />
            </span>
            <span className="font-display text-lg">{BRAND.product}</span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button variant="ghost" size="sm" onClick={signOut}>Sign out</Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 py-14">
        <div className="text-center">
          <Badge variant="outline" className="mb-3">{active ? "Plans" : "Subscription required"}</Badge>
          <h1 className="font-display text-3xl sm:text-4xl">{active ? "Change your plan" : `Choose your plan to activate ${BRAND.shortName}`}</h1>
          <p className="mx-auto mt-3 max-w-2xl text-muted-foreground">
            Every plan is paid from day one — there's no free tier or trial. Pay securely with Stripe; your workspace
            unlocks as soon as Stripe confirms the payment. Switching plans is prorated.
          </p>
          {params.get("billing") === "canceled" && <p className="mt-3 text-sm text-amber-700 dark:text-amber-400">Checkout was canceled. Nothing was charged.</p>}
          <div className="mt-6 inline-flex rounded-lg border p-1" role="group" aria-label="Billing period">
            {(["month", "year"] as Interval[]).map((i) => (
              <Button key={i} size="sm" variant={interval === i ? "default" : "ghost"} onClick={() => setInterval(i)} aria-pressed={interval === i}>
                {i === "month" ? "Monthly" : "Annual (2 months free)"}
              </Button>
            ))}
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Signed in as {user?.email} · current status: <span className="font-medium">{status}</span>
          </p>
        </div>

        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          {PLANS.map(p => (
            <Card key={p.id} className={`flex flex-col p-7 ${p.highlighted ? "border-primary shadow-brand" : "border-border/70"}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${tierChip(p.id)}`}>{p.name}</span>
                {p.highlighted && <span className="gradient-brand rounded-full px-2.5 py-1 text-xs font-semibold text-primary-foreground">Most popular</span>}
              </div>
              <div className="mt-5 flex items-baseline gap-1">
                <span className="font-display text-4xl">{interval === "year" ? p.annual : p.monthly}</span>
                <span className="text-sm text-muted-foreground">/{interval === "year" ? "year" : "month"}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{interval === "year" ? `or ${p.monthly}/month` : `or ${p.annual}/year`}</p>
              <ul className="mt-6 flex-1 space-y-2.5 text-sm">
                {p.features.map(f => (
                  <li key={f} className="flex gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span className="text-muted-foreground">{f}</span>
                  </li>
                ))}
              </ul>
              <CheckoutButton plan={p} highlighted={p.highlighted} className="mt-7" interval={interval}
                current={currentPlan === p.id && sub?.interval === interval} onChanged={() => { loadBilling(); refresh(); }} />
            </Card>
          ))}
        </div>

        <div className="mt-10 flex flex-col items-center gap-3">
          <Button variant="outline" onClick={refresh} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            I've paid — refresh my access
          </Button>
          <p className="max-w-xl text-center text-xs text-muted-foreground">
            Payments are processed by Stripe; Synara never sees your card. Activation can take a moment after payment;
            refresh here or sign back in.{BRAND.supportEmail && <> Questions? <a className="underline" href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a></>}
          </p>
        </div>
      </main>
    </div>
  );
}
