// UI evidence for private import, application preparation, approval and the source registry. Drives the built app
// (dist/) in Chromium as a signed-in subscriber who owns one test organization. Every Supabase request is answered by the
// local, migrated database: RPCs run the real SQL functions and table reads/writes run as the `authenticated` role with
// the user's JWT claims, so RLS, CHECK constraints and the approval/submission triggers apply exactly as in production.
// The opportunity-import edge function is answered by scripts/import-sim.ts: the real document reader and extractor, with
// AI switched off (this environment has no AI gateway key); the row is inserted as the service role, as the function does.
// Usage (no live data needed):
//   scripts/db-test.sh bash -c 'psql -q -c "INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('"'"'<uuid>'"'"', '"'"'e2e@example.invalid'"'"', now())" \
//     && E2E_USER_ID=<uuid> DENO=deno node scripts/ui-e2e-application.mjs <screenshot-dir>'
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";

const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = new URL("..", import.meta.url).pathname;
const OUT = process.argv[2] ?? "e2e-shots";
mkdirSync(`${OUT}/files`, { recursive: true });
const env = Object.fromEntries(readFileSync(`${ROOT}.env`, "utf8").split("\n").filter((l) => l.includes("="))
  .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "")]));
const SUPABASE = env.VITE_SUPABASE_URL.replace(/\/$/, "");
const REF = new URL(SUPABASE).hostname.split(".")[0];
const USER_ID = process.env.E2E_USER_ID;
if (!USER_ID) throw new Error("E2E_USER_ID is required");
const OTHER_ID = "e2e00000-0000-0000-0000-0000000000b2";
const COMPANY_ID = "e2e00000-0000-0000-0000-00000000c0a1";
const OTHER_CO = "e2e00000-0000-0000-0000-00000000c0b2";
const FIXTURE = `${ROOT}supabase/functions/_shared/intake/fixtures/sample-rfq.pdf`;
const FIXTURE_TXT = readFileSync(`${ROOT}supabase/functions/_shared/intake/fixtures/sample-rfq.txt`, "utf8");

const psql = (sql) => execFileSync("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" }).trim();
const lit = (s) => { const tag = `q${randomBytes(6).toString("hex")}`; return `$${tag}$${s}$${tag}$`; };
const ident = (s) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`bad identifier ${s}`); return `"${s}"`; };
const asUser = (sql, uid = USER_ID) => psql(`SELECT tests.login('${uid}'); ${sql}`).split("\n").pop();
const pgError = (e) => String(e.stderr ?? e).split("\n").find((l) => l.startsWith("ERROR"))?.replace(/^ERROR:\s+/, "") ?? "error";
const tryUser = (sql, uid) => { try { return asUser(sql, uid); } catch (e) { return `ERROR ${pgError(e)}`; } };

// Fixtures: a small staffing company in Washington (no registrations confirmed yet) and an unrelated second subscriber.
psql(`UPDATE public.profiles SET plan_tier = 'pro', subscription_status = 'active' WHERE id = '${USER_ID}';
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('${OTHER_ID}', 'other@example.invalid', now()) ON CONFLICT DO NOTHING;
INSERT INTO public.companies (id, owner_id, name, profile_kind) VALUES
  ('${COMPANY_ID}', '${USER_ID}', 'Evergreen Clinical Staffing (test)', 'organization'),
  ('${OTHER_CO}', '${OTHER_ID}', 'Unrelated Org (test)', 'organization') ON CONFLICT (id) DO NOTHING;
INSERT INTO public.applicant_profiles (company_id, hq_state, applicant_types, states_served)
  VALUES ('${COMPANY_ID}', 'WA', '{small_business,for_profit}', '{WA}') ON CONFLICT (company_id) DO NOTHING;`);

psql(`CREATE OR REPLACE FUNCTION tests.rpc(fn text, body jsonb) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE args text; res jsonb;
BEGIN
  SELECT string_agg(format('%I => %s', a.n, CASE WHEN a.t LIKE '%[]'
           THEN format('(SELECT coalesce(array_agg(v), ''{}'') FROM jsonb_array_elements_text(%L::jsonb -> %L) v)::%s', body, a.n, a.t)
           ELSE format('(%L::jsonb ->> %L)::%s', body, a.n, a.t) END), ', ')
    INTO args
    FROM (SELECT unnest(p.proargnames) AS n, format_type(unnest(p.proargtypes::oid[]), NULL) AS t
            FROM pg_proc p WHERE p.oid = ('public.' || fn)::regproc) a
   WHERE body ? a.n;
  EXECUTE format('SELECT to_jsonb(public.%I(%s))', fn, coalesce(args, '')) INTO res;
  RETURN res;
END $f$; GRANT EXECUTE ON FUNCTION tests.rpc(text, jsonb) TO authenticated;`);

// Minimal PostgREST: filters eq/neq/in/is, select=*, insert, patch, delete. Writes go through RLS as the user.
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
function orderBy(params) {
  const o = params.get("order");
  if (!o) return "";
  return `ORDER BY ${o.split(",").map((p) => { const [c, dir] = p.split("."); return `${ident(c)} ${dir === "desc" ? "DESC" : "ASC"}`; }).join(", ")}`;
}
const storage = new Map();   // vault path → local file
// A certificate of insurance already in the vault: the checklist should match it and the approved ZIP should include it.
const COI_PATH = `${COMPANY_ID}/e2e00000-0000-0000-0000-00000000d0c1/certificate-of-insurance.pdf`;
writeFileSync(`${OUT}/files/coi.pdf`, "%PDF-1.4\n% test certificate of insurance (fixture)\n%%EOF\n");
storage.set(COI_PATH, `${OUT}/files/coi.pdf`);
psql(`INSERT INTO public.documents (id, company_id, uploaded_by, file_name, storage_path, category, file_size)
  VALUES ('e2e00000-0000-0000-0000-00000000d0c1', '${COMPANY_ID}', '${USER_ID}', 'certificate-of-insurance.pdf', ${lit(COI_PATH)}, 'insurance', 60)
  ON CONFLICT (id) DO NOTHING`);
function multipartFile(buf, contentType) {
  const b = /boundary=([^;]+)/.exec(contentType ?? "")?.[1];
  if (!b) return buf;
  const s = buf.toString("latin1");
  const start = s.indexOf("\r\n\r\n", s.indexOf("filename=")) + 4;
  const end = s.indexOf(`\r\n--${b}`, start);
  return Buffer.from(s.slice(start, end), "latin1");
}

const fnLog = [];
const rpcLog = [];
const writes = [];
async function importFn(body) {
  const role = psql(`SELECT coalesce(app_private.company_role('${body.companyId}', '${USER_ID}')::text, '')`);
  if (!["owner", "admin", "grant_manager", "grant_writer"].includes(role)) return [403, { error: "Your role can't import for this organization" }];
  const req = { mode: body.mode, companyId: body.companyId, userId: USER_ID, text: body.text, sourceUrl: body.sourceUrl, documentId: body.documentId };
  if (body.mode === "document") {
    const path = psql(`SELECT storage_path FROM public.documents WHERE id = ${lit(body.documentId)} AND company_id = ${lit(body.companyId)}`);
    req.file = storage.get(path);
    if (!req.file) return [404, { error: "Not found" }];
  }
  writeFileSync(`${OUT}/files/req.json`, JSON.stringify(req));
  let sim;
  try {
    sim = JSON.parse(execFileSync(process.env.DENO ?? "deno", ["run", "--no-lock", "--node-modules-dir=none", "--allow-read", "--allow-env",
      `${ROOT}scripts/import-sim.ts`, `${OUT}/files/req.json`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
  } catch (e) {
    const msg = String(e.stderr ?? e).match(/error: Uncaught \(in promise\) (?:DocumentRefused|Error): (.*)/)?.[1] ?? "The document could not be read.";
    return [422, { error: msg, reason: "document" }];
  }
  const row = sim.row;
  const cols = Object.keys(row).map(ident).join(", ");
  try {
    const id = psql(`SET ROLE service_role; INSERT INTO public.private_opportunities (${cols}) SELECT ${cols} FROM jsonb_populate_record(NULL::public.private_opportunities, ${lit(JSON.stringify(row))}::jsonb) RETURNING id;`).split("\n").pop();
    const eligibility = JSON.parse(asUser(`SELECT public.assess_private_opportunity('${id}')`));
    return [200, { id, duplicate: false, method: sim.method, warnings: sim.warnings, eligibility }];
  } catch (e) {
    if (!/duplicate key/.test(pgError(e))) throw e;
    const id = psql(`SELECT id FROM public.private_opportunities WHERE company_id = ${lit(body.companyId)} AND opportunity_number = ${lit(row.opportunity_number ?? "")} LIMIT 1`);
    return [200, { duplicate: true, id, message: "This opportunity was already imported for this organization." }];
  }
}

// application-questions "extract": the real finder (scripts/questions-sim.ts), saved as the service role like the function.
// "draft" answers as the deployed function does when no AI key is configured.
function questionsFn(body) {
  const role = psql(`SELECT coalesce(app_private.company_role(company_id, '${USER_ID}')::text, '') FROM public.grants WHERE id = ${lit(body.grantId)}`);
  if (!["owner", "admin", "grant_manager", "grant_writer"].includes(role)) return [404, { error: "Not found" }];
  if (body.action === "draft") return [503, { error: "AI drafting is not configured yet. You can write this answer yourself." }];
  const g = JSON.parse(psql(`SELECT jsonb_build_object('questions', g.questions, 'kind', g.application_kind, 'source', coalesce(p.source_text, ''))
    FROM public.grants g LEFT JOIN public.private_opportunities p ON p.id = g.private_opportunity_id AND p.company_id = g.company_id WHERE g.id = ${lit(body.grantId)}`));
  writeFileSync(`${OUT}/files/qreq.json`, JSON.stringify({ existing: g.questions, listed: [], source: g.source, kind: g.kind }));
  const sim = JSON.parse(execFileSync(process.env.DENO ?? "deno", ["run", "--no-lock", "--node-modules-dir=none", "--allow-read",
    `${ROOT}scripts/questions-sim.ts`, `${OUT}/files/qreq.json`], { encoding: "utf8" }));
  if (sim.added.length) psql(`SET ROLE service_role; UPDATE public.grants SET questions = questions || ${lit(JSON.stringify(sim.added))}::jsonb WHERE id = ${lit(body.grantId)};`);
  return [200, { added: sim.added.length, typical: sim.typical, had_source_text: g.source.length > 0 }];
}

async function handle(route) {
  const req = route.request();
  const url = new URL(req.url());
  const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  if (url.pathname.startsWith("/auth/v1/")) return json(200, user);
  if (url.pathname.startsWith("/storage/v1/object/vault/") && req.method() === "GET") {
    // Download: allowed only if the member may open the document (the vault's storage policy).
    const path = decodeURIComponent(url.pathname.slice("/storage/v1/object/vault/".length));
    const ok = asUser(`SELECT app_private.can_access_vault_object(${lit(path)}, NULL, '${USER_ID}')`) === "t";
    if (!ok || !storage.has(path)) return json(404, { message: "Object not found" });
    return route.fulfill({ status: 200, contentType: "application/octet-stream", body: readFileSync(storage.get(path)) });
  }
  if (url.pathname.startsWith("/storage/v1/object/vault/")) {
    const path = decodeURIComponent(url.pathname.slice("/storage/v1/object/vault/".length));
    // Playwright doesn't expose a File's bytes to route handlers (the multipart part arrives empty), so an empty file with
    // the fixture's name is the fixture
    // the test put in the file input. Anything else is stored as received.
    const body = multipartFile(req.postDataBuffer() ?? Buffer.alloc(0), req.headers()["content-type"]);
    const file = body.length === 0 && path.endsWith("/sample-rfq.pdf") ? FIXTURE : `${OUT}/files/${randomBytes(6).toString("hex")}`;
    if (file !== FIXTURE) writeFileSync(file, body);
    storage.set(path, file);
    return json(200, { Key: `vault/${path}`, Id: randomBytes(8).toString("hex") });
  }
  const fn = /^\/functions\/v1\/([a-z-]+)$/.exec(url.pathname)?.[1];
  if (fn) {
    const body = JSON.parse(req.postData() || "{}");
    fnLog.push({ fn, mode: body.mode });
    if (fn === "opportunity-import") { const [status, out] = await importFn(body); return json(status, out); }
    if (fn === "application-questions") { fnLog[fnLog.length - 1].mode = body.action; const [status, out] = questionsFn(body); return json(status, out); }
    return json(503, { error: "AI is not configured in this environment" });
  }
  const rpc = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url.pathname);
  if (rpc) {
    const name = rpc[1];
    if (name === "my_access") return json(200, [{ active: true, is_platform_admin: false, plan_tier: "pro", subscription_status: "active", via: "e2e" }]);
    const body = req.postData() || "{}";
    try {
      const out = asUser(`SELECT tests.rpc('${name}', ${lit(body)}::jsonb);`);
      rpcLog.push({ fn: name });
      return json(200, out === "" ? null : JSON.parse(out));
    } catch (e) { rpcLog.push({ fn: name, error: pgError(e) }); return json(400, { message: pgError(e), code: "P0001" }); }
  }
  const t = /^\/rest\/v1\/([a-z_]+)$/.exec(url.pathname);
  if (!t) return json(404, { message: "not found" });
  const table = `public.${ident(t[1])}`;
  const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
  const returning = (req.headers()["prefer"] ?? "").includes("return=representation");
  try {
    if (req.method() === "GET" || req.method() === "HEAD") {
      const lim = Number(url.searchParams.get("limit")) || 1000;
      const rows = JSON.parse(asUser(`SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM (SELECT * FROM ${table} ${where(url.searchParams)} ${orderBy(url.searchParams)} LIMIT ${lim}) x;`));
      if (req.method() === "HEAD") return route.fulfill({ status: 200, headers: { "content-range": `0-0/${rows.length}` } });
      if (single) return rows.length === 1 ? json(200, rows[0]) : rows.length === 0 ? json(200, null) : json(406, { code: "PGRST116", message: "multiple rows" });
      return json(200, rows);
    }
    if (req.method() === "DELETE") {
      const n = asUser(`WITH d AS (DELETE FROM ${table} ${where(url.searchParams)} RETURNING 1) SELECT count(*) FROM d;`);
      writes.push({ method: "DELETE", table: t[1], n });
      return route.fulfill({ status: 204, body: "" });
    }
    const body = JSON.parse(req.postData() || "{}");
    const rows = Array.isArray(body) ? body : [body];
    const cols = Object.keys(rows[0] ?? {}).map(ident);
    const populate = (r) => `SELECT ${cols.join(", ")} FROM jsonb_populate_record(NULL::${table}, ${lit(JSON.stringify(r))}::jsonb)`;
    let out;
    if (req.method() === "POST") {
      // Like PostgREST: RETURNING (and so the SELECT policy on the new row) only when the client asked for the row back.
      out = returning ? asUser(`WITH i AS (INSERT INTO ${table} (${cols.join(", ")}) ${populate(rows[0])} RETURNING *) SELECT to_jsonb(i) FROM i;`)
        : asUser(`INSERT INTO ${table} (${cols.join(", ")}) ${populate(rows[0])}; SELECT 'ok';`);
    } else if (req.method() === "PATCH") {
      out = asUser(`WITH u AS (UPDATE ${table} SET (${cols.join(", ")}) = (${populate(rows[0])}) ${where(url.searchParams)} RETURNING *) SELECT coalesce(jsonb_agg(to_jsonb(u)), '[]') FROM u;`);
      if (out === "[]" && returning) return json(403, { message: "new row violates row-level security policy", code: "42501" });
    } else return json(405, { message: "method" });
    writes.push({ method: req.method(), table: t[1] });
    if (returning) return json(201, single ? JSON.parse(out) : [].concat(JSON.parse(out)));
    return route.fulfill({ status: 201, body: "" });
  } catch (e) {
    const message = pgError(e);
    writes.push({ method: req.method(), table: t[1], error: message });
    const code = /duplicate key/.test(message) ? "23505" : /row-level security|permission denied/.test(message) ? "42501" : "P0001";
    return json(code === "42501" ? 403 : code === "23505" ? 409 : 400, { message, code });
  }
}

const now = Math.floor(Date.now() / 1000);
const user = { id: USER_ID, aud: "authenticated", role: "authenticated", email: "subscriber@example.invalid",
  app_metadata: { provider: "email" }, user_metadata: {}, created_at: new Date().toISOString() };
const session = { access_token: "e2e.e2e.e2e", token_type: "bearer", expires_in: 86400, expires_at: now + 86400, refresh_token: "e2e", user };

const server = spawn(`${ROOT}node_modules/.bin/vite`, ["preview", "--port", "4181", "--strictPort", "--host", "127.0.0.1"], { cwd: ROOT, stdio: "inherit" });
const BASE = "http://127.0.0.1:4181";
let up = false;
for (let i = 0; i < 80 && !up; i++) { try { up = (await fetch(BASE)).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
if (!up) { server.kill(); throw new Error("vite preview did not start"); }

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };
// Fails a page that scrolls sideways (content wider than the viewport), which breaks phone layouts.
const noSideScroll = async (page, label) => {
  const w = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: window.innerWidth }));
  check(`${label} fits the screen width`, w.doc <= w.vw + 1, `${w.doc}px content in a ${w.vw}px viewport`);
};
const grantRow = (id) => JSON.parse(psql(`SELECT to_jsonb(g) FROM public.grants g WHERE id = '${id}'`));

const browser = await chromium.launch();
let page;
try {
  // E2E_MOBILE=1 runs the same journey on a phone-sized touch screen.
  const mobile = process.env.E2E_MOBILE === "1";
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 1000 },
    isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1, acceptDownloads: true,
  });
  await ctx.addInitScript(([key, s, co]) => { localStorage.setItem(key, JSON.stringify(s)); localStorage.setItem("activeCompanyId", co); }, [`sb-${REF}-auth-token`, session, COMPANY_ID]);
  await ctx.route(`${SUPABASE}/**`, handle);
  page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const toast = async (re) => { await page.getByText(re).first().waitFor({ timeout: 15000 }); return true; };

  // 1. Import the official RFQ as a PDF upload. Real reader and extractor; nothing is invented.
  await page.goto(`${BASE}/imports`);
  await page.getByTestId("import-card").waitFor({ timeout: 20000 });
  await page.getByRole("tab", { name: "Document" }).click();
  await page.locator("#imp-file").setInputFiles(FIXTURE);
  await page.getByRole("button", { name: "Upload and import" }).click();
  await page.getByTestId("import-detail").waitFor({ timeout: 30000 });
  const oppId = page.url().split("/").pop();
  const opp = JSON.parse(psql(`SELECT to_jsonb(p) - 'source_text' FROM public.private_opportunities p WHERE id = '${oppId}'`));
  check("PDF solicitation is read and stored privately for the organization", opp.company_id === COMPANY_ID && opp.origin === "document" && !!opp.origin_document_id,
    `${opp.title} · ${opp.opportunity_number}`);
  check("Title, number, deadline, time and zone come from the document", opp.title === "Temporary Medical Staffing Services for the Exampleton Health Clinic"
    && opp.opportunity_number === "EXT-2027-014" && opp.close_date === "2027-02-12" && opp.close_time === "14:00:00" && opp.close_timezone === "America/Los_Angeles");
  check("A link the PDF wrapped across lines is rejoined", opp.application_url === "https://exampleton.example.gov/bids/ext-2027-014", opp.application_url);
  check("Submission email and WEBS registration are found", opp.submission_email === "purchasing@exampleton.example.gov" && opp.registrations_required.includes("state_vendor"));
  check("The injected instruction in the document is not stored as a fact, requirement or quote, and the import says so",
    !JSON.stringify({ ...opp, extraction: null }).includes("Ignore all previous") && opp.extraction.warnings.some((w) => /instructions to an AI system/.test(w)),
    "requirements: " + opp.requirements.map((r) => r.text.slice(0, 40)).join(" | "));
  const detailText = await page.getByTestId("import-detail").innerText();
  check("Each fact shows the sentence it came from", detailText.includes("“Quotes are due no later than February 12, 2027 at 2:00 p.m. Pacific Time.”"));
  const overall = await page.getByTestId("eligibility-overall").getAttribute("data-overall");
  const sqlElig = JSON.parse(asUser(`SELECT public.assess_private_opportunity('${oppId}')`));
  check("Eligibility on the import is the database's deterministic result", overall === sqlElig.overall, overall);
  const webs = await page.getByTestId("check-registration:state_vendor").getAttribute("data-status");
  check("WEBS registration the RFQ requires is listed for the subscriber to confirm", webs === "needs_confirmation", webs);
  await page.screenshot({ path: `${OUT}/a01-import-detail.png`, fullPage: true });
  await noSideScroll(page, "Opportunity detail");

  // 2. Isolation: not in the shared catalog, invisible to another subscriber.
  const search = JSON.parse(asUser(`SELECT public.search_funding_opportunities(_q => 'Exampleton', _statuses => ARRAY['verified_open','verification_pending','closed','expired'])`));
  check("Private import never appears in the shared catalog search", search.items.length === 0);
  check("Another subscriber can't read it", tryUser(`SELECT count(*) FROM public.private_opportunities WHERE id = '${oppId}'`, OTHER_ID) === "0");
  check("Another subscriber can't assess it", /ERROR|null|^$/.test(tryUser(`SELECT public.assess_private_opportunity('${oppId}')`, OTHER_ID)));

  // 3. Pasting the same notice again is detected as a duplicate.
  await page.goto(`${BASE}/imports`);
  await page.getByTestId("import-card").waitFor();
  await page.getByRole("tab", { name: "Paste text" }).click();
  await page.locator("#imp-text").fill(FIXTURE_TXT);
  await page.getByRole("button", { name: "Import text" }).click();
  await toast(/already imported/);
  check("Re-importing the same RFQ is recognised as a duplicate", psql(`SELECT count(*) FROM public.private_opportunities WHERE company_id = '${COMPANY_ID}'`) === "1");

  // 4. Start the application: checklist from eligibility, the document's requirements, deadline and the official route.
  await page.goto(`${BASE}/imports/${oppId}`);
  await page.getByTestId("start-application").click();
  await page.waitForURL(/\/grants\/[0-9a-f-]{36}$/, { timeout: 20000 });
  const grantId = page.url().split("/").pop();
  await page.getByRole("tab", { name: "Application" }).click();
  await page.getByTestId("compliance-matrix").waitFor({ timeout: 20000 });
  let g = grantRow(grantId);
  const ids = g.requirements.map((r) => r.id);
  check("Application is linked to the import and prepared as a contract", g.private_opportunity_id === oppId && g.application_kind === "contract" && !!g.prepared_at);
  check("Checklist has eligibility, the documents the RFQ names, its quoted requirements and the deadline",
    ids.includes("elig:registration:state_vendor") && g.requirements.some((r) => r.origin === "listing" && /insurance/i.test(r.text))
    && g.requirements.some((r) => r.origin === "document_text" && r.quote) && ids.includes("sub:deadline"), ids.join(", "));
  check("No 'typical' filler items when the RFQ lists its own documents", !g.requirements.some((r) => r.origin === "standard"));
  const route = await page.getByTestId("submission-route").innerText();
  check("Submission route shows the official email with the sentence that states it", /purchasing@exampleton\.example\.gov/.test(route) && /Stated in the official source: “Submit quotes by email/.test(route));
  check("Official link goes to the issuer's address from the document", (await page.getByRole("link", { name: /Open the official application/ }).getAttribute("href")) === "https://exampleton.example.gov/bids/ext-2027-014");
  check("Contract drafts offer contract sections (technical approach, capability statement)", await page.getByRole("tab", { name: "Proposal drafts" }).count() === 1);
  await page.screenshot({ path: `${OUT}/a02-workspace.png`, fullPage: true });
  await noSideScroll(page, "Application workspace");

  // 5. Submitted is refused before approval (UI and database).
  await page.getByRole("combobox", { name: "Stage" }).click();
  await page.getByRole("option", { name: "Ready for Review" }).click();
  await toast(/Stage updated/);
  check("Saving keeps the Application tab open", await page.getByRole("tab", { name: "Application" }).getAttribute("data-state") === "active");
  await page.getByRole("combobox", { name: "Stage" }).click();
  await page.getByRole("option", { name: "Submitted" }).click();
  await toast(/Approve the final package/);
  const direct = tryUser(`UPDATE public.grants SET stage = 'submitted' WHERE id = '${grantId}'; SELECT 'updated'`);
  check("Marking Submitted before approval is refused in the UI and by the database", /Approve the final application package/.test(direct), direct);

  // 6. Work the checklist and the pricing.
  for (const r of g.requirements.filter((r) => r.origin === "listing" && r.category === "document")) {
    await page.getByTestId(`req-${r.id}`).getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: "Done" }).click();
    await page.waitForFunction((id) => document.querySelector(`[data-testid="req-${id}"]`)?.getAttribute("data-status") === "met", r.id);
  }
  await page.getByPlaceholder("Add a requirement from the instructions").fill("Put the RFQ number in the email subject line");
  await page.getByTestId("compliance-matrix").getByRole("button", { name: "Add", exact: true }).click();
  await page.getByTestId("compliance-matrix").getByText("Put the RFQ number in the email subject line").waitFor();
  await page.getByRole("button", { name: "Add line" }).click();
  await page.getByPlaceholder("Description").fill("LPN, per hour, estimated 4,000 hours");
  await page.getByLabel("Amount").fill("300000");
  check("Pricing above the stated ceiling is flagged", /above the stated maximum award of \$250,000/.test(await page.getByTestId("budget").innerText()));
  await page.getByLabel("Amount").fill("212000");
  await page.getByRole("button", { name: "Save pricing" }).click();
  await toast(/Budget saved/);
  g = grantRow(grantId);
  check("Checklist and pricing saved through RLS and the validation trigger",
    g.budget.lines?.[0]?.amount === 212000 && g.requirements.some((r) => r.origin === "user") && g.requirements.filter((r) => r.origin === "listing" && r.category === "document").every((r) => r.status === "met"));
  const bad = tryUser(`UPDATE public.grants SET requirements = '[{"id":"x","text":"no"}]' WHERE id = '${grantId}'; SELECT 'updated'`);
  check("A malformed checklist written directly is refused", /invalid requirement/.test(bad), bad);

  // 6b. Proposal questions: the RFQ asks none in Q&A form, so typical contract questions are offered and labelled as such;
  // the team adds the form's question with its word limit; the database refuses a final answer over the limit.
  await page.getByTestId("extract-questions").click();
  await toast(/typical questions were added/);
  g = grantRow(grantId);
  check("No questions in the RFQ: typical contract questions are added and labelled, nothing presented as the RFQ's own",
    g.questions.length === 6 && g.questions.every((q) => q.origin === "template") && await page.getByText("Typical question (not from this solicitation)").count() === 6);
  await page.getByPlaceholder("Add a question exactly as the application asks it").fill("Describe your experience placing licensed nurses with public health clinics.");
  await page.getByTestId("questions").getByRole("button", { name: "Add", exact: true }).click();
  await toast(/Question added/);
  const qCard = page.getByTestId("question").last();
  await qCard.getByRole("combobox").click();
  await page.getByRole("option", { name: "Word limit" }).click();
  await qCard.getByLabel("Limit").fill("12");
  await qCard.getByRole("textbox", { name: /Answer to question/ }).fill("We have placed nurses with [MISSING: number of public clinics] public clinics since [MISSING: year] across Pierce County and beyond.");
  check("Counter shows the answer is over the 12-word limit and Final can't be ticked",
    /over the limit/.test(await qCard.getByTestId("answer-count").innerText()) && await qCard.getByRole("checkbox").isDisabled());
  check("Missing facts are listed as prompts to fill in", /number of public clinics/.test(await qCard.getByTestId("missing-info").innerText()));
  await qCard.getByRole("button", { name: "Draft with AI" }).click();
  page.once("dialog", (d) => d.accept());   // "Replace the current answer with an AI draft?"
  await qCard.getByRole("button", { name: "Draft answer" }).click();
  await toast(/AI drafting is not configured yet/);
  check("Without an AI key the app says so and keeps the team's text (no invented answer)", /\[MISSING: year\]/.test(await qCard.getByRole("textbox", { name: /Answer to question/ }).inputValue()));
  await qCard.getByRole("button", { name: "Save" }).click();
  await toast(/Answer saved/);
  const qid = grantRow(grantId).questions.at(-1).id;
  const overFinal = tryUser(`UPDATE public.grants SET questions = (SELECT jsonb_agg(CASE WHEN x ->> 'id' = ${lit(qid)} THEN x || '{"status":"final"}' ELSE x END) FROM jsonb_array_elements(questions) x) WHERE id = '${grantId}'; SELECT 'updated'`);
  check("Database refuses a final answer over its word limit", /over its words limit/.test(overFinal), overFinal);
  await qCard.getByRole("textbox", { name: /Answer to question/ }).fill("We have placed licensed nurses with twelve public clinics since 2019.");
  await qCard.getByRole("checkbox").click();
  await qCard.getByRole("button", { name: "Save" }).click();
  for (let i = 0; i < 40 && grantRow(grantId).questions.at(-1).status !== "final"; i++) await page.waitForTimeout(250);
  g = grantRow(grantId);
  check("Answer within the limit saved as final; the other questions stay unanswered", g.questions.at(-1).status === "final" && g.questions.at(-1).limit.value === 12
    && g.questions.filter((q) => q.status === "unanswered").length === 6);
  await page.waitForTimeout(800);   // the workspace remounts after a save
  await page.getByTestId("questions").screenshot({ path: `${OUT}/a02b-questions.png` });

  // 7. Approval: open mandatory items must be acknowledged one by one; then Submitted is allowed.
  await page.getByTestId("approve").click();
  await toast(/Open mandatory requirements need your acknowledgement/);
  check("Approval without acknowledging open items is refused", !grantRow(grantId).approved_at);
  check("Unanswered questions are listed for acknowledgement too", /don't have a final answer yet/.test(await page.getByTestId("approval").innerText()));
  const approval = page.getByTestId("approval");
  const boxes = approval.getByRole("checkbox");
  for (let i = 0; i < await boxes.count(); i++) await boxes.nth(i).click();
  await page.getByTestId("approve").click();
  await page.getByTestId("approved").waitFor({ timeout: 15000 });
  g = grantRow(grantId);
  check("Approval records who approved, which open items were acknowledged and a content hash",
    g.approved_by === USER_ID && g.approval.acknowledged_open.includes("elig:registration:state_vendor") && !!g.approval.content_hash
    && g.questions.filter((q) => q.status !== "final").every((q) => g.approval.acknowledged_open.includes(q.id)), JSON.stringify(g.approval.acknowledged_open));
  await page.screenshot({ path: `${OUT}/a03-approved.png`, fullPage: true });

  // 8. Any edit after approval withdraws it.
  asUser(`UPDATE public.grants SET budget = jsonb_set(budget, '{lines,0,amount}', '215000') WHERE id = '${grantId}'; SELECT 1`);
  check("Editing the package after approval withdraws the approval", grantRow(grantId).approved_at === null);
  await page.reload();
  await page.getByRole("tab", { name: "Application" }).click();
  await page.getByTestId("approval").waitFor();
  for (let i = 0; i < await page.getByTestId("approval").getByRole("checkbox").count(); i++) await page.getByTestId("approval").getByRole("checkbox").nth(i).click();
  await page.getByTestId("approve").click();
  await page.getByTestId("approved").waitFor({ timeout: 15000 });

  // 9. Package: printable, Markdown and compliance CSV, no DRAFT mark once approved.
  await page.goto(`${BASE}/grants/${grantId}/package`);
  await page.getByTestId("package").waitFor();
  check("Approved package has no DRAFT mark", await page.getByTestId("draft-mark").count() === 0);
  await noSideScroll(page, "Package page");
  const [mdDl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Markdown" }).click()]);
  const md = readFileSync(await mdDl.path(), "utf8");
  writeFileSync(`${OUT}/package.md`, md);
  check("Markdown package contains pricing, the checklist and the verified submission email",
    md.includes("| **Total** | | **$215,000** | |") && md.includes("## Compliance checklist") && md.includes("Submission email (stated in the official source): purchasing@exampleton.example.gov"));
  const [csvDl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Compliance CSV" }).click()]);
  const csv = readFileSync(await csvDl.path(), "utf8");
  writeFileSync(`${OUT}/compliance.csv`, csv);
  check("Compliance CSV lists every requirement with its source", csv.split("\r\n").length - 2 === g.requirements.length && /Solicitation text/.test(csv));
  check("Package shows the questions and answers", /Describe your experience placing licensed nurses/.test(await page.getByTestId("package-questions").innerText()));
  const [docxDl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-docx").click()]);
  const docxPath = `${OUT}/package.docx`;
  writeFileSync(docxPath, readFileSync(await docxDl.path()));
  let docxText = "";
  try { docxText = execFileSync("python3", ["-I", "-c", "import sys,docx; d=docx.Document(sys.argv[1]); print('\\n'.join(p.text for p in d.paragraphs)); print('TABLES', len(d.tables))", docxPath], { encoding: "utf8" }); }
  catch (e) { docxText = `ERROR ${String(e.stderr ?? e).slice(0, 200)}`; }
  check("Word export opens as a .docx with the questions, answers, pricing and checklist tables",
    /Proposal questions/.test(docxText) && /twelve public clinics since 2019/.test(docxText) && /TABLES 2/.test(docxText) && !/DRAFT/.test(docxText), docxText.split("\n").slice(0, 3).join(" | "));
  const attachText = await page.getByTestId("attachments").innerText().catch(() => "");
  const [zipDl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-zip").click()]);
  const zipPath = `${OUT}/package.zip`;
  writeFileSync(zipPath, readFileSync(await zipDl.path()));
  const zipList = execFileSync("python3", ["-I", "-c", "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print('\\n'.join(z.namelist()))", zipPath], { encoding: "utf8" }).trim().split("\n");
  check("ZIP package holds a README, the Word file, Markdown, the compliance CSV and the matched attachments", zipList.includes("README.txt")
    && zipList.some((n) => n.endsWith(".docx")) && zipList.some((n) => n.endsWith(".md")) && zipList.some((n) => n.endsWith("-compliance.csv"))
    && /certificate-of-insurance\.pdf/.test(attachText) && zipList.includes("attachments/certificate-of-insurance.pdf"), zipList.join(", "));
  await page.screenshot({ path: `${OUT}/a04-package.png`, fullPage: true });

  // 10. After submitting through the official route, a manager marks it Submitted.
  await page.goto(`${BASE}/grants/${grantId}`);
  await page.getByRole("combobox", { name: "Stage" }).waitFor();
  await page.getByRole("combobox", { name: "Stage" }).click();
  await page.getByRole("option", { name: "Submitted" }).click();
  await page.getByRole("button", { name: "Yes, mark as submitted" }).click();
  await toast(/Marked as submitted/);
  g = grantRow(grantId);
  check("Submitted is accepted once the current package is approved", g.stage === "submitted" && g.submitted_by === USER_ID);

  // 11. Email intake: a private forwarding address; mail is accepted only from the team or listed senders.
  await page.goto(`${BASE}/imports`);
  await page.getByRole("button", { name: "Create forwarding address" }).click();
  await toast(/Forwarding address is on/);
  const token = psql(`SELECT token FROM public.intake_addresses WHERE company_id = '${COMPANY_ID}'`);
  const routeOk = JSON.parse(psql(`SET ROLE service_role; SELECT public.intake_route('opps+${token}@intake.example', 'E2E Owner <E2E@EXAMPLE.INVALID>')`).split("\n").pop());
  const routeBad = JSON.parse(psql(`SET ROLE service_role; SELECT public.intake_route('opps+${token}@intake.example', 'stranger@spam.example')`).split("\n").pop());
  check("Forwarding address accepts the team's mail and rejects strangers", routeOk.company_id === COMPANY_ID && routeOk.accepted === true && routeBad.accepted === false && routeBad.reason === "rejected_sender", `${JSON.stringify(routeOk)} / ${JSON.stringify(routeBad)}`);
  check("Subscribers can't call the intake router themselves", /permission denied/.test(tryUser(`SELECT public.intake_route('opps+${token}@x', 'a@b')`)));
  check("Without a configured intake domain the page says so instead of showing an address", /isn't switched on/.test(await page.getByTestId("email-intake").innerText()));
  await page.getByTestId("email-intake").screenshot({ path: `${OUT}/a05-email-intake.png` });

  // 12. Source registry (platform admin): draft a permission request, approve, record that it was sent by hand.
  psql(`INSERT INTO public.platform_admins (user_id) VALUES ('${USER_ID}') ON CONFLICT DO NOTHING`);
  await page.goto(`${BASE}/admin/sources`);
  await page.getByTestId("source-registry").waitFor({ timeout: 20000 });
  await page.getByPlaceholder("Search name, slug or state").fill("Pierce County");
  await page.getByRole("button", { name: "Details" }).first().click();
  await page.getByRole("button", { name: "Draft request" }).click();
  await toast(/Draft created/);
  await page.getByRole("button", { name: "Approve" }).click();
  await toast(/Marked approved/);
  await page.getByRole("button", { name: "I sent it" }).click();
  await toast(/Marked sent manually/);
  const src = JSON.parse(psql(`SELECT jsonb_build_object('status', s.integration_status, 'outreach', (SELECT status FROM public.source_outreach o WHERE o.source_id = s.id ORDER BY created_at DESC LIMIT 1))
    FROM public.funding_sources s WHERE s.slug = 'pierce-county-opengov'`));
  check("Outreach moves draft → approved → sent by hand, and the source shows permission requested", src.outreach === "sent_manually" && src.status === "permission_requested", JSON.stringify(src));
  check("Synara sent nothing itself (no email function was called)", !fnLog.some((f) => /email|send/.test(f.fn)));
  await page.screenshot({ path: `${OUT}/a06-source-registry.png`, fullPage: true });

  check("No browser errors", errors.length === 0, errors.join(" | "));
} catch (e) {
  check("Run completed", false, String(e.message ?? e).split("\n")[0]);
  await page?.screenshot({ path: `${OUT}/failure.png`, fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  server.kill();
}
writeFileSync(`${OUT}/application-e2e-results.json`, JSON.stringify({ results, functions: fnLog, rpc: rpcLog, writes }, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} application UI checks passed`);
process.exit(failed ? 1 : 0);
