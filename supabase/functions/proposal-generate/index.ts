// Draft one section of a grant application or contract proposal for human review (PROJECT_REQUIREMENTS §9.4).
// Inputs: the organization and its confirmed profile facts, the linked opportunity (catalog listing or private import,
// including an excerpt of the solicitation text), the compliance matrix and the user's budget lines.
// APPROVAL GATE: this function only returns draft text. It never writes to the application or changes its stage;
// approval and submission are human actions enforced in the database (approve_application, enforce_submission_gate).
import { adminClient, requireCompanyRole, requireUser } from "../_shared/auth.ts";
import { corsHeaders, errorResponse, HttpError, isUuid, json } from "../_shared/http.ts";
import { AI_DRAFTING_MODEL, AI_URL, aiApiKey } from "../_shared/ai.ts";
import { cleanDraft, DRAFT_SYSTEM, draftPrompt, SECTIONS } from "../_shared/application.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const admin = adminClient();
    const user = await requireUser(req, admin);
    const body = await req.json().catch(() => ({}));
    const section = typeof body?.section === "string" ? body.section : "";
    if (!isUuid(body?.grantId) || !SECTIONS[section]) throw new HttpError(400, "invalid input");

    const { data: grant } = await admin.from("grants").select("*").eq("id", body.grantId).maybeSingle();
    if (!grant) throw new HttpError(404, "Not found");
    await requireCompanyRole(grant.company_id, user.id, "grant_writer", admin);
    const [{ data: company }, { data: profile }] = await Promise.all([
      admin.from("companies").select("name, entity_type, mission, programs, target_population, founder_name, website").eq("id", grant.company_id).maybeSingle(),
      admin.from("applicant_profiles").select("*").eq("company_id", grant.company_id).maybeSingle(),
    ]);
    if (!company) throw new HttpError(404, "Not found");

    let opportunity: Record<string, unknown> = { title: grant.name, funder: grant.funder, amount: grant.amount, deadline: grant.deadline,
      eligibility: grant.eligibility, description: grant.description };
    let excerpt: string | null = null;
    if (grant.opportunity_id) {
      const { data: o } = await admin.from("funding_opportunities").select("title, opportunity_number, provider_name, opportunity_kind, solicitation_type, summary, eligibility_text, application_instructions, submission_method, amount_min, amount_max, close_date, required_documents, application_questions, place_of_performance")
        .eq("id", grant.opportunity_id).maybeSingle();
      if (o) opportunity = o;
    } else if (grant.private_opportunity_id) {
      const { data: p } = await admin.from("private_opportunities").select("title, opportunity_number, provider_name, opportunity_kind, solicitation_type, summary, eligibility_text, application_instructions, amount_max, close_date, required_documents, source_text, company_id")
        .eq("id", grant.private_opportunity_id).maybeSingle();
      if (p && p.company_id === grant.company_id) {
        const { source_text, company_id: _c, ...rest } = p;
        opportunity = rest;
        excerpt = source_text ? String(source_text).slice(0, 12000) : null;
      }
    }

    const apiKey = aiApiKey();
    if (!apiKey) throw new HttpError(503, "AI drafting is not configured yet. You can write this section yourself.");
    const perOrg = Number(Deno.env.get("AI_DRAFT_DAILY_PER_ORG") ?? 40) || 40;
    const global = Number(Deno.env.get("AI_DAILY_GLOBAL_LIMIT") ?? 1000) || 1000;
    const { data: ok } = await admin.rpc("claim_ai_budget", { _company_id: grant.company_id, _user_id: user.id, _feature: "application_prep",
      _units: 1, _company_daily_limit: perOrg, _global_daily_limit: global });
    if (ok !== true) throw new HttpError(429, "Today's AI drafting limit for this organization has been reached. Try again tomorrow.");

    const prompt = draftPrompt({ section, company, profile, opportunity, excerpt,
      requirements: Array.isArray(grant.requirements) ? grant.requirements : [], budget: grant.budget ?? null });
    const aiRes = await fetch(AI_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: AI_DRAFTING_MODEL, max_tokens: 2500, messages: [{ role: "system", content: DRAFT_SYSTEM }, { role: "user", content: prompt }] }),
    });
    if (aiRes.status === 429) throw new HttpError(429, "Rate limit. Try again shortly.");
    if (aiRes.status === 402) throw new HttpError(503, "AI capacity is temporarily unavailable.");
    if (!aiRes.ok) throw new HttpError(502, "AI service error");
    const data = await aiRes.json();
    const { content, removed } = cleanDraft(String(data.choices?.[0]?.message?.content ?? ""));
    return json({ content, removed_promises: removed, placeholders: (content.match(/\[[^\]]{2,80}\]/g) ?? []).length });
  } catch (e) {
    return errorResponse(e);
  }
});
