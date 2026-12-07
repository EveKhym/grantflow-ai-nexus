// Billing integration run: the real billing-checkout and stripe-webhook edge functions against the migrated local database,
// with Stripe and PostgREST answered by a local stand-in on 127.0.0.1 (no network, no real Stripe account).
// Run: bash scripts/db-test.sh <deno> run -A --no-lock --node-modules-dir=none scripts/billing-sim.ts
// (db-test.sh applies all migrations, exports PGHOST etc. and creates the tests.* helpers.)
import { signForTest } from "../supabase/functions/_shared/stripe.ts";

const MOCK = 54_421;
const SECRET = "whsec_simsecret";
const USER = "00000000-0000-0000-0000-0000000b5101";
const psql = async (sql: string) => {
  const out = await new Deno.Command("psql", { args: ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], stdout: "piped", stderr: "piped" }).output();
  if (!out.success) throw new Error(new TextDecoder().decode(out.stderr));
  return new TextDecoder().decode(out.stdout).trim().split("\n").pop() ?? "";
};
const lit = (v: unknown) => v === null || v === undefined ? "NULL" : `$lit$${typeof v === "string" ? v : JSON.stringify(v)}$lit$`;

await psql(`INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('${USER}', 'billing-sim@example.invalid', now()) ON CONFLICT DO NOTHING;
  INSERT INTO public.profiles (id, email) VALUES ('${USER}', 'billing-sim@example.invalid') ON CONFLICT DO NOTHING;`);

// ---- stand-in for Stripe (/v1/...) and PostgREST (/rest/v1/..., /auth/v1/user) ----
const subs = new Map<string, Record<string, unknown>>();
const stripeCalls: string[] = [];
const price = (plan: string, interval: string) => ({ id: `price_${plan}_${interval}`, lookup_key: `synara_${plan}_${interval === "year" ? "annual" : "monthly"}`,
  active: true, recurring: { interval } });
Deno.serve({ port: MOCK, hostname: "127.0.0.1", onListen: () => {} }, async (req) => {
  const url = new URL(req.url);
  const body = req.method === "GET" ? "" : await req.text();
  const j = (v: unknown, s = 200) => new Response(JSON.stringify(v), { status: s, headers: { "content-type": "application/json" } });
  if (url.pathname.startsWith("/v1/")) {
    stripeCalls.push(`${req.method} ${url.pathname}${req.headers.get("idempotency-key") ? " (idempotent)" : ""}`);
    if (!req.headers.get("authorization")?.startsWith("Bearer sk_test_")) return j({ error: { message: "no key" } }, 401);
    const form = new URLSearchParams(req.method === "GET" ? url.search : body);
    if (url.pathname === "/v1/prices") {
      const m = /^synara_(\w+)_(monthly|annual)$/.exec(form.get("lookup_keys[]") ?? "");
      return j({ data: m ? [price(m[1], m[2] === "annual" ? "year" : "month")] : [] });
    }
    if (url.pathname === "/v1/customers") return j({ id: "cus_Sim1", livemode: false });
    if (url.pathname === "/v1/checkout/sessions") return j({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1", form: Object.fromEntries(form) });
    const sm = /^\/v1\/subscriptions\/(sub_\w+)$/.exec(url.pathname);
    if (sm) {
      const s = subs.get(sm[1]);
      if (!s) return j({ error: { message: "No such subscription" } }, 404);
      if (req.method === "POST") {
        const p = /^price_(\w+)_(month|year)$/.exec(form.get("items[0][price]") ?? "");
        if (p) (s.items as { data: { price: unknown }[] }).data[0].price = price(p[1], p[2]);
      }
      return j(s);
    }
    return j({ error: { message: `unhandled ${url.pathname}` } }, 404);
  }
  if (url.pathname === "/auth/v1/user") return j({ id: USER, email: "billing-sim@example.invalid", aud: "authenticated", role: "authenticated" });
  const rpc = /^\/rest\/v1\/rpc\/(\w+)$/.exec(url.pathname);
  if (rpc) {
    const args = Object.entries(JSON.parse(body || "{}")).map(([k, v]) => `${k} => ${lit(v)}`).join(", ");
    try { return j(JSON.parse(await psql(`SET ROLE service_role; SELECT set_config('request.jwt.claims','{"role":"service_role"}',false);
      SELECT to_jsonb(public.${rpc[1]}(${args}));`) || "null")); }
    catch (e) { return j({ message: String(e) }, 400); }
  }
  const tbl = /^\/rest\/v1\/(billing_customers|billing_subscriptions)$/.exec(url.pathname);
  if (tbl) {
    const conds = [...url.searchParams.entries()].filter(([k]) => !["select", "order", "limit"].includes(k)).map(([k, v]) => {
      const [op, val] = [v.slice(0, v.indexOf(".")), v.slice(v.indexOf(".") + 1)];
      if (op === "eq") return `${k} = ${lit(val)}`;
      if (op === "in") return `${k} IN (${val.slice(1, -1).split(",").map(lit).join(",")})`;
      throw new Error(op);
    });
    const rows = await psql(`SELECT coalesce(jsonb_agg(t ORDER BY t.updated_at DESC NULLS LAST), '[]') FROM (SELECT * FROM public.${tbl[1]}
      ${conds.length ? `WHERE ${conds.join(" AND ")}` : ""}) t`.replace("t.updated_at", tbl[1] === "billing_customers" ? "t.created_at" : "t.updated_at"));
    const arr = JSON.parse(rows);
    const single = (req.headers.get("accept") ?? "").includes("vnd.pgrst.object");
    return single ? (arr.length ? j(arr[0]) : j(null, arr.length === 0 && req.headers.get("accept")?.includes("nulls=stripped") ? 406 : 200)) : j(arr);
  }
  return j({ message: `unhandled ${url.pathname}` }, 404);
});

Deno.env.set("SUPABASE_URL", `http://127.0.0.1:${MOCK}`);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "sim-service-key");
Deno.env.set("STRIPE_SECRET_KEY", "sk_test_sim");
Deno.env.set("STRIPE_WEBHOOK_SECRET", SECRET);
Deno.env.set("STRIPE_API_BASE", `http://127.0.0.1:${MOCK}/v1`);
Deno.env.set("APP_URL", "https://app.example.test");

// Each function file calls Deno.serve() on import; give each its own port by patching Deno.serve.
const realServe = Deno.serve;
const handlers: Record<string, (r: Request) => Response | Promise<Response>> = {};
let current = "";
type Handler = (r: Request) => Response | Promise<Response>;
const D = Deno as unknown as { serve: unknown };
D.serve = (h: Handler | { handler: Handler }) => { handlers[current] = typeof h === "function" ? h : h.handler; return { finished: Promise.resolve() }; };
current = "checkout"; await import("../supabase/functions/billing-checkout/index.ts");
current = "webhook"; await import("../supabase/functions/stripe-webhook/index.ts");
D.serve = realServe;

const results: { name: string; ok: boolean; detail?: string }[] = [];
const check = (name: string, ok: boolean, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };
const profile = () => psql(`SELECT plan_tier || '/' || subscription_status FROM public.profiles WHERE id = '${USER}'`);
const checkout = (b: unknown) => handlers.checkout(new Request("http://fn/billing-checkout", { method: "POST",
  headers: { authorization: "Bearer user-jwt", origin: "https://evil.example" }, body: JSON.stringify(b) }));
let t = Math.floor(Date.now() / 1000) - 600;
const send = async (event: Record<string, unknown>, opts: { badSig?: boolean; age?: number } = {}) => {
  const raw = JSON.stringify(event);
  const ts = Math.floor(Date.now() / 1000) - (opts.age ?? 0);
  const sig = await signForTest(raw, opts.badSig ? "whsec_wrong" : SECRET, ts);
  const res = await handlers.webhook(new Request("http://fn/stripe-webhook", { method: "POST", headers: { "stripe-signature": sig }, body: raw }));
  return { status: res.status, body: await res.json() };
};
const subObj = (status: string, plan: string, interval: string, extra: Record<string, unknown> = {}) => ({
  id: "sub_Sim1", object: "subscription", customer: "cus_Sim1", status, livemode: false, cancel_at_period_end: false,
  metadata: { user_id: USER }, items: { data: [{ id: "si_Sim1", current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400, price: price(plan, interval) }] },
  ...extra,
});
const ev = (id: string, type: string, object: Record<string, unknown>, livemode = false) => ({ id, type, created: (t += 10), livemode, data: { object } });

// 1. Checkout: refuses bad input, creates the customer once, returns a Stripe-hosted URL, never trusts the request origin.
check("checkout rejects an unknown plan", (await checkout({ plan: "platinum", interval: "month" })).status === 400);
const c1 = await checkout({ plan: "individual", interval: "month" });
const c1b = await c1.json();
check("checkout returns a Stripe Checkout URL in test mode", c1.status === 200 && c1b.url?.startsWith("https://checkout.stripe.com/") && c1b.testMode === true, JSON.stringify(c1b));
check("customer linked to the user", await psql(`SELECT stripe_customer_id FROM public.billing_customers WHERE user_id = '${USER}'`) === "cus_Sim1");
check("customer creation sent with an idempotency key", stripeCalls.includes("POST /v1/customers (idempotent)"));
check("no access before the webhook", await profile() === "none/inactive");

// 2. Signature checks.
subs.set("sub_Sim1", subObj("active", "individual", "month"));
const done = ev("evt_Sim1", "checkout.session.completed", { id: "cs_test_1", mode: "subscription", subscription: "sub_Sim1", client_reference_id: USER, customer: "cus_Sim1" });
check("bad signature refused (400)", (await send(done, { badSig: true })).status === 400);
check("replayed (old) signature refused (400)", (await send(done, { age: 3600 })).status === 400);
check("profile unchanged after refused events", await profile() === "none/inactive");

// 3. Checkout completed → Individual/active; Stripe retry is a duplicate.
const r1 = await send(done);
check("checkout.session.completed applies the plan", r1.status === 200 && await profile() === "individual/active", JSON.stringify(r1.body));
const r1b = await send(done);
check("same event delivered twice is ignored", r1b.body.result === "duplicate", JSON.stringify(r1b.body));

// 4. Upgrade through billing-checkout (price switched in place), then the webhook confirms Team annual.
const c2 = await (await checkout({ plan: "team", interval: "year" })).json();
check("upgrade switches the price on the existing subscription", c2.changed === true && stripeCalls.some((c) => c.startsWith("POST /v1/subscriptions/sub_Sim1")), JSON.stringify(c2));
check("no new Checkout session for an upgrade", stripeCalls.filter((c) => c.startsWith("POST /v1/checkout/sessions")).length === 1);
const up = await send(ev("evt_Sim2", "customer.subscription.updated", subs.get("sub_Sim1")!));
check("upgrade confirmed by webhook: team/active", up.status === 200 && await profile() === "team/active");
check("interval recorded as annual", await psql(`SELECT billing_interval FROM public.billing_subscriptions WHERE stripe_subscription_id = 'sub_Sim1'`) === "year");

// 5. Failed payment → past_due (grace), recorded; then recovered.
subs.set("sub_Sim1", subObj("past_due", "team", "year"));
const f = await send(ev("evt_Sim3", "invoice.payment_failed", { id: "in_1", customer: "cus_Sim1", subscription: "sub_Sim1", amount_due: 89000, attempt_count: 1 }));
check("payment failure: past_due keeps access, logged", f.status === 200 && await profile() === "team/past_due"
  && await psql(`SELECT count(*) FROM public.billing_audit_log WHERE user_id = '${USER}' AND action = 'invoice.payment_failed'`) === "1", JSON.stringify(f.body));
subs.set("sub_Sim1", subObj("active", "team", "year"));
await send(ev("evt_Sim4", "invoice.paid", { id: "in_1", customer: "cus_Sim1", subscription: "sub_Sim1", amount_due: 89000 }));
check("payment recovered: active again", await profile() === "team/active");

// 6. Live-mode events are ignored while live billing isn't approved.
const live = await send(ev("evt_SimLive", "customer.subscription.deleted", subObj("canceled", "team", "year"), true));
check("live-mode event ignored", live.body.ignored !== undefined && await profile() === "team/active");

// 7. Cancel at period end (still active), then deleted → canceled.
subs.set("sub_Sim1", subObj("active", "team", "year", { cancel_at_period_end: true }));
await send(ev("evt_Sim5", "customer.subscription.updated", subs.get("sub_Sim1")!));
check("cancel at period end keeps access until then", await profile() === "team/active"
  && await psql(`SELECT cancel_at_period_end FROM public.billing_subscriptions WHERE stripe_subscription_id = 'sub_Sim1'`) === "t");
subs.set("sub_Sim1", subObj("canceled", "team", "year"));
await send(ev("evt_Sim6", "customer.subscription.deleted", subs.get("sub_Sim1")!));
check("subscription deleted: access ends", await profile() === "none/canceled");

// 8. Audit trail.
const actions = await psql(`SELECT string_agg(action, ',' ORDER BY id) FROM public.billing_audit_log WHERE user_id = '${USER}'`);
check("audit log records each change", actions.split(",").filter((a) => a === "subscription.entitlement_changed").length >= 4, actions);

console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`);
console.log("Stripe calls:", stripeCalls.join(" | "));
Deno.exit(results.every((r) => r.ok) ? 0 : 1);
