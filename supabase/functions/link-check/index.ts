// Official-link monitoring (§8.7, §8.13; acceptance test #10).
// Checks the official source URL of active catalog entries; a definitive failure (404/410, DNS error)
// marks the link broken, which the database turns into "Unable to verify" plus a broken-link flag.
// Bot protection (401/403/429) and timeouts are inconclusive and never mark a link broken.
import { adminClient, requireCronOrPlatformAdmin } from "../_shared/auth.ts";
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { classifyLinkResult } from "../_shared/discovery/linkCheck.ts";
import { mapLimit } from "../_shared/discovery/util.ts";

const BATCH = 50;
const RECHECK_DAYS = 7;
const ACTIVE = ["verified_open", "upcoming", "rolling", "deadline_changed", "incomplete_information", "verification_pending", "unable_to_verify"];

async function probe(url: string): Promise<{ status: number | null; error?: string }> {
  for (const method of ["HEAD", "GET"]) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const res = await fetch(url, { method, redirect: "follow", signal: ctrl.signal, headers: { "User-Agent": "SynaraFundingOS-linkcheck/1.0" } });
      await res.body?.cancel();
      // Some servers reject HEAD; retry those with GET.
      if (method === "HEAD" && (res.status === 405 || res.status === 403 || res.status === 501)) continue;
      return { status: res.status };
    } catch (e) {
      if (method === "GET") return { status: null, error: e instanceof Error ? e.name + ": " + e.message : String(e) };
    } finally {
      clearTimeout(timer);
    }
  }
  return { status: null, error: "no response" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    await requireCronOrPlatformAdmin(req);
    const admin = adminClient();
    const staleBefore = new Date(Date.now() - RECHECK_DAYS * 86_400_000).toISOString();
    const { data: rows, error } = await admin
      .from("funding_opportunities")
      .select("id, official_source_url")
      .in("verification_status", ACTIVE)
      .not("official_source_url", "is", null)
      .or(`last_link_check_at.is.null,last_link_check_at.lt.${staleBefore}`)
      .order("last_link_check_at", { ascending: true, nullsFirst: true })
      .limit(BATCH);
    if (error) throw new Error(error.message);

    const summary = { checked: 0, working: 0, broken: 0, inconclusive: 0 };
    await mapLimit(rows ?? [], 5, async (r) => {
      const result = await probe(String(r.official_source_url));
      const ok = classifyLinkResult(result.status, result.error);
      const { error: e } = await admin.rpc("record_link_check", {
        _opportunity_id: r.id, _http_status: result.status, _ok: ok, _details: { url: r.official_source_url, error: result.error ?? null },
      });
      if (e) throw new Error(e.message);
      summary.checked++;
      if (ok === true) summary.working++; else if (ok === false) summary.broken++; else summary.inconclusive++;
    });
    return json({ ok: true, ...summary });
  } catch (e) {
    return errorResponse(e);
  }
});
