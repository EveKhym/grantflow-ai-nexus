import { requireCronOrPlatformAdmin } from "../_shared/auth.ts";
import { errorResponse } from "../_shared/http.ts";
import { BRAND } from "../_shared/brand.ts";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";

const JOB = "deadline-alerts";
const LEASE_MINUTES = 10;
const WINDOWS = [14, 7, 2, 0];
const MAX_EMAILS = 200;

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);


function esc(s: unknown) {
  return String(s ?? "").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]!));
}

function dayString(offset: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

async function setJob(status: string, patch: Record<string, unknown> = {}) {
  await admin.from("sync_jobs").update({ status, lease_until: null, ...patch }).eq("job_name", JOB);
}

async function sendEmail(apiKey: string, to: string, subject: string, html: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: BRAND.emailFrom, to: [to], subject, html }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // Audit S3: only the scheduler (x-cron-secret) or a platform admin may run this job.
  try { await requireCronOrPlatformAdmin(req); } catch (e) { return errorResponse(e); }
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) {
    await setJob("paused", { paused_reason: "RESEND_API_KEY is not configured" });
    return json({ error: "RESEND_API_KEY is not configured" }, 500);
  }

  let dryRun = false;
  try {
    const body = await req.json();
    dryRun = body?.dryRun === true;
  } catch { /* no body */ }

  try {
    const { data: job } = await admin.from("sync_jobs").select("*").eq("job_name", JOB).maybeSingle();
    if (!job) return json({ error: "sync job row missing" }, 500);
    const now = new Date();
    if (job.status === "running" && job.lease_until && new Date(job.lease_until) > now) {
      return json({ skipped: true, reason: "already running" });
    }
    const lease = new Date(now.getTime() + LEASE_MINUTES * 60_000).toISOString();
    const { data: claimed } = await admin
      .from("sync_jobs")
      .update({ status: "running", lease_until: lease, last_run_at: now.toISOString() })
      .eq("job_name", JOB)
      .or(`lease_until.is.null,lease_until.lt.${now.toISOString()}`)
      .select("job_name");
    if (!claimed?.length) return json({ skipped: true, reason: "lock not acquired" });

    const dates = WINDOWS.map((w) => ({ days: w, date: dayString(w) }));
    const dateList = dates.map((d) => d.date);

    const { data: grants } = await admin
      .from("grants")
      .select("id, company_id, name, funder, deadline, assigned_to, created_by, stage, companies(name, owner_id)")
      .in("deadline", dateList)
      .not("stage", "in", "(submitted,approved,rejected,archived)");

    const { data: tasks } = await admin
      .from("tasks")
      .select("id, company_id, title, due_date, assigned_to, created_by, status, companies(name, owner_id)")
      .in("due_date", dateList)
      .not("status", "in", "(done)");

    // Collect recipients: assignee, creator, company owner.
    const userIds = new Set<string>();
    for (const r of [...(grants ?? []), ...(tasks ?? [])] as any[]) {
      for (const id of [r.assigned_to, r.created_by, r.companies?.owner_id]) if (id) userIds.add(id);
    }
    const { data: profiles } = userIds.size
      ? await admin.from("profiles").select("id, email, display_name").in("id", [...userIds])
      : { data: [] as any[] };
    const emailOf = new Map<string, string>(
      (profiles ?? []).filter((p: any) => Boolean(p.email)).map((p: any) => [p.id as string, p.email as string] as [string, string]),
    );

    type Item = { entityType: "grant" | "task"; id: string; companyId: string; title: string; subtitle: string; date: string; days: number; recipients: string[]; link: string };
    const items: Item[] = [];

    for (const g of (grants ?? []) as any[]) {
      const days = dates.find((d) => d.date === g.deadline)?.days ?? 0;
      const recipients = [...new Set([g.assigned_to, g.created_by, g.companies?.owner_id].map((id) => emailOf.get(id)).filter(Boolean) as string[])];
      items.push({ entityType: "grant", id: g.id, companyId: g.company_id, title: g.name, subtitle: `${g.funder ?? "Grant"} · ${g.companies?.name ?? ""}`, date: g.deadline, days, recipients, link: `${BRAND.appUrl}/grants/${g.id}` });
    }
    for (const t of (tasks ?? []) as any[]) {
      const days = dates.find((d) => d.date === t.due_date)?.days ?? 0;
      const recipients = [...new Set([t.assigned_to, t.created_by, t.companies?.owner_id].map((id) => emailOf.get(id)).filter(Boolean) as string[])];
      items.push({ entityType: "task", id: t.id, companyId: t.company_id, title: t.title, subtitle: `Task · ${t.companies?.name ?? ""}`, date: t.due_date, days, recipients, link: `${BRAND.appUrl}/tasks` });
    }

    let sent = 0, skipped = 0, failed = 0;

    for (const item of items) {
      for (const to of item.recipients) {
        if (sent >= MAX_EMAILS) break;
        // Idempotent: unique on (entity, recipient, days_out) — a re-run skips finished work.
        const { error: claimErr } = await admin.from("notification_log").insert({
          company_id: item.companyId,
          entity_type: item.entityType,
          entity_id: item.id,
          recipient_email: to,
          days_out: item.days,
          status: dryRun ? "dry_run" : "sending",
        });
        if (claimErr) { skipped++; continue; }
        if (dryRun) { sent++; continue; }

        const when = item.days === 0 ? "is due today" : `is due in ${item.days} day${item.days === 1 ? "" : "s"}`;
        const subject = `${item.entityType === "grant" ? "Grant deadline" : "Task due"}: ${item.title} ${when}`;
        const html = `
          <div style="font-family:${BRAND.bodyFont};background:${BRAND.colors.bg};color:${BRAND.colors.text};padding:28px">
            <img src="${esc(BRAND.appUrl)}/brand/synara-logo-email.png" width="240" alt="${esc(BRAND.product)}" style="display:block;border:0;margin:0 0 16px;color:${BRAND.colors.gold};font-family:${BRAND.headingFont};font-size:20px">
            <p style="margin:0 0 6px;font-size:16px"><strong>${esc(item.title)}</strong> ${esc(when)}.</p>
            <p style="margin:0 0 4px;color:${BRAND.colors.muted};font-size:14px">${esc(item.subtitle)}</p>
            <p style="margin:0 0 18px;color:${BRAND.colors.muted};font-size:14px">Deadline: ${esc(item.date)}</p>
            <a href="${esc(item.link)}" style="background:${BRAND.colors.gold};color:${BRAND.colors.bg};border:0;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">Open in ${esc(BRAND.shortName)}</a>
          </div>`;

        try {
          await sendEmail(apiKey, to, subject, html);
          sent++;
          await admin.from("notification_log").update({ status: "sent" })
            .eq("entity_type", item.entityType).eq("entity_id", item.id)
            .eq("recipient_email", to).eq("days_out", item.days);
        } catch (e) {
          failed++;
          await admin.from("notification_log").update({ status: "failed", error: e instanceof Error ? e.message : "unknown" })
            .eq("entity_type", item.entityType).eq("entity_id", item.id)
            .eq("recipient_email", to).eq("days_out", item.days);
        }
      }
    }

    await setJob("idle", { last_success_at: new Date().toISOString(), items_synced: sent, last_error: failed ? `${failed} email(s) failed` : null });
    return json({ ok: true, checked: items.length, sent, skipped, failed, dryRun });
  } catch (e) {
    console.error(e);
    await setJob("idle", { last_error: e instanceof Error ? e.message : "unknown error" });
    return json({ error: e instanceof Error ? e.message : "unknown error" }, 500);
  }
});
