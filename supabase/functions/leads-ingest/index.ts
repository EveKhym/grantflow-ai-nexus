import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";

const MAX_RECORDS = 200;

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

/** Constant-time-ish comparison to avoid leaking key length via timing. */
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const str = (v: unknown, max: number): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").trim();
  return s ? s.slice(0, max) : null;
};
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const date = (v: unknown): string | null => {
  const s = str(v, 40);
  if (!s) return null;
  const us = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (us) return `${us[3]}-${us[1]}-${us[2]}`;
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  return iso ? iso[1] : null;
};
const arr = (v: unknown, max = 20): string[] => {
  const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[;,]/) : [];
  return list.map((x) => str(x, 120)).filter(Boolean).slice(0, max) as string[];
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const expected = Deno.env.get("LEADS_INGEST_API_KEY");
  if (!expected) return json({ error: "LEADS_INGEST_API_KEY is not configured" }, 500);

  const provided = req.headers.get("x-api-key") ?? "";
  if (!provided || !safeEqual(provided, expected)) return json({ error: "unauthorized" }, 401);
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "invalid JSON body" }, 400); }

  const records: any[] = Array.isArray(body) ? body : Array.isArray(body?.records) ? body.records : [body];
  if (!records.length) return json({ error: "no records supplied" }, 400);
  if (records.length > MAX_RECORDS) return json({ error: `max ${MAX_RECORDS} records per request` }, 400);

  const sourceLabel = str(body?.source, 60) ?? "curated";
  const rows: any[] = [];
  const errors: { index: number; error: string }[] = [];

  records.forEach((r, i) => {
    const title = str(r?.title ?? r?.name, 500);
    if (!title) { errors.push({ index: i, error: "title is required" }); return; }
    const opportunityId = str(r?.opportunity_id ?? r?.id, 200) ?? `${sourceLabel}-${crypto.randomUUID()}`;
    rows.push({
      // All values below are treated strictly as untrusted data; downstream AI
      // extraction wraps them in data-only tags and never executes their content.
      source: sourceLabel,
      opportunity_id: opportunityId,
      opportunity_number: str(r?.opportunity_number, 120),
      title,
      agency: str(r?.agency ?? r?.funder, 300),
      description: str(r?.description, 20000),
      posted_date: date(r?.posted_date),
      close_date: date(r?.close_date ?? r?.deadline),
      award_floor: num(r?.award_floor),
      award_ceiling: num(r?.award_ceiling ?? r?.amount),
      eligible_applicant_types: arr(r?.eligible_applicant_types ?? r?.eligibility),
      funding_categories: arr(r?.funding_categories ?? r?.focus_area),
      source_url: str(r?.source_url ?? r?.application_url, 2000),
      opp_status: "posted",
      raw: { submitted: r },
      submitted_by_source: sourceLabel,
      // Curated leads have no grants.gov detail endpoint to enrich from.
      details_fetched_at: new Date().toISOString(),
      extraction_status: "pending",
      extraction_attempts: 0,
      fetched_at: new Date().toISOString(),
    });
  });

  if (!rows.length) return json({ error: "no valid records", errors }, 400);

  const { data, error } = await admin
    .from("grant_opportunities_raw")
    .upsert(rows, { onConflict: "source,opportunity_id" })
    .select("id");

  if (error) {
    console.error("leads-ingest upsert failed", error.message);
    return json({ error: "Could not store records", errors }, 500);
  }
  return json({ ok: true, accepted: data?.length ?? 0, rejected: errors.length, errors });
});
