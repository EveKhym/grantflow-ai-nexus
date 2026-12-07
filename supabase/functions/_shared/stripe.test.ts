import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import { formEncode, planFromLookupKey, returnOrigin, signForTest, StripeConfigError, stripeKey, subscriptionFields, verifyStripeSignature } from "./stripe.ts";

const env = (m: Record<string, string>) => (k: string) => m[k];

Deno.test("live keys are refused until live billing is approved", () => {
  assertEquals(stripeKey(env({ STRIPE_SECRET_KEY: "sk_test_abc123" })), "sk_test_abc123");
  assertThrows(() => stripeKey(env({ STRIPE_SECRET_KEY: "sk_live_abc123" })), StripeConfigError, "blocked");
  assertThrows(() => stripeKey(env({ STRIPE_SECRET_KEY: "rk_live_abc123", STRIPE_LIVE_MODE: "yes" })), StripeConfigError);
  assertEquals(stripeKey(env({ STRIPE_SECRET_KEY: "rk_live_abc123", STRIPE_LIVE_MODE: "approved" })), "rk_live_abc123");
  assertThrows(() => stripeKey(env({})), StripeConfigError, "isn't configured");
  assertThrows(() => stripeKey(env({ STRIPE_SECRET_KEY: "pk_test_abc" })), StripeConfigError, "format");
});

Deno.test("signature: valid, tampered, replayed, wrong secret, multiple v1", async () => {
  const body = '{"id":"evt_1","type":"customer.subscription.updated"}';
  const now = 1_800_000_000;
  const h = await signForTest(body, "whsec_test", now);
  assert(await verifyStripeSignature(body, h, "whsec_test", 300, now));
  assert(!(await verifyStripeSignature(body + " ", h, "whsec_test", 300, now)), "tampered body");
  assert(!(await verifyStripeSignature(body, h, "whsec_other", 300, now)), "wrong secret");
  assert(!(await verifyStripeSignature(body, h, "whsec_test", 300, now + 301)), "too old");
  assert(!(await verifyStripeSignature(body, null, "whsec_test", 300, now)));
  assert(!(await verifyStripeSignature(body, "t=abc,v1=00", "whsec_test", 300, now)));
  const rolled = `t=${now},v1=deadbeef,${h.split(",")[1]}`;
  assert(await verifyStripeSignature(body, rolled, "whsec_test", 300, now), "any v1 may match during secret rotation");
});

Deno.test("lookup keys map to plan and interval", () => {
  assertEquals(planFromLookupKey("synara_team_annual"), { plan: "team", interval: "year" });
  assertEquals(planFromLookupKey("synara_individual_monthly"), { plan: "individual", interval: "month" });
  assertEquals(planFromLookupKey("synara_enterprise_monthly"), null);
  assertEquals(planFromLookupKey(null), null);
});

Deno.test("form encoding nests like Stripe expects", () => {
  assertEquals(formEncode({ mode: "subscription", line_items: [{ price: "price_1", quantity: 1 }], metadata: { user_id: "u" }, skip: undefined }),
    "mode=subscription&line_items%5B0%5D%5Bprice%5D=price_1&line_items%5B0%5D%5Bquantity%5D=1&metadata%5Buser_id%5D=u");
});

Deno.test("subscription fields; unknown prices give no plan", () => {
  const f = subscriptionFields({ id: "sub_1", customer: "cus_1", status: "active", items: { data: [{ id: "si_1", current_period_end: 1_800_000_000,
    price: { id: "price_1", lookup_key: "synara_agency_monthly", recurring: { interval: "month" } } }] } });
  assertEquals([f.plan, f.interval, f.priceId, f.itemId, f.knownPrice], ["agency", "month", "price_1", "si_1", true]);
  assertEquals(f.currentPeriodEnd, new Date(1_800_000_000_000).toISOString());
  const u = subscriptionFields({ id: "sub_2", customer: "cus_1", status: "active", items: { data: [{ id: "si_2", price: { id: "p", lookup_key: "other" } }] } });
  assertEquals([u.plan, u.knownPrice], ["none", false]);
});

Deno.test("return origin is limited to the app and listed previews", () => {
  const e = env({ APP_URL: "https://app.example.com/", BILLING_RETURN_ORIGINS: "https://preview.example.dev" });
  assertEquals(returnOrigin("https://preview.example.dev", e), "https://preview.example.dev");
  assertEquals(returnOrigin("https://evil.example", e), "https://app.example.com");
  assertEquals(returnOrigin(null, e), "https://app.example.com");
});
