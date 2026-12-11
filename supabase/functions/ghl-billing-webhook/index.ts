import { z } from "npm:zod@3.25.76";
import { adminClient } from "../_shared/auth.ts";
import { corsHeaders, json, sha256Hex, timingSafeEqual } from "../_shared/http.ts";

/**
 * GoHighLevel -> Synara billing webhook.
 *
 * GHL owns Stripe and the checkout/subscription flow. This endpoint is the only
 * way subscription state enters the app. It authenticates with a shared secret
 * in the `x-ghl-signature` header (compared in constant time to the
 * GHL_WEBHOOK_SECRET secret) and records every event in public.billing_events
 * through public.apply_billing_event, which:
 *   - rejects replays (idempotency key = SHA-256 of the raw body),
 *   - matches the email exactly against a *verified* account only,
 *   - otherwise parks the subscription in pending_subscriptions until the
 *     customer verifies that email.
 */

const BodySchema = z.object({
  email: z.string().email().max(255),
  plan_tier: z.enum(["individual", "team", "agency", "none"]),
  subscription_status: z.enum(["active", "trialing", "past_due", "canceled", "inactive"]),
  event: z.string().max(100).optional(),
  event_id: z.string().max(200).optional(),
});

const MAX_BODY_BYTES = 16 * 1024;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const secret = Deno.env.get("GHL_WEBHOOK_SECRET");
  if (!secret || secret.length < 16) {
    console.error("GHL_WEBHOOK_SECRET missing or too short");
    return json({ error: "Webhook not configured" }, 503);
  }
  if (!timingSafeEqual(req.headers.get("x-ghl-signature") ?? "", secret)) {
    return json({ error: "Unauthorized" }, 401);
  }

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return json({ error: "Payload too large" }, 413);

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const parsed = BodySchema.safeParse(parsedJson);
  if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
  const { email, plan_tier, subscription_status, event, event_id } = parsed.data;

  const idempotencyKey = event_id ?? (await sha256Hex(raw));
  const { data: result, error } = await adminClient().rpc("apply_billing_event", {
    _provider: "ghl",
    _idempotency_key: idempotencyKey,
    _event_type: event ?? null,
    _email: email,
    _plan_tier: plan_tier,
    _status: subscription_status,
  });

  if (error) {
    console.error("apply_billing_event failed", error.message);
    return json({ error: "Could not record subscription" }, 500);
  }
  console.log("billing event", { event, plan_tier, subscription_status, result });
  return json({ ok: true, result });
});
