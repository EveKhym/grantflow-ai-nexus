// Sends prepared daily briefings at each subscriber's chosen local time (cron every 5 minutes, x-cron-secret).
// The database decides who is due and what the briefing says (app_private.prepare_briefings); this function only
// delivers. Without RESEND_API_KEY nothing is claimed: deliveries stay queued and the app still shows the briefing.
import { adminClient, requireCronOrPlatformAdmin } from "../_shared/auth.ts";
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { BRAND } from "../_shared/brand.ts";
import { type Delivery, resendSender, runBriefingEmail } from "../_shared/briefingEmail.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    await requireCronOrPlatformAdmin(req);
    const admin = adminClient();
    const apiKey = Deno.env.get("RESEND_API_KEY");
    if (!apiKey) {
      // Record the misconfiguration at most once an hour so job health shows it without flooding job_runs.
      const { data: recent } = await admin.from("job_runs").select("id").eq("job", "briefing-email")
        .gte("started_at", new Date(Date.now() - 3600_000).toISOString()).limit(1);
      if (!recent?.length) {
        await admin.from("job_runs").insert({ job: "briefing-email", status: "failed", finished_at: new Date().toISOString(),
          error: "RESEND_API_KEY is not configured; briefings are queued and visible in the app" });
      }
      return json({ configured: false });
    }
    const startedAt = new Date().toISOString();
    const result = await runBriefingEmail({
      claim: async (limit) => {
        const { data, error } = await admin.rpc("claim_briefing_deliveries", { _limit: limit });
        if (error) throw error;
        return (data ?? []) as Delivery[];
      },
      finish: async (f) => {
        const { error } = await admin.rpc("finish_briefing_delivery", { _id: f.id, _status: f.status, _error: f.error ?? null, _provider_id: f.providerId ?? null });
        if (error) console.error("finish_briefing_delivery", error.message);
      },
      send: resendSender(apiKey, BRAND.emailFrom),
    }, BRAND.appUrl);
    if (result.claimed > 0) {
      await admin.from("job_runs").insert({ job: "briefing-email", started_at: startedAt, finished_at: new Date().toISOString(),
        status: result.failed === 0 ? "ok" : result.sent > 0 ? "partial" : "failed", stats: result });
    }
    return json(result);
  } catch (e) {
    return errorResponse(e);
  }
});
