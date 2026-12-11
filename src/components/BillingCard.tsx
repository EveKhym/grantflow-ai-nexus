// Settings → Subscription: plan, status, renewal or end date, limits, failed-payment notice, Stripe portal.
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowUpRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useSubscription } from "@/hooks/useSubscription";
import { tierChip } from "@/lib/statusStyles";
import { limitText, openBillingPortal, STATUS_TEXT, type BillingOverview } from "@/lib/billing";

const date = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "—");

export function BillingCard() {
  const { via, refresh } = useSubscription();
  const [params] = useSearchParams();
  const [b, setB] = useState<BillingOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => { const { data } = await supabase.rpc("my_billing"); setB((data as unknown as BillingOverview) ?? null); };
  useEffect(() => { load(); }, []);
  const success = params.get("billing") === "success";
  // After Checkout, Stripe's webhook usually lands within seconds; re-read a few times.
  useEffect(() => {
    if (!success) return;
    let n = 0;
    const t = window.setInterval(() => { n += 1; load(); refresh(); if (n >= 5) window.clearInterval(t); }, 3000);
    return () => window.clearInterval(t);
  }, [success, refresh]);

  const s = b?.subscription;
  const plan = b?.effective_plan;
  const portal = async () => {
    setBusy(true);
    try { await openBillingPortal(); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't open billing"); setBusy(false); }
  };

  return (
    <Card data-testid="billing-card">
      <CardHeader>
        <CardTitle className="font-serif text-lg flex items-center gap-2">Subscription {s && !s.livemode && <Badge variant="outline" className="text-[10px]">Stripe test mode</Badge>}</CardTitle>
        <CardDescription>
          Payments, invoices and card details are handled by Stripe.{via === "team" && " You have access through an organization you belong to."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {success && <p className="text-emerald-700 dark:text-emerald-400">Thanks — your payment went through. Your plan appears here as soon as Stripe confirms it.</p>}
        {s?.status === "past_due" && (
          <div className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-amber-800 dark:text-amber-300" data-testid="payment-failed">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            <div>Your last payment failed. Stripe will retry; your access continues meanwhile. Update your card to avoid losing access.</div>
          </div>
        )}
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">Plan</span>
          <Badge variant="outline" className={tierChip(plan ?? "none")}>
            {plan === "founder" ? "Founder (unlimited)" : plan ? `${plan}${s?.interval ? ` · ${s.interval === "year" ? "annual" : "monthly"}` : ""}` : "No plan"}
          </Badge>
        </div>
        {s && (
          <>
            <div className="flex items-center justify-between"><span className="text-muted-foreground">Status</span><span>{STATUS_TEXT[s.status] ?? s.status}</span></div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{s.cancel_at_period_end ? "Ends on" : s.status === "canceled" ? "Ended" : "Renews on"}</span>
              <span>{date(s.current_period_end)}</span>
            </div>
          </>
        )}
        {b?.grant && <div className="flex items-center justify-between"><span className="text-muted-foreground">Complimentary access</span><span>{b.grant.plan_tier}{b.grant.expires_at ? ` until ${date(b.grant.expires_at)}` : ""}</span></div>}
        {b?.limits && (
          <div className="rounded-md border p-3 grid grid-cols-2 gap-1 text-xs text-muted-foreground" data-testid="plan-limits">
            <span>{limitText(b.limits.organizations, "organizations")} ({b.usage.organizations} used)</span>
            <span>{limitText(b.limits.members, "team members per organization")}</span>
            <span>{limitText(b.limits.ai_units_daily, "AI actions per organization per day")}</span>
            <span>{b.limits.storage_mb === null ? "Unlimited storage" : `${(b.limits.storage_mb / 1024).toLocaleString()} GB storage per organization`}</span>
          </div>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          {b?.has_customer && (
            <Button size="sm" onClick={portal} disabled={busy}>
              {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}Manage billing (card, invoices, cancel)
            </Button>
          )}
          <Button asChild size="sm" variant="outline"><Link to="/plans">{s ? "Change plan" : "Choose a plan"} <ArrowUpRight className="ml-1.5 h-3.5 w-3.5" /></Link></Button>
          <Button size="sm" variant="ghost" onClick={() => { load(); refresh(); }}>Refresh</Button>
        </div>
      </CardContent>
    </Card>
  );
}
