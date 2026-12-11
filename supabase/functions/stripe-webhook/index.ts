// Stripe → Synara entitlement. The only path by which a Stripe payment changes access.
//  * Verifies the Stripe-Signature header (HMAC-SHA256 with STRIPE_WEBHOOK_SECRET, 5-minute replay window).
//  * Live-mode events are ignored unless the founder approved live billing (STRIPE_LIVE_MODE=approved).
//  * Re-reads the subscription from Stripe so the stored state is current, then applies it in one database transaction
//    (stripe_apply_subscription): one ledger row per event id (duplicates ignored), older events never overwrite newer ones.
//  * A processing error returns 500 so Stripe retries; nothing is half-applied.
import { adminClient } from "../_shared/auth.ts";
import { corsHeaders, isUuid, json } from "../_shared/http.ts";
import { stripe, StripeConfigError, stripeKey, type StripeSubscription, subscriptionFields, verifyStripeSignature } from "../_shared/stripe.ts";

const MAX_BODY = 256 * 1024;
const SUB_EVENTS = new Set(["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted",
  "customer.subscription.paused", "customer.subscription.resumed"]);
const INVOICE_EVENTS = new Set(["invoice.payment_failed", "invoice.paid", "invoice.payment_action_required"]);

type Event = { id: string; type: string; created: number; livemode: boolean; data: { object: Record<string, unknown> } };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "";
  if (!secret.startsWith("whsec_")) return json({ error: "Webhook not configured" }, 503);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: "Payload too large" }, 413);
  if (!(await verifyStripeSignature(raw, req.headers.get("stripe-signature"), secret))) return json({ error: "Invalid signature" }, 400);

  let event: Event;
  try { event = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
  if (!/^evt_[A-Za-z0-9]+$/.test(event?.id ?? "") || typeof event.type !== "string") return json({ error: "Invalid event" }, 400);
  if (event.livemode && Deno.env.get("STRIPE_LIVE_MODE") !== "approved") {
    console.warn("live-mode event ignored (live billing not approved)", event.type);
    return json({ ignored: "live mode not approved" });
  }

  try {
    const key = stripeKey();
    const admin = adminClient();
    const obj = event.data?.object ?? {};
    const created = new Date(event.created * 1000).toISOString();

    const applySubscription = async (subId: string, hint: string | null) => {
      const s = await stripe<StripeSubscription>("GET", `subscriptions/${subId}`, { "expand[]": "items.data.price" }, { key });
      const f = subscriptionFields(s);
      if (!f.knownPrice) console.warn("subscription price has no synara_ lookup key; plan set to none", s.id);
      const metaUser = s.metadata?.user_id;
      const { data, error } = await admin.rpc("stripe_apply_subscription", {
        _event_id: event.id, _event_type: event.type, _event_created: created, _customer_id: s.customer, _subscription_id: s.id,
        _stripe_status: s.status, _plan_tier: f.plan, _interval: f.interval, _price_id: f.priceId, _current_period_end: f.currentPeriodEnd,
        _cancel_at_period_end: !!s.cancel_at_period_end, _livemode: !!s.livemode,
        _user_hint: isUuid(hint) ? hint : isUuid(metaUser) ? metaUser : null,
      });
      if (error) throw new Error(error.message);
      return data;
    };

    let result: unknown = "ignored";
    if (SUB_EVENTS.has(event.type)) {
      result = await applySubscription(String(obj.id), null);
    } else if (event.type === "checkout.session.completed" && obj.mode === "subscription" && typeof obj.subscription === "string") {
      result = await applySubscription(obj.subscription, typeof obj.client_reference_id === "string" ? obj.client_reference_id : null);
    } else if (INVOICE_EVENTS.has(event.type)) {
      const { data, error } = await admin.rpc("stripe_log_event", {
        _event_id: `${event.id}:invoice`, _event_type: event.type, _customer_id: String(obj.customer ?? ""),
        _detail: { invoice: obj.id, amount_due: obj.amount_due, currency: obj.currency, attempt_count: obj.attempt_count,
          next_payment_attempt: obj.next_payment_attempt, livemode: obj.livemode },
      });
      if (error) throw new Error(error.message);
      result = data;
      const sub = typeof obj.subscription === "string" ? obj.subscription
        : typeof (obj.parent as { subscription_details?: { subscription?: string } })?.subscription_details?.subscription === "string"
          ? (obj.parent as { subscription_details: { subscription: string } }).subscription_details.subscription : null;
      if (sub) result = { log: data, subscription: await applySubscription(sub, null) };
    }
    console.log("stripe event", event.type, JSON.stringify(result));
    return json({ received: true, result });
  } catch (e) {
    if (e instanceof StripeConfigError) { console.error(e.message); return json({ error: "Billing not configured" }, 503); }
    console.error("stripe webhook failed", event.type, e instanceof Error ? e.message : e);
    return json({ error: "Processing failed" }, 500);
  }
});
