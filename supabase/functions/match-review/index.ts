// AI review of each organization's best deterministic matches (hourly :55, after briefing-prep; x-cron-secret).
// Explanations and a bounded ranking nudge only; eligibility and tiers stay deterministic (see _shared/matchReview.ts).
// Without LOVABLE_API_KEY it records the reason and does nothing else; recommendations keep working deterministically.
import { adminClient, requireCronOrPlatformAdmin } from "../_shared/auth.ts";
import { corsHeaders, errorResponse, json } from "../_shared/http.ts";
import { AI_MODEL, AiUnavailableError, callTool } from "../_shared/ai.ts";
import { REVIEW_SYSTEM, REVIEW_TOOL, type ReviewInputCompany, reviewPrompt, runMatchReview } from "../_shared/matchReview.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    await requireCronOrPlatformAdmin(req);
    const admin = adminClient();
    const startedAt = new Date().toISOString();
    const log = (status: string, stats: unknown, error?: string) =>
      admin.from("job_runs").insert({ job: "match-review", started_at: startedAt, finished_at: new Date().toISOString(), status, stats, error });
    if (!Deno.env.get("LOVABLE_API_KEY")) {
      await log("failed", {}, "LOVABLE_API_KEY is not configured; recommendations use deterministic ranking only");
      return json({ configured: false });
    }
    const perOrgDaily = Number(Deno.env.get("AI_MATCH_REVIEW_DAILY_PER_ORG") ?? 3) || 3;
    const global = Number(Deno.env.get("AI_DAILY_GLOBAL_LIMIT") ?? 1000) || 1000;
    let unavailable = false;
    const result = await runMatchReview({
      model: AI_MODEL,
      workList: async () => {
        const { data, error } = await admin.rpc("matches_for_ai_review", { _per_company: 8, _max_companies: 25 });
        if (error) throw new Error(error.message);
        return (data ?? []) as ReviewInputCompany[];
      },
      claimBudget: async (companyId) => {
        if (unavailable) return false;
        const { data, error } = await admin.rpc("claim_ai_budget", {
          _company_id: companyId, _user_id: null, _feature: "matching", _units: 1, _company_daily_limit: perOrgDaily, _global_daily_limit: global,
        });
        if (error) throw new Error(error.message);
        return data === true;
      },
      review: async (c) => {
        try {
          return await callTool({ system: REVIEW_SYSTEM, user: reviewPrompt(c), tool: REVIEW_TOOL, maxTokens: 3000 });
        } catch (e) {
          if (e instanceof AiUnavailableError) unavailable = true; // credits or rate limit: stop spending this run
          throw e;
        }
      },
      record: async (companyId, r) => {
        const { error } = await admin.rpc("record_ai_review", {
          _company_id: companyId, _opportunity_id: r.opportunity_id,
          _review: { relevance: r.relevance, explanation: r.explanation, concerns: r.concerns, evidence: r.evidence, adjust: r.adjust, model: r.model },
        });
        if (error) throw new Error(error.message);
      },
    });
    if (result.companies > 0) {
      await log(result.failed.length === 0 ? "ok" : result.reviewed > 0 ? "partial" : "failed",
        { ...result, failures: result.failed });
    }
    return json(result);
  } catch (e) {
    return errorResponse(e);
  }
});
