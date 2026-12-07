// Manual opportunity import (founder instruction 2026-12-07 §3): a subscriber pastes a link or text, or uploads an
// official announcement / RFP / RFQ / solicitation (PDF, DOCX, HTML, text). Synara extracts what the document states,
// keeps it private to the organization (never the shared catalog), links it to a matching public listing when one exists,
// and returns the deterministic eligibility assessment. The subscriber then prepares the application from it.
// Auth: signed-in member with Grant Writer role or higher, organization with an active subscription.
import { adminClient, requireCompanyRole, requireUser } from "../_shared/auth.ts";
import { corsHeaders, errorResponse, HttpError, isUuid, json } from "../_shared/http.ts";
import { AI_MODEL, callTool } from "../_shared/ai.ts";
import { EXTRACT_TOOL, type RawAi } from "../_shared/intake/extract.ts";
import { documentText, requireReadable, DocumentRefused } from "../_shared/intake/documents.ts";
import { FetchRefused, safeFetch } from "../_shared/intake/fetchGuard.ts";
import { extractOpportunity } from "../_shared/intake/pipeline.ts";
import { toPrivateRow } from "../_shared/intake/record.ts";

const MAX_UPLOAD = 15 * 1024 * 1024;
const key = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** The organization's earlier import of the same solicitation (same number, or same title when there is no number). */
async function findExisting(admin: ReturnType<typeof adminClient>, companyId: string, row: Record<string, unknown>): Promise<string | null> {
  const { data } = await admin.from("private_opportunities").select("id, opportunity_number, title")
    .eq("company_id", companyId).order("created_at", { ascending: false }).limit(1000);
  const hit = (data ?? []).find((r) => row.opportunity_number ? key(r.opportunity_number) === key(row.opportunity_number) : key(r.title) === key(row.title));
  return hit?.id ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const admin = adminClient();
    const user = await requireUser(req, admin);
    const body = await req.json().catch(() => ({}));
    const companyId = body?.companyId;
    const mode = body?.mode;
    if (!isUuid(companyId) || !["url", "text", "document"].includes(mode)) throw new HttpError(400, "invalid input");
    const role = await requireCompanyRole(companyId, user.id, "grant_writer", admin);

    let text = "";
    let htmlTitle: string | undefined;
    let originUrl: string | null = null;
    let documentId: string | null = null;
    let linkOk = false;
    try {
      if (mode === "url") {
        if (typeof body.url !== "string" || body.url.length > 2000) throw new HttpError(400, "invalid link");
        const fetched = await safeFetch(body.url);
        const doc = await documentText(fetched.bytes);
        text = requireReadable(doc.text); htmlTitle = doc.htmlTitle; originUrl = fetched.finalUrl; linkOk = true;
      } else if (mode === "text") {
        text = typeof body.text === "string" ? body.text.slice(0, 200_000) : "";
        if (text.replace(/\s/g, "").length < 80) throw new HttpError(400, "Paste the full announcement text (at least a few sentences).");
        if (typeof body.sourceUrl === "string" && /^https?:\/\//i.test(body.sourceUrl)) originUrl = body.sourceUrl.slice(0, 2000);
      } else {
        if (!isUuid(body.documentId)) throw new HttpError(400, "invalid document");
        const { data: d } = await admin.from("documents").select("id, company_id, storage_path, file_size, access_level")
          .eq("id", body.documentId).maybeSingle();
        if (!d || d.company_id !== companyId) throw new HttpError(404, "Not found");
        if (["owner_only", "admin_only", "no_access"].includes(d.access_level) && !["owner", "admin"].includes(role)) {
          throw new HttpError(403, "You don't have access to this document");
        }
        if ((d.file_size ?? 0) > MAX_UPLOAD) throw new HttpError(413, "That file is too large to import (15 MB maximum).");
        const { data: blob, error } = await admin.storage.from("vault").download(d.storage_path);
        if (error || !blob) throw new HttpError(404, "The file could not be read from the vault.");
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (bytes.byteLength > MAX_UPLOAD) throw new HttpError(413, "That file is too large to import (15 MB maximum).");
        const doc = await documentText(bytes);
        text = requireReadable(doc.text); htmlTitle = doc.htmlTitle; documentId = d.id;
      }
    } catch (e) {
      if (e instanceof FetchRefused || e instanceof DocumentRefused) return json({ error: e.message, reason: (e as FetchRefused).reason ?? "document" }, 422);
      throw e;
    }

    const perOrg = Number(Deno.env.get("AI_IMPORT_DAILY_PER_ORG") ?? 20) || 20;
    const global = Number(Deno.env.get("AI_DAILY_GLOBAL_LIMIT") ?? 1000) || 1000;
    const { extraction, method, dropped, model } = await extractOpportunity(text, { htmlTitle }, {
      aiConfigured: !!Deno.env.get("LOVABLE_API_KEY"),
      model: AI_MODEL,
      claimBudget: async () => {
        const { data, error } = await admin.rpc("claim_ai_budget", { _company_id: companyId, _user_id: user.id, _feature: "extraction",
          _units: 1, _company_daily_limit: perOrg, _global_daily_limit: global });
        return !error && data === true;
      },
      callAi: ({ system, user: prompt }) => callTool<RawAi>({ system, user: prompt, tool: EXTRACT_TOOL, maxTokens: 3500 }),
    });
    if (typeof body.title === "string" && body.title.trim().length >= 3) extraction.title = body.title.trim().slice(0, 500);

    const row = toPrivateRow(extraction, { companyId, userId: user.id, origin: mode === "text" ? "paste" : mode, originUrl, documentId,
      sourceText: text, method, model, dropped });
    if (linkOk) { row.link_status = "ok"; row.link_checked_at = new Date().toISOString(); }
    const ins = await admin.from("private_opportunities").insert(row).select("id, catalog_opportunity_id").maybeSingle();
    if (ins.error) {
      if (ins.error.code === "23505") {
        const existing = await findExisting(admin, companyId, row);
        return json({ duplicate: true, id: existing, message: "This opportunity was already imported for this organization." });
      }
      throw new Error(ins.error.message);
    }
    const { data: eligibility } = await admin.rpc("assess_private_opportunity", { _id: ins.data!.id });
    return json({ id: ins.data!.id, duplicate: false, catalog_opportunity_id: ins.data!.catalog_opportunity_id, method,
      warnings: extraction.warnings, eligibility });
  } catch (e) {
    return errorResponse(e);
  }
});
