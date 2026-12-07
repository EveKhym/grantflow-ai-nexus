// AI pass over an application's source texts to find requirements the rules missed (PROJECT_REQUIREMENTS §9.4).
// Every requirement must quote the source verbatim; it is added to the compliance matrix as an "ai" item (open, for a
// person to confirm). It never changes eligibility items, which are deterministic, and never approves anything.
import { adminClient, requireCompanyRole, requireUser } from "../_shared/auth.ts";
import { corsHeaders, errorResponse, HttpError, isUuid, json } from "../_shared/http.ts";
import { callTool } from "../_shared/ai.ts";
import { type RequirementItem, REQUIREMENTS_SYSTEM, REQUIREMENTS_TOOL, validateRequirements } from "../_shared/application.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const admin = adminClient();
    const user = await requireUser(req, admin);
    const body = await req.json().catch(() => ({}));
    if (!isUuid(body?.grantId)) throw new HttpError(400, "invalid input");
    const { data: g } = await admin.from("grants").select("id, company_id, opportunity_id, private_opportunity_id, requirements, prepared_at").eq("id", body.grantId).maybeSingle();
    if (!g) throw new HttpError(404, "Not found");
    await requireCompanyRole(g.company_id, user.id, "grant_writer", admin);
    if (!g.prepared_at) throw new HttpError(409, "Prepare the application first.");

    let source = "";
    if (g.opportunity_id) {
      const { data: o } = await admin.from("funding_opportunities").select("summary, eligibility_text, application_instructions, submission_method, required_documents, application_questions, award_restrictions, reporting_requirements")
        .eq("id", g.opportunity_id).maybeSingle();
      if (o) source = [o.summary, o.eligibility_text, o.application_instructions, o.submission_method, (o.required_documents ?? []).join("\n"),
        JSON.stringify(o.application_questions ?? []), o.award_restrictions, o.reporting_requirements].filter(Boolean).join("\n\n");
    } else if (g.private_opportunity_id) {
      const { data: p } = await admin.from("private_opportunities").select("company_id, source_text").eq("id", g.private_opportunity_id).maybeSingle();
      if (p && p.company_id === g.company_id) source = String(p.source_text ?? "");
    }
    if (source.replace(/\s/g, "").length < 200) return json({ added: 0, note: "There isn't enough official text to analyse. Import the full solicitation document to extract more requirements." });

    if (!Deno.env.get("LOVABLE_API_KEY")) throw new HttpError(503, "AI analysis is not configured yet; the rule-based checklist is still available.");
    const perOrg = Number(Deno.env.get("AI_DRAFT_DAILY_PER_ORG") ?? 40) || 40;
    const global = Number(Deno.env.get("AI_DAILY_GLOBAL_LIMIT") ?? 1000) || 1000;
    const { data: ok } = await admin.rpc("claim_ai_budget", { _company_id: g.company_id, _user_id: user.id, _feature: "application_prep",
      _units: 1, _company_daily_limit: perOrg, _global_daily_limit: global });
    if (ok !== true) throw new HttpError(429, "Today's AI limit for this organization has been reached.");

    const res = await callTool<{ requirements?: unknown }>({ system: REQUIREMENTS_SYSTEM, user: `<source>${source.replace(/<\/?source[^>]*>/gi, " ").slice(0, 60000)}</source>`,
      tool: REQUIREMENTS_TOOL, maxTokens: 4000 });
    const existing = (Array.isArray(g.requirements) ? g.requirements : []) as RequirementItem[];
    const { accepted, dropped } = await validateRequirements(res?.requirements, source, existing);
    if (accepted.length) {
      const { error } = await admin.from("grants").update({ requirements: [...existing, ...accepted].slice(0, 200) }).eq("id", g.id);
      if (error) throw new Error(error.message);
    }
    return json({ added: accepted.length, dropped: dropped.length });
  } catch (e) {
    return errorResponse(e);
  }
});
