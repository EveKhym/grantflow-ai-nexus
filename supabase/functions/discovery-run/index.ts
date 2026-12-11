// Scheduled multi-source discovery (PROJECT_REQUIREMENTS §8.3, §8.13).
// Invoked hourly by pg_cron with x-cron-secret (or by a platform admin). For each enabled source it
// claims a lease, runs the source's adapter within a time budget, writes through the service-role
// ingestion RPCs, records run stats, and chains itself while backlog remains.
import { adminClient, requireCronOrPlatformAdmin } from "../_shared/auth.ts";
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { chunk, fetchWithRetry, IngestItem, mapLimit } from "../_shared/discovery/util.ts";
import { fetchGrantsGovDetail, listAllGrantsGov, normalizeSearchHit } from "../_shared/discovery/grantsGov.ts";
import { listFederalRegisterNotices } from "../_shared/discovery/federalRegister.ts";
import { listCaGrants } from "../_shared/discovery/caGrantsPortal.ts";
import { CURATED_PROGRAMS, evaluateCuratedProgram } from "../_shared/discovery/curated.ts";
import { htmlToText, robotsAllows } from "../_shared/discovery/robots.ts";
import { listWebsSolicitations } from "../_shared/discovery/waWebs.ts";
import { runSamBudget, type SamCursor } from "../_shared/discovery/samGov.ts";
import { AGENCY_TABLES, type AgencyTableConfig, listAgencyTable } from "../_shared/discovery/agencyTables.ts";

type Admin = ReturnType<typeof adminClient>;
type Source = {
  id: string; slug: string; schedule: string; sync_cursor: Record<string, unknown>;
  last_success_at: string | null; consecutive_failures: number;
};
type RunResult = { stats: Record<string, unknown>; cursor: Record<string, unknown>; more: boolean };
type Ctx = { admin: Admin; source: Source; deadline: number; fetchFn: typeof fetch };

const BUDGET_MS = 110_000;      // edge functions allow ~150 s wall time
const MAX_DEPTH = 25;           // bounded self-invocation chain
const LIST_INTERVAL_H = 20;     // re-list a daily source at most once per ~day
const DETAIL_BATCH = 60;        // Grants.gov detail calls per pass (≈0.4 s each, 4 in flight)
const DETAIL_REFRESH_DAYS = 7;

const politeFetch: typeof fetch = (input, init) =>
  fetchWithRetry(String(input), { ...init, headers: { "User-Agent": "SynaraFundingOS-discovery/1.0", ...(init?.headers ?? {}) } });

async function ingest(admin: Admin, slug: string, items: IngestItem[]) {
  const totals: Record<string, number> = { inserted: 0, updated: 0, merged: 0, unchanged: 0, failed: 0 };
  const errors: unknown[] = [];
  for (const batch of chunk(items, 250)) {
    const { data, error } = await admin.rpc("ingest_funding_opportunities", { _source_slug: slug, _items: batch });
    if (error) throw new Error(`ingest failed: ${error.message}`);
    for (const k of Object.keys(totals)) totals[k] += Number((data as Record<string, unknown>)?.[k] ?? 0);
    errors.push(...(((data as Record<string, unknown>)?.errors as unknown[]) ?? []));
  }
  return { ...totals, errors: errors.slice(0, 20) };
}

const hoursSince = (iso: unknown) => (typeof iso === "string" ? (Date.now() - new Date(iso).getTime()) / 3_600_000 : Infinity);

// ── Adapters ────────────────────────────────────────────────────────────────
const ADAPTERS: Record<string, (ctx: Ctx) => Promise<RunResult>> = {
  "grants-gov": async ({ admin, source, deadline, fetchFn }) => {
    const cursor = { ...source.sync_cursor };
    const stats: Record<string, unknown> = {};

    // 1) Full listing (all posted + forecasted in one call), at most once per LIST_INTERVAL_H.
    if (hoursSince(cursor.listed_at) >= LIST_INTERVAL_H) {
      const passStart = new Date().toISOString();
      const { hits, hitCount } = await listAllGrantsGov(fetchFn);
      const items = hits.map(normalizeSearchHit).filter((i): i is IngestItem => i !== null);
      stats.listing = { hitCount, received: hits.length, ...(await ingest(admin, source.slug, items)) };
      // Only a complete pass may close items the source no longer lists.
      if (hits.length === hitCount && hitCount > 0) {
        const { data: closed, error } = await admin.rpc("close_unseen_source_items", { _source_slug: source.slug, _seen_before: passStart });
        if (error) throw new Error(`close_unseen failed: ${error.message}`);
        stats.closed_no_longer_listed = closed;
      }
      cursor.listed_at = passStart;
    }

    // 2) Incremental detail enrichment: never-fetched first, then stale (> 7 days).
    const staleBefore = new Date(Date.now() - DETAIL_REFRESH_DAYS * 86_400_000).toISOString();
    let detailed = 0;
    let detailTotals: Record<string, number> = {};
    let backlog = true;
    while (Date.now() < deadline - 15_000) {
      const { data: rows, error } = await admin
        .from("opportunity_source_records")
        .select("external_id, last_seen_at")
        .eq("source_id", source.id)
        .or(`detail_fetched_at.is.null,detail_fetched_at.lt.${staleBefore}`)
        .gte("last_seen_at", new Date(Date.now() - 3 * 86_400_000).toISOString()) // still listed recently
        .order("detail_fetched_at", { ascending: true, nullsFirst: true })
        .limit(DETAIL_BATCH);
      if (error) throw new Error(`detail queue query failed: ${error.message}`);
      if (!rows || rows.length === 0) { backlog = false; break; }
      const results = await mapLimit(rows, 4, async (r) => {
        try { return await fetchGrantsGovDetail(fetchFn, String(r.external_id)); } catch (e) { return { error: String(e), id: r.external_id }; }
      });
      const items = results.filter((x): x is IngestItem => !!x && "record" in x);
      const res = await ingest(admin, source.slug, items);
      for (const [k, v] of Object.entries(res)) if (typeof v === "number") detailTotals[k] = (detailTotals[k] ?? 0) + v;
      detailed += items.length;
      const fetchErrors = results.length - items.length;
      if (fetchErrors) detailTotals.fetch_errors = (detailTotals.fetch_errors ?? 0) + fetchErrors;
      if (items.length === 0) break; // every call failed: stop this pass, retry next run
      if (rows.length < DETAIL_BATCH) { backlog = false; break; }
    }
    stats.details = { fetched: detailed, ...detailTotals };
    return { stats, cursor, more: backlog };
  },

  "federal-register-nofo": async ({ admin, source, fetchFn }) => {
    const cursor = { ...source.sync_cursor };
    if (hoursSince(cursor.listed_at) < LIST_INTERVAL_H) return { stats: { skipped: "not due" }, cursor, more: false };
    // Overlap 3 days to catch late-indexed documents; first run looks back 60 days.
    const since = typeof cursor.newest === "string"
      ? new Date(new Date(cursor.newest).getTime() - 3 * 86_400_000).toISOString().slice(0, 10)
      : new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
    const { items, scanned, newest } = await listFederalRegisterNotices(fetchFn, since);
    const res = await ingest(admin, source.slug, items);
    return {
      stats: { since, scanned, funding_notices: items.length, ...res },
      cursor: { ...cursor, listed_at: new Date().toISOString(), newest: newest ?? cursor.newest ?? null },
      more: false,
    };
  },
};

// Curated official-page programs: re-confirm each program against its live official pages.
async function runCurated({ admin, source, fetchFn }: Ctx): Promise<RunResult> {
  const cursor = { ...source.sync_cursor };
  if (hoursSince(cursor.checked_at) < LIST_INTERVAL_H) return { stats: { skipped: "not due" }, cursor, more: false };
  const programs = CURATED_PROGRAMS.filter((p) => p.source === source.slug);
  const urls = [...new Set(programs.flatMap((p) => [...p.markers.map((m) => m.url), ...(p.deadlineFrom ? [p.deadlineFrom.url] : [])]))];
  const pages: Record<string, string | null> = {};
  const statuses: Record<string, number | null> = {};
  const notes: Record<string, string> = {};
  for (const url of urls) {           // sequential: at most one request per page per day
    if (!(await robotsAllows(url, fetchFn))) { pages[url] = null; notes[url] = "disallowed by robots.txt"; continue; }
    try {
      const res = await fetchFn(url, { headers: { Accept: "text/html" } });
      statuses[url] = res.status;
      pages[url] = res.ok ? htmlToText(await res.text()) : (await res.body?.cancel(), null);
    } catch (e) {
      pages[url] = null; statuses[url] = null; notes[url] = String(e);
    }
  }
  let confirmed = 0;
  const failed: Record<string, string[]> = {};
  for (const p of programs) {
    const ev = evaluateCuratedProgram(p, pages);
    const { data, error } = await admin.rpc("ingest_funding_opportunity", {
      _source_slug: source.slug, _external_id: p.slug, _record: ev.record,
      _raw: { reviewed_at: p.reviewedAt, failures: ev.failures }, _source_url: ev.record.official_source_url ?? null, _part: "list",
    });
    if (error) throw new Error(`ingest ${p.slug}: ${error.message}`);
    const oppId = (data as { opportunity_id: string }[])[0]?.opportunity_id;
    const primaryStatus = statuses[String(p.record.official_source_url)] ?? null;
    const { error: e2 } = await admin.rpc("record_official_page_check", {
      _opportunity_id: oppId, _ok: ev.ok, _http_status: primaryStatus,
      _details: { markers: p.markers.length, failures: ev.failures, reviewed_at: p.reviewedAt },
    });
    if (e2) throw new Error(`page check ${p.slug}: ${e2.message}`);
    if (ev.ok) confirmed++; else failed[p.slug] = ev.failures;
  }
  return {
    stats: { programs: programs.length, confirmed, failed, page_notes: notes },
    cursor: { ...cursor, checked_at: new Date().toISOString() },
    more: false,
  };
}

ADAPTERS["ca-grants-portal"] = async ({ admin, source, fetchFn }) => {
  const cursor = { ...source.sync_cursor };
  if (hoursSince(cursor.listed_at) < LIST_INTERVAL_H) return { stats: { skipped: "not due" }, cursor, more: false };
  const passStart = new Date().toISOString();
  const { items, rows, open } = await listCaGrants(fetchFn);
  const res = await ingest(admin, source.slug, items);
  let closed = 0;
  if (open > 0 && items.length === open) {   // complete pass: anything no longer active/forecasted is closed
    const { data, error } = await admin.rpc("close_unseen_source_items", { _source_slug: source.slug, _seen_before: passStart });
    if (error) throw new Error(`close_unseen failed: ${error.message}`);
    closed = Number(data ?? 0);
  }
  return { stats: { rows, open, ...res, closed_no_longer_listed: closed }, cursor: { ...cursor, listed_at: passStart }, more: false };
};
// Washington WEBS: the public bid calendar, one organization filter at a time (~1 request/second).
ADAPTERS["wa-webs"] = async ({ admin, source, deadline }) => {
  const cursor = { ...source.sync_cursor };
  if (hoursSince(cursor.listed_at) < LIST_INTERVAL_H) return { stats: { skipped: "not due" }, cursor, more: false };
  const passStart = new Date().toISOString();
  const { items, complete, organizations } = await listWebsSolicitations({ deadline: deadline - 15_000 });
  const res = await ingest(admin, source.slug, items);
  let closed = 0;
  if (complete && items.length > 0) {   // solicitations no longer on the calendar have closed (awarded or cancelled)
    const { data, error } = await admin.rpc("close_unseen_source_items", { _source_slug: source.slug, _seen_before: passStart });
    if (error) throw new Error(`close_unseen failed: ${error.message}`);
    closed = Number(data ?? 0);
  }
  return {
    stats: { organizations, solicitations: items.length, complete, ...res, closed_no_longer_listed: closed },
    cursor: complete ? { ...cursor, listed_at: passStart } : cursor,
    more: false,
  };
};
// SAM.gov contract opportunities. Free keys allow ~10 requests/day: spend at most SAM_DAILY_REQUESTS (default 8).
ADAPTERS["sam-gov-opportunities"] = async ({ admin, source, deadline }) => {
  const key = Deno.env.get("SAM_GOV_API_KEY");
  if (!key) throw new Error("SAM_GOV_API_KEY is not configured (founder checklist B3)");
  const budget = Math.max(1, Math.min(Number(Deno.env.get("SAM_DAILY_REQUESTS") ?? 8) || 8, 900));
  const { items, cursor, calls } = await runSamBudget(key, source.sync_cursor as SamCursor, { budget, deadline: deadline - 20_000 });
  const res = items.length ? await ingest(admin, source.slug, items) : { inserted: 0, updated: 0, merged: 0, unchanged: 0, failed: 0, errors: [] };
  return { stats: { calls, notices: items.length, ...res }, cursor: cursor as Record<string, unknown>, more: false };
};
// Official agency solicitation tables (City of Tacoma, WA Department of Health, …): daily, ~1 request/second per page.
function agencyTableAdapter(cfg: AgencyTableConfig) {
  return async ({ admin, source, fetchFn }: Ctx): Promise<RunResult> => {
    const cursor = { ...source.sync_cursor };
    if (hoursSince(cursor.listed_at) < LIST_INTERVAL_H) return { stats: { skipped: "not due" }, cursor, more: false };
    const passStart = new Date().toISOString();
    const { items, complete, pages } = await listAgencyTable(cfg, async (url) => {
      await new Promise((r) => setTimeout(r, 1000));
      const res = await fetchFn(url, { headers: { Accept: "text/html" } });
      return { status: res.status, html: res.status === 200 ? await res.text() : "" };
    }, (u) => robotsAllows(u, fetchFn));
    const res = items.length ? await ingest(admin, source.slug, items) : { inserted: 0, updated: 0, merged: 0, unchanged: 0, failed: 0, errors: [] };
    let closed = 0;
    if (complete) {   // every page read: solicitations no longer listed have closed (awarded or cancelled)
      const { data, error } = await admin.rpc("close_unseen_source_items", { _source_slug: source.slug, _seen_before: passStart });
      if (error) throw new Error(`close_unseen failed: ${error.message}`);
      closed = Number(data ?? 0);
    }
    if (!complete && items.length === 0) throw new Error(`no page could be read: ${JSON.stringify(pages)}`);
    return { stats: { pages, solicitations: items.length, complete, ...res, closed_no_longer_listed: closed },
             cursor: complete ? { ...cursor, listed_at: passStart } : cursor, more: false };
  };
}
for (const cfg of AGENCY_TABLES) ADAPTERS[cfg.slug] = agencyTableAdapter(cfg);
ADAPTERS["curated-corporate"] = runCurated;
ADAPTERS["curated-individual"] = runCurated;
ADAPTERS["curated-foundation"] = runCurated;

async function runSource(admin: Admin, source: Source, deadline: number) {
  const adapter = ADAPTERS[source.slug];
  if (!adapter) return { slug: source.slug, skipped: "no automated adapter" };
  const { data: leased, error: leaseErr } = await admin.rpc("claim_source_lease", { _source_slug: source.slug, _minutes: 5 });
  if (leaseErr) throw new Error(`lease failed: ${leaseErr.message}`);
  if (!leased) return { slug: source.slug, skipped: "already running" };
  try {
    const { stats, cursor, more } = await adapter({ admin, source, deadline, fetchFn: politeFetch });
    await admin.rpc("record_source_run", { _source_slug: source.slug, _ok: true, _stats: stats, _error: null, _cursor: cursor });
    return { slug: source.slug, ok: true, more, stats };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await admin.rpc("record_source_run", { _source_slug: source.slug, _ok: false, _stats: {}, _error: message, _cursor: null });
    return { slug: source.slug, ok: false, error: message };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    await requireCronOrPlatformAdmin(req);
    const started = Date.now();
    const deadline = started + BUDGET_MS;
    const body = await req.json().catch(() => ({}));
    const depth = Math.max(0, Math.min(Number(body?.depth ?? 0) || 0, MAX_DEPTH));
    const only = typeof body?.source === "string" ? body.source : null;

    const admin = adminClient();
    let q = admin.from("funding_sources")
      .select("id, slug, schedule, sync_cursor, last_success_at, consecutive_failures")
      .eq("ingestion_enabled", true)
      .neq("schedule", "manual")
      .order("last_run_at", { ascending: true, nullsFirst: true });
    if (only) q = q.eq("slug", only);
    const { data: sources, error } = await q;
    if (error) throw new Error(error.message);

    const results = [];
    for (const s of (sources ?? []) as Source[]) {
      if (Date.now() > deadline - 20_000) { results.push({ slug: s.slug, skipped: "time budget" }); continue; }
      // Back off a repeatedly failing source: retry at most every 2^n hours (cap 24 h).
      if (s.consecutive_failures > 0 && hoursSince(s.last_success_at) < Math.min(2 ** s.consecutive_failures, 24) && !only) {
        results.push({ slug: s.slug, skipped: "backoff" }); continue;
      }
      results.push(await runSource(admin, s, deadline));
    }

    // Continue backlog (e.g. Grants.gov details) in a fresh invocation, bounded by MAX_DEPTH.
    const pending = results.filter((r) => "more" in r && r.more).map((r) => r.slug);
    const cronSecret = req.headers.get("x-cron-secret");
    if (pending.length && depth < MAX_DEPTH && cronSecret) {
      const next = fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/discovery-run`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-cron-secret": cronSecret },
        body: JSON.stringify({ trigger: "chain", depth: depth + 1, ...(pending.length === 1 ? { source: pending[0] } : {}) }),
      }).catch((e) => console.error("chain hop failed", String(e)));
      // deno-lint-ignore no-explicit-any
      (globalThis as any).EdgeRuntime?.waitUntil?.(next);
    }
    return json({ ok: true, depth, elapsed_ms: Date.now() - started, results });
  } catch (e) {
    return errorResponse(e);
  }
});
