// Start or change a subscription (Stripe, test mode unless live billing is approved).
// New subscriber → a Stripe Checkout session URL. Existing subscription in good standing → the price is switched in place
// (upgrade or downgrade, prorated); the stripe-webhook function then updates the entitlement. Nothing here grants access
// directly: entitlement changes only arrive through the signed webhook.
import { adminClient, requireUser } from "../_shared/auth.ts";
import { corsHeaders, errorResponse, HttpError, json } from "../_shared/http.ts";
import { lookupKey, PLAN_IDS, type PlanId, returnOrigin, stripe, StripeConfigError, stripeKey, type StripeSubscription } from "../_shared/stripe.ts";

type Price = { id: string; lookup_key: string | null; active: boolean };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const admin = adminClient();
    const user = await requireUser(req, admin);
    const body = await req.json().catch(() => ({}));
    const plan = body?.plan as PlanId;
    const interval = body?.interval === "year" ? "year" : body?.interval === "month" ? "month" : null;
    if (!PLAN_IDS.includes(plan) || !interval) throw new HttpError(400, "Choose a plan and monthly or annual billing.");
    let key: string;
    try { key = stripeKey(); } catch (e) { if (e instanceof StripeConfigError) throw new HttpError(503, e.message); throw e; }
    const testMode = key.includes("_test_");

    const prices = await stripe<{ data: Price[] }>("GET", "prices", { "lookup_keys[]": lookupKey(plan, interval), active: true, limit: 1 }, { key });
    const price = prices.data[0];
    if (!price) throw new HttpError(503, `The ${plan} ${interval === "year" ? "annual" : "monthly"} price isn't set up in Stripe yet.`);

    // Customer: one per user, created once (idempotency key guards double clicks).
    const { data: cust } = await admin.from("billing_customers").select("stripe_customer_id").eq("user_id", user.id).maybeSingle();
    let customerId = cust?.stripe_customer_id as string | undefined;
    if (!customerId) {
      const c = await stripe<{ id: string; livemode: boolean }>("POST", "customers",
        { email: user.email, metadata: { user_id: user.id } }, { key, idempotencyKey: `synara-customer-${user.id}` });
      const { error } = await admin.rpc("stripe_link_customer", { _user_id: user.id, _customer_id: c.id, _livemode: c.livemode });
      if (error) throw error;
      const { data: again } = await admin.from("billing_customers").select("stripe_customer_id").eq("user_id", user.id).single();
      customerId = again!.stripe_customer_id as string;
    }

    // Existing subscription in good standing → switch the price (upgrade/downgrade, prorated).
    const { data: current } = await admin.from("billing_subscriptions").select("stripe_subscription_id, plan_tier, billing_interval")
      .eq("user_id", user.id).in("stripe_status", ["active", "trialing", "past_due"]).order("last_event_at", { ascending: false }).limit(1).maybeSingle();
    if (current) {
      if (current.plan_tier === plan && current.billing_interval === interval) return json({ unchanged: true });
      const sub = await stripe<StripeSubscription>("GET", `subscriptions/${current.stripe_subscription_id}`, {}, { key });
      const itemId = sub.items?.data?.[0]?.id;
      if (!itemId) throw new HttpError(409, "The current subscription couldn't be read. Use Manage billing instead.");
      await stripe("POST", `subscriptions/${sub.id}`, {
        items: [{ id: itemId, price: price.id }], proration_behavior: "create_prorations", cancel_at_period_end: false,
        metadata: { user_id: user.id },
      }, { key, idempotencyKey: `synara-change-${sub.id}-${price.id}` });
      return json({ changed: true, plan, interval, testMode });
    }

    const origin = returnOrigin(req.headers.get("origin"));
    const session = await stripe<{ url: string }>("POST", "checkout/sessions", {
      mode: "subscription", customer: customerId, client_reference_id: user.id,
      line_items: [{ price: price.id, quantity: 1 }],
      subscription_data: { metadata: { user_id: user.id } },
      allow_promotion_codes: true,
      success_url: `${origin}/settings?billing=success`,
      cancel_url: `${origin}/subscribe?billing=canceled`,
    }, { key });
    return json({ url: session.url, testMode });
  } catch (e) {
    return errorResponse(e);
  }
});
