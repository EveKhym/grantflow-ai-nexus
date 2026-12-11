// UI evidence for Phase 6 (funding profiles, official codes, readiness, assistant review, eligibility). Drives the built app
// (dist/) in Chromium as a signed-in subscriber who owns one founder test organization. Every Supabase request is answered
// by the local, migrated database: RPCs run the real SQL functions, and table reads/writes run as the `authenticated` role
// with the user's JWT claims, so RLS, CHECK constraints and validation triggers apply exactly as in production.
// The profile-assistant edge function is answered with the output of scripts/profile-assistant-sim.ts (real pipeline over
// the captured website, scripted model) because this environment has no AI gateway key.
// Usage (after live data is loaded, via scripts/live-catalog-check.sh AFTER_LOAD):
//   DENO=deno node scripts/ui-e2e-profile.mjs <screenshot-dir>
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";

const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = new URL("..", import.meta.url).pathname;
const OUT = process.argv[2] ?? "e2e-shots";
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(readFileSync(`${ROOT}.env`, "utf8").split("\n").filter((l) => l.includes("="))
  .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "")]));
const SUPABASE = env.VITE_SUPABASE_URL.replace(/\/$/, "");
const REF = new URL(SUPABASE).hostname.split(".")[0];
const USER_ID = process.env.E2E_USER_ID;
if (!USER_ID) throw new Error("E2E_USER_ID is required");
const COMPANY_ID = "77777777-0000-0000-0000-000000000001";

const psql = (sql) => execFileSync("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" }).trim();
const lit = (s) => { const tag = `q${randomBytes(6).toString("hex")}`; return `$${tag}$${s}$${tag}$`; };
const ident = (s) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`bad identifier ${s}`); return `"${s}"`; };
const asUser = (sql) => psql(`SELECT tests.login('${USER_ID}'); ${sql}`).split("\n").pop();
const pgError = (e) => String(e.stderr ?? e).split("\n").find((l) => l.startsWith("ERROR"))?.replace(/^ERROR:\s+/, "") ?? "error";

// Founder test organization: only facts the founder supplied or the website states. Everything else is left empty.
psql(`UPDATE public.profiles SET plan_tier = 'pro', subscription_status = 'active' WHERE id = '${USER_ID}';
INSERT INTO public.companies (id, owner_id, name, website, profile_kind) VALUES
  ('${COMPANY_ID}', '${USER_ID}', 'SynthBridge AI & Consulting', 'https://www.synthbridgeai.com/', 'organization')
ON CONFLICT (id) DO NOTHING;`);

psql(`CREATE OR REPLACE FUNCTION tests.rpc(fn text, body jsonb) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE args text; res jsonb;
BEGIN
  SELECT string_agg(format('%I => %s', a.n, CASE WHEN a.t LIKE '%[]'
           THEN format('(SELECT array_agg(v) FROM jsonb_array_elements_text(%L::jsonb -> %L) v)::%s', body, a.n, a.t)
           ELSE format('(%L::jsonb ->> %L)::%s', body, a.n, a.t) END), ', ')
    INTO args
    FROM (SELECT unnest(p.proargnames) AS n, format_type(unnest(p.proargtypes::oid[]), NULL) AS t
            FROM pg_proc p WHERE p.oid = ('public.' || fn)::regproc) a
   WHERE body ? a.n;
  EXECUTE format('SELECT to_jsonb(public.%I(%s))', fn, coalesce(args, '')) INTO res;
  RETURN res;
END $f$; GRANT EXECUTE ON FUNCTION tests.rpc(text, jsonb) TO authenticated;`);

// The assistant's answer: the real pipeline over the captured website (scripted model). Run once, before the browser.
const sim = execFileSync(process.env.DENO ?? "deno", ["run", "--no-lock", "--node-modules-dir=none", "--allow-read", "--allow-env", "--allow-run=psql",
  `${ROOT}scripts/profile-assistant-sim.ts`, `${ROOT}supabase/functions/_shared/fixtures/profile-synthbridge.json`], { encoding: "utf8" });
const assistant = JSON.parse(sim);
writeFileSync(`${OUT}/assistant-result.json`, JSON.stringify(assistant, null, 2));

// Minimal PostgREST: filters eq/neq/in/is, select=* only, upsert and patch. Writes go through RLS as the user.
function where(params) {
  const conds = [];
  for (const [k, v] of params) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) continue;
    const m = /^(eq|neq|in|is)\.(.*)$/s.exec(v);
    if (!m) continue;
    const [, op, val] = m;
    if (op === "in") conds.push(`${ident(k)}::text = ANY(ARRAY[${val.replace(/^\(|\)$/g, "").split(",").map((x) => lit(x.replace(/^"|"$/g, ""))).join(",") || "NULL"}]::text[])`);
    else if (op === "is") conds.push(`${ident(k)} IS ${val === "null" ? "NULL" : val === "true" ? "TRUE" : "FALSE"}`);
    else conds.push(`${ident(k)}::text ${op === "eq" ? "=" : "<>"} ${lit(val)}`);
  }
  return conds.length ? `WHERE ${conds.join(" AND ")}` : "";
}
const rpcLog = [];
const writes = [];
async function handle(route) {
  const req = route.request();
  const url = new URL(req.url());
  const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  if (url.pathname.startsWith("/auth/v1/")) return json(200, user);
  if (url.pathname === "/functions/v1/profile-assistant") { rpcLog.push({ fn: "profile-assistant", body: JSON.parse(req.postData() || "{}") }); return json(200, assistant); }
  if (url.pathname.startsWith("/functions/v1/")) return json(200, {});
  const rpc = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url.pathname);
  if (rpc) {
    const fn = rpc[1];
    if (fn === "my_access") return json(200, [{ active: true, is_platform_admin: false, plan_tier: "pro", subscription_status: "active", via: "e2e" }]);
    const body = req.postData() || "{}";
    try {
      const out = asUser(`SELECT tests.rpc('${fn}', ${lit(body)}::jsonb);`);
      rpcLog.push({ fn, body: JSON.parse(body) });
      return json(200, out === "" ? null : JSON.parse(out));
    } catch (e) { rpcLog.push({ fn, error: pgError(e) }); return json(400, { message: pgError(e), code: "P0001" }); }
  }
  const t = /^\/rest\/v1\/([a-z_]+)$/.exec(url.pathname);
  if (!t) return json(404, { message: "not found" });
  const table = `public.${ident(t[1])}`;
  const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
  try {
    if (req.method() === "GET" || req.method() === "HEAD") {
      const rows = JSON.parse(asUser(`SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM (SELECT * FROM ${table} ${where(url.searchParams)}) x;`));
      if (req.method() === "HEAD") return route.fulfill({ status: 200, headers: { "content-range": `0-0/${rows.length}` } });
      if (single) return rows.length === 1 ? json(200, rows[0]) : json(406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" });
      return json(200, rows);
    }
    const body = JSON.parse(req.postData() || "{}");
    const rows = Array.isArray(body) ? body : [body];
    const cols = Object.keys(rows[0] ?? {}).map(ident);
    const populate = (r) => `SELECT ${cols.join(", ")} FROM jsonb_populate_record(NULL::${table}, ${lit(JSON.stringify(r))}::jsonb)`;
    let out;
    if (req.method() === "POST") {
      const conflict = url.searchParams.get("on_conflict");
      const merge = (req.headers()["prefer"] ?? "").includes("merge-duplicates") && conflict;
      const upd = cols.filter((c) => c !== ident(conflict ?? "")).map((c) => `${c} = EXCLUDED.${c}`).join(", ");
      out = asUser(rows.map((r) => `INSERT INTO ${table} (${cols.join(", ")}) ${populate(r)}${merge ? ` ON CONFLICT (${ident(conflict)}) DO UPDATE SET ${upd}` : ""};`).join(" ") + " SELECT 'ok';");
    } else if (req.method() === "PATCH") {
      out = asUser(`WITH u AS (UPDATE ${table} SET (${cols.join(", ")}) = (${populate(rows[0])}) ${where(url.searchParams)} RETURNING 1) SELECT count(*) FROM u;`);
      if (out === "0") return json(403, { message: "new row violates row-level security policy", code: "42501" });
    } else return json(405, { message: "method" });
    writes.push({ method: req.method(), table: t[1] });
    return route.fulfill({ status: 201, body: "" });
  } catch (e) {
    const message = pgError(e);
    writes.push({ method: req.method(), table: t[1], error: message });
    return json(message.includes("row-level security") ? 403 : 400, { message, code: "P0001" });
  }
}

const now = Math.floor(Date.now() / 1000);
const user = { id: USER_ID, aud: "authenticated", role: "authenticated", email: "subscriber@example.invalid",
  app_metadata: { provider: "email" }, user_metadata: {}, created_at: new Date().toISOString() };
const session = { access_token: "e2e.e2e.e2e", token_type: "bearer", expires_in: 86400, expires_at: now + 86400, refresh_token: "e2e", user };

const server = spawn(`${ROOT}node_modules/.bin/vite`, ["preview", "--port", "4180", "--strictPort", "--host", "127.0.0.1"], { cwd: ROOT, stdio: "inherit" });
const BASE = "http://127.0.0.1:4180";
let up = false;
for (let i = 0; i < 80 && !up; i++) { try { up = (await fetch(BASE)).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
if (!up) { server.kill(); throw new Error("vite preview did not start"); }

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };
// Fails a page that is wider than the screen and names the elements that stick out.
const noSideScroll = async (page, label) => {
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > vw + 1 && !e.closest("[data-radix-portal],[role=dialog]"))
      .filter((e) => ![...e.children].some((c) => c.getBoundingClientRect().right > vw + 1))
      .slice(0, 4).map((e) => `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}.${String(e.className).split(" ").slice(0, 4).join(".")} → ${Math.round(e.getBoundingClientRect().right)}px`);
    return { doc: document.documentElement.scrollWidth, vw, wide };
  });
  check(`${label} fits the screen width`, r.doc <= r.vw + 1, `${r.doc}px content in a ${r.vw}px viewport${r.wide.length ? "; " + r.wide.join(" | ") : ""}`);
};
const dbProfile = () => JSON.parse(psql(`SELECT coalesce(to_jsonb(p), 'null') FROM public.applicant_profiles p WHERE company_id = '${COMPANY_ID}'`) || "null");

const browser = await chromium.launch();
let page;
try {
  // E2E_MOBILE=1 runs the same journey on a phone-sized touch screen.
  const mobile = process.env.E2E_MOBILE === "1";
  const ctx = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 1000 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
  await ctx.addInitScript(([key, s]) => localStorage.setItem(key, JSON.stringify(s)), [`sb-${REF}-auth-token`, session]);
  await ctx.route(`${SUPABASE}/**`, handle);
  page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // 1. Empty profile: readiness starts at 0% and says what's missing.
  await page.goto(`${BASE}/companies/${COMPANY_ID}`);
  await page.getByTestId("funding-profile").waitFor({ timeout: 20000 });
  check("Funding profile opens for the organization", await page.getByRole("tab", { name: "Funding profile" }).getAttribute("data-state") === "active");
  await noSideScroll(page, "Funding profile page");
  check("Readiness starts at 0% for an empty profile", (await page.getByTestId("readiness-score").innerText()) === "0%");
  await page.screenshot({ path: `${OUT}/p01-empty-profile.png` });

  // 2. Assistant: suggestions carry quotes from the site; invented facts never appear.
  await page.getByRole("button", { name: "Fill from website" }).click();
  await page.getByRole("button", { name: "Read and suggest" }).click();
  await page.getByTestId("assistant-result").waitFor();
  const dialogText = await page.getByTestId("assistant-result").innerText();
  check("Assistant reads the organization's own pages", /Read 6 page/.test(dialogText), dialogText.split("\n")[0]);
  check("Suggestions show the exact words they came from", dialogText.includes("“custom merchandise, printed materials, corporate gifts, and branded apparel”"));
  check("Invented facts (GSA schedule, woman-owned certification) are not offered", !/GSA|woman-owned business|999999/i.test(dialogText));
  check("Discarded suggestions are disclosed", /discarded because the quoted words weren't found/.test(dialogText));
  check("Identifiers, revenue and certifications are listed as needing confirmation", /EIN · UEI · Washington UBI/.test(dialogText));
  await page.screenshot({ path: `${OUT}/p02-assistant-suggestions.png` });
  const box = await page.getByRole("dialog").boundingBox();
  const vw = page.viewportSize().width;
  check("Assistant dialog fits the screen width", !!box && box.x >= 0 && box.x + box.width <= vw + 1, box ? `${Math.round(box.x)}–${Math.round(box.x + box.width)} of ${vw}px` : "no dialog");
  for (const name of ["Branding, printing and promotional products", "Scrubs, uniforms and nursing essentials", "Academy and corporate training",
    "Healthcare and care organizations", "Universities and schools", "Professional development"]) {
    await page.getByTestId("assistant-result").locator("label").filter({ hasText: name }).first().locator("button[role=checkbox]").click();
  }
  const naicsPick = assistant.naics[0];
  if (naicsPick) await page.getByTestId("assistant-result").locator("label").filter({ hasText: naicsPick.code }).first().locator("button[role=checkbox]").click();
  await page.getByRole("button", { name: /^Add \d+ to profile$/ }).click();
  const services = await page.locator("#pf-services").inputValue();
  check("Accepted services fill the profile (not yet saved)", services.includes("• Branding, printing and promotional products") && dbProfile() === null, services.replace(/\n/g, " | "));

  // 3. Location by ZIP → Census county.
  await page.locator("#pf-zip").fill("98004");
  await page.locator("#pf-city").click();
  await page.getByText("King County, WA").first().waitFor();
  check("ZIP 98004 resolves to King County, WA", true);
  await page.getByRole("checkbox", { name: "Small business" }).click();

  // 4. Codes: recommendations come from the official lists; an invented code is refused.
  await page.getByRole("button", { name: "Recommend codes from my services" }).click();
  await page.getByTestId("code-recommendations").waitFor();
  const recText = await page.getByTestId("code-recommendations").innerText();
  check("NAICS recommendations cite Census index entries", /Census index:/.test(recText), recText.split("\n").slice(1, 4).join(" | "));
  await page.getByLabel("Add a code").fill("999999");
  await page.getByLabel("Add a code").press("Enter");
  await page.getByText("999999 isn't a 6-digit 2022 NAICS code").waitFor();
  check("An invented NAICS code is refused", true);
  await page.getByLabel("Add a code").fill("541611");
  await page.getByLabel("Add a code").press("Enter");
  await page.getByTestId("codes").getByText("Administrative Management and General Management Consulting Services").waitFor();
  check("A valid NAICS code is added with its official title", true);

  // 5. Registrations: status only, official links.
  const vendorRow = page.getByTestId("reg-state_vendor");
  check("Readiness links go to the official issuer", (await vendorRow.locator("a").getAttribute("href")) === "https://pr-webs-vendor.des.wa.gov/");
  for (const [key, label] of [["state_vendor", "Active"], ["sam", "Don't have it"], ["ein", "Active"], ["state_business_registration", "Active"], ["login_gov", "In progress"], ["uei", "Don't have it"]]) {
    await page.getByTestId(`reg-${key}`).getByRole("combobox").click();
    await page.getByRole("option", { name: label, exact: true }).click();
  }
  await page.getByRole("button", { name: "Save profile" }).first().click();
  await page.getByText("Funding profile saved").waitFor();
  const saved = dbProfile();
  check("Profile saved through RLS with validated codes", !!saved && saved.naics_codes.includes("541611") && saved.hq_county_fips === "53033",
    JSON.stringify({ naics: saved?.naics_codes, psc: saved?.psc_codes, county: saved?.hq_county_fips }));
  check("Accepted website facts keep their source page and quote",
    saved?.field_provenance?.services_summary?.source === "website" && saved?.field_provenance?.services_summary?.confirmed === true && !!saved?.field_provenance?.services_summary?.citation,
    JSON.stringify(saved?.field_provenance?.services_summary));
  check("No identifiers or ownership were stored", saved?.ownership.length === 0 && !JSON.stringify(saved).match(/\b\d{2}-\d{7}\b/));
  const score = await page.getByTestId("readiness-score").innerText();
  check("Readiness rises as the profile is completed", Number(score.replace("%", "")) >= 70, score);
  await page.screenshot({ path: `${OUT}/p03-profile-saved.png`, fullPage: true });

  // 6. Eligibility on a real Washington WEBS solicitation.
  const opp = psql(`SELECT id || '|' || title FROM public.funding_opportunities WHERE opportunity_kind = 'contract'
    ORDER BY (title ~* '\\m(promotional|printing|print|uniforms?|apparel|branded)\\M') DESC, (title ~* '\\m(training|consulting|marketing)\\M') DESC, close_date LIMIT 1`);
  const [oppId, oppTitle] = opp.split("|");
  await page.goto(`${BASE}/discover/${oppId}`);
  await page.getByTestId("eligibility-overall").waitFor({ timeout: 20000 });
  const overall = await page.getByTestId("eligibility-overall").getAttribute("data-overall");
  const vendor = await page.getByTestId("check-registration:state_vendor").getAttribute("data-status").catch(() => null);
  const sql = JSON.parse(asUser(`SELECT public.assess_eligibility('${COMPANY_ID}', '${oppId}')`));
  check("Eligibility panel shows the database's deterministic result", overall === sql.overall, `${oppTitle.slice(0, 60)} → ${overall}`);
  check("WEBS vendor registration counts as met once marked active", vendor === "pass", String(vendor));
  check("Panel never promises an award", /funder decides eligibility and awards/.test(await page.getByTestId("eligibility").innerText()));
  await page.getByTestId("eligibility").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/p04-eligibility.png` });

  // 7. Individuals: no business registrations asked; profile kind persists.
  await page.goto(`${BASE}/companies/${COMPANY_ID}`);
  await page.getByTestId("funding-profile").waitFor();
  await page.getByRole("radio", { name: /An individual/ }).click();
  await page.waitForFunction(() => !document.querySelector("[data-testid=reg-sam]"));
  check("Individual profiles don't ask for business registrations", await page.getByTestId("reg-sam").count() === 0 && await page.getByTestId("readiness-naics").count() === 0);
  check("Profile kind is stored on the organization", psql(`SELECT profile_kind FROM public.companies WHERE id = '${COMPANY_ID}'`) === "individual");
  await page.getByRole("radio", { name: /An organization/ }).click();
  await page.getByTestId("reg-sam").waitFor();

  // 8. Recommendations (Phase 7): saving the profile re-ranked this organization; the page shows the database's matches.
  const refreshCall = rpcLog.find((r) => r.fn === "refresh_my_matches");
  check("Saving the profile refreshes recommendations", !!refreshCall && !refreshCall.error, JSON.stringify(refreshCall));
  const dbMatches = JSON.parse(psql(`SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.opportunity_id, 'tier', m.tier, 'score', m.score, 'title', o.title) ORDER BY m.score DESC), '[]')
    FROM public.profile_matches m JOIN public.funding_opportunities o ON o.id = m.opportunity_id
   WHERE m.company_id = '${COMPANY_ID}' AND m.is_current AND m.status <> 'dismissed'`));
  await page.goto(`${BASE}/recommendations`);
  await page.getByTestId("match").first().waitFor({ timeout: 20000 });
  const cards = page.getByTestId("match");
  const shown = await cards.count();
  check("Recommendations page lists the organization's current matches", shown === dbMatches.length && shown > 0, `${shown} shown, ${dbMatches.length} in database`);
  const shownTiers = new Set(await cards.evaluateAll((els) => els.map((e) => e.getAttribute("data-tier"))));
  check("Every card carries the tier the matcher assigned", [...shownTiers].every((t) => dbMatches.some((m) => m.tier === t)), [...shownTiers].join(", "));
  const firstText = await cards.first().innerText();
  check("Top card explains why it matched", /Matches your work|Related terms|NAICS/.test(firstText), firstText.split("\n").slice(0, 6).join(" | "));
  const briefing = await page.getByTestId("briefing").innerText().catch(() => "");
  check("Daily briefing renders with ready-to-apply, deadlines and registration gaps", /Ready to apply/i.test(briefing) && /Closing in the next 14 days/i.test(briefing) && /Registrations that would unlock/i.test(briefing),
    briefing.split("\n").slice(0, 3).join(" | "));
  const gapLinks = await page.getByTestId("briefing-gaps").locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  check("Registration links point to official .gov sites", gapLinks.every((h) => /^https:\/\/[^/]*\.gov(\/|$)/.test(h ?? "")), gapLinks.join(" "));
  check("Page never promises an award", !/guarantee/i.test(await page.locator("main").innerText()) && /Funders decide eligibility and awards/.test(await page.locator("main").innerText()));
  await page.screenshot({ path: `${OUT}/p05-recommendations.png` });

  const firstTitle = await cards.first().locator("a").first().innerText();
  const firstId = dbMatches.find((m) => m.title === firstTitle)?.id;
  await cards.first().getByRole("button", { name: "Dismiss" }).click();
  await page.waitForFunction((n) => document.querySelectorAll("[data-testid=match]").length === n, shown - 1);
  check("Dismissing hides the card and is stored through RLS",
    !!firstId && psql(`SELECT status FROM public.profile_matches WHERE company_id = '${COMPANY_ID}' AND opportunity_id = '${firstId}'`) === "dismissed", firstTitle.slice(0, 60));
  await page.getByLabel("Show dismissed").click();
  await page.waitForFunction((n) => document.querySelectorAll("[data-testid=match]").length === n, shown);
  check("Dismissed matches can be shown again", true);
  await page.getByRole("button", { name: "Refresh now" }).click();
  await page.getByText(/refreshed less than 5 minutes ago/).waitFor();
  check("Manual refresh is rate-limited (cost control)", true);
  const scoreTamper = (() => { try { asUser(`UPDATE public.profile_matches SET score = 100 WHERE company_id = '${COMPANY_ID}'; SELECT 1;`); return "allowed"; } catch (e) { return pgError(e); } })();
  check("Subscribers can't change their own scores", /permission denied/.test(scoreTamper), scoreTamper);

  // 8b. AI review (stage 2) as the match-review worker stores it: shown on the card, reorders only inside its tier.
  const partner = JSON.parse(psql(`SELECT to_jsonb(x) FROM (SELECT m.opportunity_id AS id, o.title FROM public.profile_matches m JOIN public.funding_opportunities o ON o.id = m.opportunity_id
     WHERE m.company_id = '${COMPANY_ID}' AND m.is_current AND m.status <> 'dismissed' AND m.tier = 'partner' ORDER BY m.score ASC LIMIT 1) x`));
  psql(`SELECT public.record_ai_review('${COMPANY_ID}', '${partner.id}', ${lit(JSON.stringify({ relevance: "strong", explanation: "The listing asks for the printing and branded products you already sell.", evidence: ["printing"], concerns: ["Confirm trademark licensing"], adjust: 10, model: "scripted" }))}::jsonb)`);
  await page.getByLabel("Show dismissed").click(); // back to the default view
  await page.reload();
  await page.getByTestId("ai-review").first().waitFor({ timeout: 20000 });
  const aiCard = page.getByTestId("match").filter({ has: page.getByTestId("ai-review") });
  const aiText = await aiCard.innerText();
  check("AI review is shown with its evidence and the eligibility disclaimer", /AI review · strong fit · ranking \+10/.test(aiText) && /eligibility is decided by the rules above, not by AI/.test(aiText) && /Based on: “printing”/.test(aiText), aiText.split("\n").slice(0, 2).join(" | "));
  check("AI review never changes the tier", (await aiCard.getAttribute("data-tier")) === "partner");
  const order = await page.getByTestId("match").evaluateAll((els) => els.map((e) => e.getAttribute("data-tier")));
  // Same ranks as src/lib/matching.ts: grants and contracts share one list, ordered by rank.
  const TIER_RANK = { high_priority: 0, go: 0, good_possibility: 1, prepare: 1, partner: 2, subcontract: 2, long_shot: 3, not_eligible: 4, no_go: 4 };
  const firstPartner = order.indexOf("partner");
  const aiIndex = await page.getByTestId("match").evaluateAll((els) => els.findIndex((e) => e.querySelector("[data-testid=ai-review]")));
  check("AI nudge moves the match up within its tier only", aiIndex >= firstPartner && order[aiIndex] === "partner" && order.slice(0, firstPartner).every((t) => (TIER_RANK[t] ?? 9) < TIER_RANK.partner), `position ${aiIndex}, first partner ${firstPartner}, order ${order.join(",")}`);
  await aiCard.screenshot({ path: `${OUT}/p05b-ai-review.png` });

  // 9. Daily briefing schedule: founder default 06:00 Pacific; the subscriber changes it; DST-aware next delivery.
  await page.goto(`${BASE}/settings`);
  await page.getByTestId("briefing-next").waitFor({ timeout: 20000 });
  const nextDefault = await page.getByTestId("briefing-next").innerText();
  check("Default briefing is 6:00 AM Pacific", /6:00 AM P[SD]T/.test(nextDefault), nextDefault);
  await page.getByRole("combobox", { name: "Delivery time" }).click();
  await page.getByRole("option", { name: "7:30 AM", exact: true }).click();
  await page.getByRole("combobox", { name: "Time zone" }).click();
  await page.getByRole("option", { name: "Eastern (New York)" }).click();
  await page.getByRole("button", { name: "Save schedule" }).click();
  await page.getByText("Briefing schedule saved").waitFor();
  const stored = psql(`SELECT briefing_timezone || ' ' || to_char(briefing_local_time, 'HH24:MI') FROM public.profiles WHERE id = '${USER_ID}'`);
  await page.waitForFunction(() => /7:30 AM E[SD]T/.test(document.querySelector("[data-testid=briefing-next]")?.textContent ?? ""));
  check("Schedule saved through RLS and shown in the subscriber's zone", stored === "America/New_York 07:30", `${stored} · ${await page.getByTestId("briefing-next").innerText()}`);
  await page.getByTestId("briefing-settings").screenshot({ path: `${OUT}/p06-briefing-settings.png` });
  psql(`UPDATE public.profiles SET briefing_timezone = 'America/Los_Angeles', briefing_local_time = '06:00' WHERE id = '${USER_ID}'`);

  check("No browser errors", errors.length === 0, errors.join(" | "));
} catch (e) {
  check("Run completed", false, String(e.message ?? e).split("\n")[0]);
  await page?.screenshot({ path: `${OUT}/failure.png`, fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  server.kill();
}
writeFileSync(`${OUT}/profile-e2e-results.json`, JSON.stringify({ results, rpc: rpcLog.map((r) => r.fn), writes }, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} profile UI checks passed`);
process.exit(failed ? 1 : 0);
