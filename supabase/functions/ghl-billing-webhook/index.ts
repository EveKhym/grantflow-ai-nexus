import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";

/**
 * GoHighLevel -> GrantFlow billing webhook.
 *
 * GHL owns Stripe and the checkout/subscription flow. This endpoint is the only
 * way subscription state enters the app. Authenticated with a shared secret in
 * the `x-ghl-signature` header (compared to the GHL_WEBHOOK_SECRET secret).
 */

const BodySchema = z.object({
  email: z.string().email().max(255),
  plan_tier: z.enum(["individual", "team", "agency", "none"]),
  subscription_status: z.enum(["active", "past_due", "canceled", "inactive"]),
  event: z.string().max(100).optional(),
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const secret = Deno.env.get("GHL_WEBHOOK_SECRET");
  if (!secret) return json({ error: "Webhook not configured" }, 500);

  const provided = req.headers.get("x-ghl-signature") ?? "";
  // constant-time-ish comparison
  if (provided.length !== secret.length || provided !== secret) {
    return json({ error: "Unauthorized" }, 401);
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return json({ error: parsed.error.flatten().fieldErrors }, 400);
  }
  const { email, plan_tier, subscription_status, event } = parsed.data;

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  const normalizedEmail = email.trim().toLowerCase();

  const { data: profile, error: findErr } = await admin
    .from("profiles")
    .select("id")
    .ilike("email", normalizedEmail)
    .maybeSingle();

  if (findErr) {
    console.error("profile lookup failed", findErr.message);
    return json({ error: "Lookup failed" }, 500);
  }

  if (!profile) {
    // Payment can arrive before the customer creates their login. Record it so
    // the account activates as soon as they sign up with the same email.
    const { error: pendErr } = await admin.from("pending_subscriptions").upsert(
      { email: normalizedEmail, plan_tier, subscription_status, updated_at: new Date().toISOString() },
      { onConflict: "email" },
    );
    if (pendErr) {
      console.error("pending upsert failed", pendErr.message);
      return json({ error: "Could not record subscription" }, 500);
    }
    console.log("queued pending subscription", { event, plan_tier, subscription_status });
    return json({ ok: true, pending: true });
  }

  const { error: updErr } = await admin
    .from("profiles")
    .update({
      plan_tier,
      subscription_status,
      subscription_updated_at: new Date().toISOString(),
    })
    .eq("id", profile.id);

  if (updErr) {
    console.error("profile update failed", updErr.message);
    return json({ error: "Update failed" }, 500);
  }

  console.log("subscription updated", { event, plan_tier, subscription_status });
  return json({ ok: true });
});
