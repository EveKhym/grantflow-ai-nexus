// Email intake (founder instruction 2026-12-07 §2). Subscribers forward procurement and grant notifications to their
// organization's address (opps+<token>@<INTAKE_EMAIL_DOMAIN>). Resend receives the mail and calls this webhook.
// Security:
//   * the webhook must carry a valid Svix signature (RESEND_INBOUND_WEBHOOK_SECRET) less than 5 minutes old;
//   * the token routes to exactly one organization; only its members or senders it allowed are processed, and nothing
//     else is read (the body of a rejected message is never fetched);
//   * message ids are unique (replays are ignored);
//   * email content is data: it is classified and extracted, never followed; links whose visible text names another
//     site are flagged and never used as the application link;
//   * attachments: at most 5, PDF/DOCX/TXT only, 10 MB each, type checked by content; stored in the organization's vault,
//     never executed or rendered;
//   * results are private to the organization (private_opportunities), never added to the shared catalog.
// Off until INTAKE_EMAIL_DOMAIN, RESEND_INBOUND_WEBHOOK_SECRET and RESEND_API_KEY are configured.
import { adminClient } from "../_shared/auth.ts";
import { corsHeaders, json } from "../_shared/http.ts";
import { AI_MODEL, callTool } from "../_shared/ai.ts";
import { classifyNotification, EXTRACT_TOOL, htmlToLines, linksFromHtml, type RawAi } from "../_shared/intake/extract.ts";
import { documentText } from "../_shared/intake/documents.ts";
import { safeFetch } from "../_shared/intake/fetchGuard.ts";
import { extractOpportunity } from "../_shared/intake/pipeline.ts";
import { toPrivateRow } from "../_shared/intake/record.ts";
import { ATTACHMENT_RULES, attachmentDecision, getReceivedEmail, listReceivedAttachments, verifySvix } from "../_shared/intake/resend.ts";

type Admin = ReturnType<typeof adminClient>;
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

const safeName = (n: string) => n.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(-120) || "attachment";

async function process(admin: Admin, messageRowId: string, companyId: string, emailId: string, subject: string, from: string) {
  const apiKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const finish = (patch: Record<string, unknown>) => admin.from("inbound_messages").update(patch).eq("id", messageRowId);
  try {
    const email = await getReceivedEmail(emailId, apiKey);
    const html = email.html ?? "";
    const bodyText = (email.text && email.text.trim()) ? email.text : htmlToLines(html);
    const links = html ? linksFromHtml(html) : [];
    const cls = classifyNotification(subject, bodyText);
    if (!cls.is_opportunity) {
      await finish({ status: "not_opportunity", classification: { ...cls, links: links.filter((l) => !l.suspicious).slice(0, 25) },
        status_detail: cls.kind === "newsletter" ? "Newsletter or digest: open it and import the individual opportunities you want." :
          cls.kind === "award_notice" ? "Award notice (no action needed)." : "Not recognised as a solicitation or funding notice." });
      return;
    }
    // Attachments (decided before download).
    const { data: company } = await admin.from("companies").select("owner_id").eq("id", companyId).maybeSingle();
    const attachmentLog: Record<string, unknown>[] = [];
    let attachmentText = "";
    let firstDocId: string | null = null;
    const atts = await listReceivedAttachments(emailId, apiKey).catch(() => []);
    for (const [i, a] of atts.entries()) {
      if (i >= ATTACHMENT_RULES.maxCount) { attachmentLog.push({ name: a.filename, accepted: false, reason: "more than 5 attachments" }); continue; }
      const decision = attachmentDecision(a);
      if (!decision.accept) { attachmentLog.push({ name: a.filename, accepted: false, reason: decision.reason }); continue; }
      try {
        const got = await safeFetch(a.download_url!, { robots: false, maxBytes: ATTACHMENT_RULES.maxBytes });
        const doc = await documentText(got.bytes);
        const docId = crypto.randomUUID();
        const path = `${companyId}/${docId}/${safeName(a.filename ?? "attachment")}`;
        const up = await admin.storage.from("vault").upload(path, got.bytes, { contentType: doc.kind === "pdf" ? "application/pdf" : "application/octet-stream", upsert: false });
        if (!up.error && company?.owner_id) {
          await admin.from("documents").insert({ id: docId, company_id: companyId, uploaded_by: company.owner_id, file_name: safeName(a.filename ?? "attachment"),
            storage_path: path, file_size: got.bytes.byteLength, mime_type: doc.kind === "pdf" ? "application/pdf" : null, category: "other",
            notes: `Received by email from ${from.slice(0, 120)} (${subject.slice(0, 120)}). Read as text only.` });
          firstDocId = firstDocId ?? docId;
        }
        attachmentText += `\n\n--- Attachment: ${safeName(a.filename ?? "")} ---\n${doc.text.slice(0, 150_000)}`;
        attachmentLog.push({ name: a.filename, accepted: true, kind: doc.kind, document_id: up.error ? null : docId });
      } catch (e) {
        attachmentLog.push({ name: a.filename, accepted: false, reason: String((e as Error)?.message ?? e).slice(0, 160) });
      }
    }
    const text = `${subject}\n\n${bodyText}${attachmentText}`.slice(0, 400_000);
    const perOrg = Number(Deno.env.get("AI_IMPORT_DAILY_PER_ORG") ?? 20) || 20;
    const global = Number(Deno.env.get("AI_DAILY_GLOBAL_LIMIT") ?? 1000) || 1000;
    const { extraction, method, dropped, model } = await extractOpportunity(text, { subject, suspiciousLinks: links.filter((l) => l.suspicious).map((l) => l.url) }, {
      aiConfigured: !!Deno.env.get("LOVABLE_API_KEY"),
      model: AI_MODEL,
      claimBudget: async () => {
        const { data, error } = await admin.rpc("claim_ai_budget", { _company_id: companyId, _user_id: null, _feature: "extraction", _units: 1,
          _company_daily_limit: perOrg, _global_daily_limit: global });
        return !error && data === true;
      },
      callAi: ({ system, user }) => callTool<RawAi>({ system, user, tool: EXTRACT_TOOL, maxTokens: 3500 }),
    });
    const row = toPrivateRow(extraction, { companyId, userId: null, origin: "email", documentId: firstDocId, inboundMessageId: messageRowId,
      sourceText: text, method, model, dropped });
    const ins = await admin.from("private_opportunities").insert(row).select("id").maybeSingle();
    if (ins.error?.code === "23505") {
      await finish({ status: "duplicate", classification: cls, attachments: attachmentLog, status_detail: "Already imported for this organization (same solicitation)." });
      return;
    }
    if (ins.error) throw new Error(ins.error.message);
    await finish({ status: "processed", classification: cls, attachments: attachmentLog, private_opportunity_id: ins.data!.id,
      status_detail: extraction.warnings.join(" ").slice(0, 1000) || null });
  } catch (e) {
    await finish({ status: "failed", status_detail: String((e as Error)?.message ?? e).slice(0, 500) });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("RESEND_INBOUND_WEBHOOK_SECRET") ?? "";
  if (!secret || !Deno.env.get("RESEND_API_KEY") || !Deno.env.get("INTAKE_EMAIL_DOMAIN")) return json({ configured: false }, 503);
  const raw = await req.text();
  if (raw.length > 1_000_000 || !(await verifySvix(secret, req.headers, raw))) return json({ error: "invalid signature" }, 401);
  let event: { type?: string; data?: Record<string, unknown> };
  try { event = JSON.parse(raw); } catch { return json({ error: "bad payload" }, 400); }
  if (event.type !== "email.received" || !event.data) return json({ ignored: event.type ?? "unknown" });

  const d = event.data;
  const emailId = String(d.email_id ?? d.id ?? "");
  if (!emailId) return json({ error: "no email id" }, 400);
  const from = String(d.from ?? "").slice(0, 320);
  const subject = String(d.subject ?? "").slice(0, 500);
  const domain = (Deno.env.get("INTAKE_EMAIL_DOMAIN") ?? "").toLowerCase();
  const recipients = (Array.isArray(d.to) ? d.to : [d.to]).map((t) => String(t ?? "")).filter((t) => t.toLowerCase().includes(`@${domain}`));

  const admin = adminClient();
  let route: { company_id: string | null; accepted: boolean; reason?: string; has_access?: boolean } = { company_id: null, accepted: false, reason: "unknown_address" };
  for (const to of recipients) {
    const { data } = await admin.rpc("intake_route", { _to: to, _from: from });
    if (data?.accepted) { route = data; break; }
    if (data?.company_id && !route.company_id) route = data;
  }
  const status = route.accepted ? (route.has_access === false ? "rejected_sender" : "received") : (route.reason ?? "unknown_address");
  const ins = await admin.from("inbound_messages").insert({
    company_id: route.company_id, provider: "resend", provider_message_id: emailId, from_address: from, subject,
    status, status_detail: route.accepted && route.has_access === false ? "The organization has no active subscription." : null,
  }).select("id").maybeSingle();
  if (ins.error?.code === "23505") return json({ duplicate: true });
  if (ins.error) return json({ error: "could not record the message" }, 500);
  if (status !== "received" || !route.company_id) return json({ accepted: false });

  const work = process(admin, ins.data!.id, route.company_id, emailId, subject, from);
  if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) { EdgeRuntime.waitUntil(work); return json({ accepted: true, queued: true }); }
  await work;
  return json({ accepted: true });
});
