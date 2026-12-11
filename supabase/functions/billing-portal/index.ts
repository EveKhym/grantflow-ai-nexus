// Opens the Stripe customer portal (update card, invoices, cancel, switch plan where the portal allows it).
import { adminClient, requireUser } from "../_shared/auth.ts";
import { corsHeaders, errorResponse, HttpError, json } from "../_shared/http.ts";
import { returnOrigin, stripe, StripeConfigError, stripeKey } from "../_shared/stripe.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const admin = adminClient();
    const user = await requireUser(req, admin);
    let key: string;
    try { key = stripeKey(); } catch (e) { if (e instanceof StripeConfigError) throw new HttpError(503, e.message); throw e; }
    const { data: cust } = await admin.from("billing_customers").select("stripe_customer_id").eq("user_id", user.id).maybeSingle();
    if (!cust) throw new HttpError(404, "There's no billing account yet. Choose a plan first.");
    const session = await stripe<{ url: string }>("POST", "billing_portal/sessions", {
      customer: cust.stripe_customer_id, return_url: `${returnOrigin(req.headers.get("origin"))}/settings`,
    }, { key });
    return json({ url: session.url });
  } catch (e) {
    return errorResponse(e);
  }
});
