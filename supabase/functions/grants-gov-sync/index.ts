import { requireCronOrPlatformAdmin } from "../_shared/auth.ts";
import { errorResponse } from "../_shared/http.ts";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";

const SEARCH_URL = "https://api.grants.gov/v1/api/search2";
const DETAIL_URL = "https://api.grants.gov/v1/api/fetchOpportunity";

const PAGE_SIZE = 100;
const MAX_PAGES = 5; // bound on work per run: max 500 opportunities
const MAX_DETAIL_FETCHES = 150; // bounded enrichment per run
const LEASE_MINUTES = 15;

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const JOB = "grants-gov-sync";

function toDate(v?: string | null): string | null {
  if (!v) return null;
  // formats: "11/17/2026" or "2026-11-17-00-00-00"
  const us = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (us) return `${us[3]}-${us[1]}-${us[2]}`;
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(v);
  return iso ? iso[1] : null;
}

function toNumber(v?: string | null): number | null {
  if (!v) return null;
  const n = Number(String(v).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && String(v).toLowerCase() !== "none" ? n : null;
}

function stripHtml(v?: string | null): string | null {
  if (!v) return null;
  return v.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim().slice(0, 20000);
}

async function finish(status: string, patch: Record<string, unknown>) {
  await admin.from("sync_jobs").update({ status, lease_until: null, ...patch }).eq("job_name", JOB);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // Audit S3: only the scheduler (x-cron-secret) or a platform admin may run this job.
  try { await requireCronOrPlatformAdmin(req); } catch (e) { return errorResponse(e); }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  try {
    const { data: job } = await admin.from("sync_jobs").select("*").eq("job_name", JOB).maybeSingle();
    if (!job) return json({ error: "sync job row missing" }, 500);

    // paused-state guard
    if (job.status === "paused") {
      return json({ skipped: true, reason: "paused", detail: job.paused_reason }, 200);
    }
    // single-flight lease
    const now = new Date();
    if (job.status === "running" && job.lease_until && new Date(job.lease_until) > now) {
      return json({ skipped: true, reason: "already running" }, 200);
    }
    const lease = new Date(now.getTime() + LEASE_MINUTES * 60_000).toISOString();
    const { data: claimed } = await admin
      .from("sync_jobs")
      .update({ status: "running", lease_until: lease, last_run_at: now.toISOString(), last_error: null })
      .eq("job_name", JOB)
      .or(`lease_until.is.null,lease_until.lt.${now.toISOString()}`)
      .select("job_name");
    if (!claimed || claimed.length === 0) return json({ skipped: true, reason: "lock not acquired" }, 200);

    let upserted = 0;
    let page = 0;
    const idsNeedingDetail: string[] = [];

    while (page < MAX_PAGES) {
      const res = await fetch(SEARCH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: PAGE_SIZE, startRecordNum: page * PAGE_SIZE, oppStatuses: "posted", keyword: "" }),
      });
      if (!res.ok) throw new Error(`Grants.gov search failed: ${res.status}`);
      const payload = await res.json();
      const hits: any[] = payload?.data?.oppHits ?? [];
      if (hits.length === 0) break;

      const rows = hits.map((h) => ({
        source: "grants.gov",
        opportunity_id: String(h.id),
        opportunity_number: h.number ?? null,
        title: h.title ?? "Untitled opportunity",
        agency: h.agency ?? null,
        agency_code: h.agencyCode ?? null,
        posted_date: toDate(h.openDate),
        close_date: toDate(h.closeDate),
        cfda_numbers: Array.isArray(h.cfdaList) ? h.cfdaList : [],
        opp_status: h.oppStatus ?? null,
        source_url: `https://www.grants.gov/search-results-detail/${h.id}`,
        fetched_at: new Date().toISOString(),
      }));

      const { error } = await admin
        .from("grant_opportunities_raw")
        .upsert(rows, { onConflict: "source,opportunity_id" });
      if (error) throw new Error(`upsert failed: ${error.message}`);
      upserted += rows.length;
      rows.forEach((r) => idsNeedingDetail.push(r.opportunity_id));

      const total = payload?.data?.hitCount ?? 0;
      if ((page + 1) * PAGE_SIZE >= total) break;
      page++;
    }

    // Enrich a bounded batch of rows that still lack detail data
    const { data: pending } = await admin
      .from("grant_opportunities_raw")
      .select("opportunity_id")
      .eq("source", "grants.gov")
      .in("opportunity_id", idsNeedingDetail.slice(0, 500))
      .is("details_fetched_at", null)
      .limit(MAX_DETAIL_FETCHES);

    let enriched = 0;
    for (const row of pending ?? []) {
      try {
        const res = await fetch(DETAIL_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ opportunityId: Number(row.opportunity_id) }),
        });
        if (!res.ok) continue;
        const d = (await res.json())?.data;
        const s = d?.synopsis ?? {};
        await admin
          .from("grant_opportunities_raw")
          .update({
            description: stripHtml(s.synopsisDesc),
            award_floor: toNumber(s.awardFloor),
            award_ceiling: toNumber(s.awardCeiling),
            eligible_applicant_types: (s.applicantTypes ?? []).map((t: any) => t.description).filter(Boolean),
            funding_categories: (s.fundingActivityCategories ?? []).map((t: any) => t.description).filter(Boolean),
            archive_date: toDate(s.archiveDateStr),
            close_date: toDate(s.responseDateStr),
            details_fetched_at: new Date().toISOString(),
            raw: d ?? {},
          })
          .eq("source", "grants.gov")
          .eq("opportunity_id", row.opportunity_id);
        enriched++;
      } catch (_e) {
        // skip this item; it stays pending for the next run
      }
    }

    await finish("idle", { last_success_at: new Date().toISOString(), items_synced: upserted });
    return json({ ok: true, upserted, enriched, pages: page + 1 });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("grants-gov-sync failed", message);
    await finish("failed", { last_error: message });
    return json({ error: message }, 500);
  }
});
