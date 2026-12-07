// Stripe billing calls (edge functions billing-checkout and billing-portal). Access itself only changes when Stripe's
// signed webhook reaches the server; these helpers just send the subscriber to Stripe.
import { callFunction } from "@/lib/functions";
import type { PlanId } from "@/lib/plans";

export type Interval = "month" | "year";

export type BillingOverview = {
  effective_plan: PlanId | "founder" | null;
  has_customer: boolean;
  subscription: null | {
    plan_tier: PlanId | "none"; interval: Interval | null; status: string;
    current_period_end: string | null; cancel_at_period_end: boolean; livemode: boolean;
  };
  grant: null | { plan_tier: PlanId; reason: string; expires_at: string | null };
  limits: null | { organizations: number | null; members: number | null; ai_units_daily: number | null; storage_mb: number | null };
  usage: { organizations: number };
};

/** Starts Checkout (new subscriber) or switches the plan in place (existing subscriber). Returns what happened. */
export async function startCheckout(plan: PlanId, interval: Interval): Promise<"redirected" | "changed" | "unchanged"> {
  const r = await callFunction<{ url?: string; changed?: boolean; unchanged?: boolean }>("billing-checkout", { plan, interval });
  if (r.url) { window.location.assign(r.url); return "redirected"; }
  return r.changed ? "changed" : "unchanged";
}

export async function openBillingPortal(): Promise<void> {
  const r = await callFunction<{ url: string }>("billing-portal", {});
  window.location.assign(r.url);
}

export const limitText = (n: number | null | undefined, unit: string) => (n === null || n === undefined ? `Unlimited ${unit}` : `${n.toLocaleString()} ${unit}`);

export const STATUS_TEXT: Record<string, string> = {
  active: "Active", trialing: "Trial", past_due: "Payment failed — retrying", canceled: "Canceled", unpaid: "Unpaid",
  incomplete: "Payment incomplete", incomplete_expired: "Checkout expired", paused: "Paused",
};
