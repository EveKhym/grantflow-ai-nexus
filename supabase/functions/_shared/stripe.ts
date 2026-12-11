// Stripe helpers (REST over fetch; no SDK). Test mode only unless the founder approves live mode:
// a live key (sk_live_/rk_live_) is refused unless STRIPE_LIVE_MODE=approved.
// Prices are found by lookup key, so no price IDs are configured: synara_<plan>_<monthly|annual>.

export type PlanId = "individual" | "team" | "agency";
export type Interval = "month" | "year";
export const PLAN_IDS: PlanId[] = ["individual", "team", "agency"];

export class StripeConfigError extends Error {}

export function stripeKey(env: (k: string) => string | undefined = (k) => Deno.env.get(k)): string {
  const key = (env("STRIPE_SECRET_KEY") ?? "").trim();
  if (!key) throw new StripeConfigError("Billing isn't configured yet.");
  if (!/^(sk|rk)_(test|live)_[A-Za-z0-9]+$/.test(key)) throw new StripeConfigError("The Stripe key has an unexpected format.");
  if (/^(sk|rk)_live_/.test(key) && env("STRIPE_LIVE_MODE") !== "approved") {
    throw new StripeConfigError("Live Stripe keys are blocked until the founder approves live billing.");
  }
  return key;
}

export const lookupKey = (plan: PlanId, interval: Interval) => `synara_${plan}_${interval === "year" ? "annual" : "monthly"}`;

/** Plan and interval from a price's lookup key (synara_team_annual → team/year); unknown keys → null. */
export function planFromLookupKey(key: string | null | undefined): { plan: PlanId; interval: Interval } | null {
  const m = /^synara_(individual|team|agency)_(monthly|annual)$/.exec(key ?? "");
  return m ? { plan: m[1] as PlanId, interval: m[2] === "annual" ? "year" : "month" } : null;
}

/** Stripe's form encoding with bracketed nesting: {a:{b:1}, c:[{d:2}]} → a[b]=1&c[0][d]=2. */
export function formEncode(params: Record<string, unknown>): string {
  const out: string[] = [];
  const walk = (prefix: string, v: unknown) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) v.forEach((x, i) => walk(`${prefix}[${i}]`, x));
    else if (typeof v === "object") for (const [k, x] of Object.entries(v as Record<string, unknown>)) walk(prefix ? `${prefix}[${k}]` : k, x);
    else out.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(v))}`);
  };
  walk("", params);
  return out.join("&");
}

export async function stripe<T = Record<string, unknown>>(
  method: "GET" | "POST" | "DELETE", path: string, params: Record<string, unknown> = {},
  opts: { idempotencyKey?: string; key?: string; fetcher?: typeof fetch } = {},
): Promise<T> {
  const key = opts.key ?? stripeKey();
  const body = formEncode(params);
  // STRIPE_API_BASE exists only for local integration tests; it is honoured for 127.0.0.1 only, so a misconfiguration
  // can never send the secret key to another host.
  const override = Deno.env.get("STRIPE_API_BASE") ?? "";
  const base = /^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(override) ? override : "https://api.stripe.com/v1";
  const url = `${base}/${path}${method === "GET" && body ? `?${body}` : ""}`;
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, "Stripe-Version": "2024-06-20" };
  if (method !== "GET") headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  const res = await (opts.fetcher ?? fetch)(url, { method, headers, body: method === "GET" ? undefined : body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as { error?: { message?: string } }).error?.message ?? `Stripe error ${res.status}`;
    throw new Error(`Stripe ${method} ${path.split("?")[0]}: ${msg}`);
  }
  return data as T;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/**
 * Verifies a Stripe-Signature header (t=…,v1=…[,v1=…]) over the raw body with the endpoint's whsec_ secret.
 * Rejects timestamps older than the tolerance (replay protection).
 */
export async function verifyStripeSignature(raw: string, header: string | null, secret: string, toleranceSec = 300,
  nowSec = Math.floor(Date.now() / 1000)): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!Number.isFinite(t) || sigs.length === 0) return false;
  if (Math.abs(nowSec - t) > toleranceSec) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${t}.${raw}`)));
  return sigs.some((s) => safeEqual(s, expected));
}

/** Test helper and documentation of the format: builds a valid header for a body. */
export async function signForTest(raw: string, secret: string, t: number): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `t=${t},v1=${hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${t}.${raw}`)))}`;
}

export type StripeSubscription = {
  id: string;
  customer: string;
  status: string;
  cancel_at_period_end?: boolean;
  current_period_end?: number;
  livemode?: boolean;
  metadata?: Record<string, string>;
  items?: { data?: { id: string; current_period_end?: number; price?: { id: string; lookup_key?: string | null; recurring?: { interval?: string } } }[] };
};

/** The fields stripe_apply_subscription needs, from a subscription object. Unknown prices map to plan "none". */
export function subscriptionFields(s: StripeSubscription) {
  const item = s.items?.data?.[0];
  const mapped = planFromLookupKey(item?.price?.lookup_key);
  const interval = mapped?.interval ?? (item?.price?.recurring?.interval === "year" ? "year" : "month");
  const end = s.current_period_end ?? item?.current_period_end;
  return {
    plan: (mapped?.plan ?? "none") as PlanId | "none",
    interval: interval as Interval,
    priceId: item?.price?.id ?? null,
    itemId: item?.id ?? null,
    currentPeriodEnd: end ? new Date(end * 1000).toISOString() : null,
    knownPrice: !!mapped,
  };
}

/** Allowed return origins for Checkout/Portal: APP_URL plus BILLING_RETURN_ORIGINS (comma-separated, e.g. a Vercel preview). */
export function returnOrigin(reqOrigin: string | null, env: (k: string) => string | undefined = (k) => Deno.env.get(k)): string {
  const app = (env("APP_URL") ?? "https://grantflow-ai-nexus.lovable.app").replace(/\/+$/, "");
  const allowed = new Set([app, ...(env("BILLING_RETURN_ORIGINS") ?? "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean)]);
  return reqOrigin && allowed.has(reqOrigin) ? reqOrigin : app;
}
