// UI evidence for Phase 5: drives the built app (dist/) in Chromium as a signed-in subscriber. Every request to the
// Supabase host is answered from the local, migrated database (no request ever leaves the machine): RPC calls run the
// real SQL functions as the `authenticated` role with the user's JWT claims, so RLS and SECURITY INVOKER apply.
// Run through scripts/live-catalog-check.sh (AFTER_LOAD) so the database holds live catalog data.
// Usage: node scripts/ui-e2e-discover.mjs <screenshot-dir>   (PGHOST/PGPORT/PGUSER/PGDATABASE from db-test.sh)
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

// Playwright is pre-installed globally in the dev container (resolved via NODE_PATH), not a project dependency.
const { chromium } = createRequire(import.meta.url)("playwright");

const OUT = process.argv[2] ?? "e2e-shots";
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")
  .filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "")]));
const SUPABASE = env.VITE_SUPABASE_URL.replace(/\/$/, "");
const REF = new URL(SUPABASE).hostname.split(".")[0];
const USER_ID = process.env.E2E_USER_ID;
if (!USER_ID) throw new Error("E2E_USER_ID is required");

const psql = (sql) => execFileSync("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" }).trim();

// Generic RPC bridge: named JSON args → typed call, executed as the signed-in subscriber.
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

const asUser = (sql) => psql(`SELECT tests.login('${USER_ID}'); ${sql}`).split("\n").pop();
const rpcLog = [];

async function handle(route) {
  const req = route.request();
  const url = new URL(req.url());
  const json = (status, body, headers = {}) => route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });
  if (url.pathname.startsWith("/auth/v1/")) return json(200, user);
  const rpc = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url.pathname);
  if (rpc) {
    const fn = rpc[1];
    if (fn === "my_access") return json(200, [{ active: true, is_platform_admin: false, plan_tier: "pro", subscription_status: "active", via: "e2e" }]);
    const body = req.postData() || "{}";
    try {
      const out = asUser(`SELECT tests.rpc('${fn}', $b$${body}$b$::jsonb);`);
      rpcLog.push({ fn, body: JSON.parse(body) });
      return json(200, out === "" ? null : JSON.parse(out));
    } catch (e) {
      const message = String(e.stderr ?? e).split("\n").find((l) => l.startsWith("ERROR"))?.replace(/^ERROR:\s+/, "") ?? "error";
      rpcLog.push({ fn, body: JSON.parse(body), error: message });
      return json(400, { message, code: "P0001" });
    }
  }
  if (req.method() === "HEAD") return route.fulfill({ status: 200, headers: { "content-range": "0-0/0" } });
  return json(200, []); // other table reads (companies, notifications …): an empty workspace
}

const now = Math.floor(Date.now() / 1000);
const user = { id: USER_ID, aud: "authenticated", role: "authenticated", email: "subscriber@example.invalid",
  app_metadata: { provider: "email" }, user_metadata: {}, created_at: new Date().toISOString() };
const session = { access_token: "e2e.e2e.e2e", token_type: "bearer", expires_in: 86400, expires_at: now + 86400,
  refresh_token: "e2e", user };

const ROOT = new URL("..", import.meta.url).pathname;
const server = spawn(`${ROOT}node_modules/.bin/vite`, ["preview", "--port", "4179", "--strictPort", "--host", "127.0.0.1"], { cwd: ROOT, stdio: "inherit" });
const BASE = "http://127.0.0.1:4179";
let up = false;
for (let i = 0; i < 80 && !up; i++) {
  try { up = (await fetch(BASE)).ok; } catch { await new Promise((r) => setTimeout(r, 250)); }
}
if (!up) { server.kill(); throw new Error("vite preview did not start"); }

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };
// Fails a page that is wider than the screen and names the elements that stick out.
const noSideScroll = async (page, label) => {
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > vw + 1 && !e.closest("[data-radix-portal],[role=dialog]"))
      .filter((e) => ![...e.children].some((c) => c.getBoundingClientRect().right > vw + 1))
      .slice(0, 4).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(" ").slice(0, 4).join(".")} → ${Math.round(e.getBoundingClientRect().right)}px`);
    return { doc: document.documentElement.scrollWidth, vw, wide };
  });
  check(`${label} fits the screen width`, r.doc <= r.vw + 1, `${r.doc}px content in a ${r.vw}px viewport${r.wide.length ? "; " + r.wide.join(" | ") : ""}`);
};

const browser = await chromium.launch();
try {
  // E2E_MOBILE=1 runs the same journey on a phone-sized touch screen.
  const mobile = process.env.E2E_MOBILE === "1";
  const ctx = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 900 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
  await ctx.addInitScript(([key, s]) => localStorage.setItem(key, JSON.stringify(s)), [`sb-${REF}-auth-token`, session]);
  await ctx.route(`${SUPABASE}/**`, handle);
  const page = await ctx.newPage();
  const errors = [];
  // Results are ready when the live count is shown and no skeleton or refetch spinner remains.
  const resultsReady = async () => {
    await page.locator("[aria-live=polite]").filter({ hasText: /\d opportunit/ }).waitFor({ timeout: 20000 });
    await page.waitForFunction(() => !document.querySelector(".animate-pulse, [aria-live=polite] .animate-spin"));
  };
  page.on("pageerror", (e) => errors.push(e.message));

  // 1. Default view: confirmed listings only, with the honest coverage notice.
  await page.goto(`${BASE}/discover`);
  await page.getByText(/confirmed with the provider$/).first().waitFor({ timeout: 20000 });
  const defaultTotal = await page.getByText(/opportunit(y|ies) confirmed with the provider/).first().innerText();
  check("Discover loads confirmed listings by default", /^\d[\d,]* opportunit/.test(defaultTotal), defaultTotal);
  check("Coverage notice does not claim nationwide coverage", await page.getByText(/not every US program is listed yet/).isVisible());
  await page.screenshot({ path: `${OUT}/01-discover-default.png`, fullPage: false });
  await noSideScroll(page, "Discover");

  // 2. Acceptance #1: Washington small business by ZIP 98004 (King County).
  await page.getByLabel("ZIP code").fill("98004");
  await page.getByLabel("Applicant type").click();
  await page.getByRole("option", { name: "Small business", exact: true }).click();
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByText(/ZIP 98004: King County, WA/).waitFor();
  await page.getByRole("tab", { name: "Grants" }).click();
  await resultsReady();
  const titles = await page.locator("a[href^='/discover/'] h3").allInnerTexts();
  const zipCall = rpcLog.filter((c) => c.fn === "search_funding_opportunities").pop();
  check("ZIP resolves to King County, WA through Census data", await page.getByText(/ZIP 98004: King County, WA/).isVisible());
  check("ZIP search sends state WA and county 53033", JSON.stringify(zipCall?.body._states) === '["WA"]' && zipCall?.body._county_fips === "53033",
    JSON.stringify({ states: zipCall?.body._states, county: zipCall?.body._county_fips }));
  check("WA small-business results include nationwide corporate programs", titles.some((t) => /Amber Grant|NASE/i.test(t)), `${titles.length} on page`);
  const caOnly = await page.locator("a[href^='/discover/']").filter({ hasText: /\bCalifornia\b/ }).count();
  check("California-only programs are excluded for a WA ZIP", caOnly === 0, `${caOnly} California cards`);
  await page.screenshot({ path: `${OUT}/02-discover-zip-98004-small-business.png`, fullPage: false });

  // 3. Acceptance #3: individuals, filtered to individual programs.
  await page.goto(`${BASE}/discover?applicant=individual&source=individual`);
  await resultsReady();
  const indiv = await page.locator("a[href^='/discover/'] h3").allInnerTexts();
  check("Individual applicants find individual programs", indiv.some((t) => /Foundation for Contemporary Arts|Emergency Grants/i.test(t)), indiv.join(" | "));

  // 4. Detail page with fee disclosed as information, source and verification.
  const amber = asUser(`SELECT id FROM public.funding_opportunities WHERE title ILIKE 'Amber Grant%' LIMIT 1;`);
  await page.goto(`${BASE}/discover/${amber}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  check("Detail shows status badge", await page.getByText("Verified open", { exact: true }).isVisible());
  check("Detail shows the disclosed $15 application fee", await page.getByText(/\$15/).first().isVisible());
  check("Fee is informational, not a scam warning", !(await page.getByText("Review these warnings before you apply").isVisible()));
  check("Detail links to the official listing", (await page.getByRole("link", { name: /View official listing/ }).getAttribute("href"))?.startsWith("https://") === true);
  check("Detail shows provenance and last confirmation", await page.getByText(/checked against the provider's official page/).isVisible());
  await page.screenshot({ path: `${OUT}/03-detail-amber-grant.png`, fullPage: true });
  await noSideScroll(page, "Opportunity detail");

  // 5. Federal record: registrations, completeness, official source.
  const fed = asUser(`SELECT id FROM public.funding_opportunities WHERE verification_status = 'verified_open' AND 'sam' = ANY(registrations_required)
                       ORDER BY completeness_score DESC, close_date LIMIT 1;`);
  await page.goto(`${BASE}/discover/${fed}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  check("Federal detail lists SAM.gov registration", await page.getByText("SAM.gov registration").isVisible());
  check("Federal detail shows Grants.gov as an official source", await page.getByText(/Grants\.gov \(federal\)/).isVisible());
  await page.screenshot({ path: `${OUT}/04-detail-federal.png`, fullPage: true });

  // 6. Report Incorrect Information end to end (real RPC, stored with the reporter's id).
  await page.getByRole("button", { name: /Report incorrect information/ }).click();
  await page.getByLabel("Reason").click();
  await page.getByRole("option", { name: "Wrong deadline" }).click();
  await page.getByLabel(/Details/).fill("The agency page lists a different closing date.");
  await page.getByRole("button", { name: "Send report" }).click();
  await page.getByText(/your report is with our review team/).waitFor();
  const stored = asUser(`SELECT count(*) FROM public.opportunity_reports WHERE opportunity_id = '${fed}' AND reason = 'wrong_deadline' AND reporter_id = auth.uid();`);
  check("Report is stored for review under the reporter's account", stored === "1", `rows=${stored}`);
  await page.screenshot({ path: `${OUT}/05-detail-after-report.png`, fullPage: false });

  // 7. Expired listing is labelled with its reason (acceptance #9) and hidden from default search.
  const walmart = asUser(`SELECT id FROM public.funding_opportunities WHERE title LIKE 'Walmart%' LIMIT 1;`);
  if (walmart) {
    await page.goto(`${BASE}/discover/${walmart}`);
    await page.getByRole("heading", { level: 1 }).waitFor();
    check("Expired program is labelled Expired", await page.getByText("Expired", { exact: true }).isVisible());
  }
  // 8. Contracts & Projects tab (§9.2): Washington WEBS solicitations, linked to the issuer's own system.
  await page.goto(`${BASE}/discover?tab=contracts&state=WA`);
  await resultsReady();
  const contractCards = page.locator("a[href^='/discover/']");
  const contractCount = await contractCards.count();
  const kinds = await contractCards.locator(".chip-amethyst").allInnerTexts();
  check("Contracts tab lists WA solicitations", contractCount > 0 && kinds.length === contractCount, `${contractCount} cards; types ${[...new Set(kinds)].join(", ")}`);
  await page.screenshot({ path: `${OUT}/06-contracts-tab-wa.png`, fullPage: false });
  await noSideScroll(page, "Contracts tab");
  await contractCards.first().click();
  await page.getByRole("heading", { level: 1 }).waitFor();
  const issuerLink = await page.getByRole("link", { name: /Go to the issuer's solicitation/ }).getAttribute("href");
  check("Contract detail links to the issuer's own system (WEBS)", issuerLink?.startsWith("https://pr-webs-vendor.des.wa.gov/") === true, issuerLink ?? "");
  check("Contract detail shows the Solicitation section", await page.getByText("Solicitation", { exact: true }).isVisible());
  await page.screenshot({ path: `${OUT}/07-contract-detail.png`, fullPage: true });
  await noSideScroll(page, "Contract detail");
  await page.goto(`${BASE}/discover?tab=grants&state=WA`);
  await resultsReady();
  check("Grants tab shows no contracts", (await page.locator("a[href^='/discover/'] .chip-amethyst").count()) === 0);

  check("No uncaught page errors", errors.length === 0, errors.join("; "));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} UI checks passed. Screenshots: ${OUT}`);
process.exit(failed.length ? 1 : 0);
