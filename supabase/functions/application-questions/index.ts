// Application questions (grant Q&A and contract proposal Q&A).
//   action "extract": finds the questions in the official text (catalog listing or the imported solicitation) with their
//     word/character limits, by rules only, and adds the new ones. If none are found, typical questions are offered and
//     labelled as typical. Existing answers are never touched.
//   action "draft": drafts ONE answer with AI from the organization's confirmed profile plus vault documents the user picked
//     and is allowed to open. Missing facts become [MISSING: …] placeholders and are listed. The draft is returned to the
//     browser, not saved: a person reviews, edits and saves it.
// Grant writer role or above, plus an active subscription (requireCompanyRole). Nothing is submitted anywhere.
import { adminClient, requireCompanyRole, requireUser } from "../_shared/auth.ts";
import { corsHeaders, errorResponse, HttpError, isUuid, json } from "../_shared/http.ts";
import { aiConfigured, AiUnavailableError, callTool } from "../_shared/ai.ts";
import { documentText } from "../_shared/intake/documents.ts";
import { confirmedRegistrations } from "../_shared/application.ts";
import {
  ANSWER_SYSTEM, ANSWER_TOOL, answerPrompt, finishAnswer, newQuestions, type Question, roleCanUseDocument,
} from "../_shared/questions.ts";

const MAX_DOCS = 5;
const MAX_DOC_BYTES = 15 * 1024 * 1024;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const admin = adminClient();
    const user = await requireUser(req, admin);
    const body = await req.json().catch(() => ({}));
    if (!isUuid(body?.grantId) || !["extract", "draft"].includes(body?.action)) throw new HttpError(400, "invalid input");
    const { data: g } = await admin.from("grants").select("id, company_id, name, funder, application_kind, opportunity_id, private_opportunity_id, questions")
      .eq("id", body.grantId).maybeSingle();
    if (!g) throw new HttpError(404, "Not found");
    const role = await requireCompanyRole(g.company_id, user.id, "grant_writer", admin);
    const existing = (Array.isArray(g.questions) ? g.questions : []) as Question[];

    // Official text and listing facts for this application.
    let source = "";
    let listed: unknown[] = [];
    let opportunity: Record<string, unknown> = { title: g.name, funder: g.funder };
    if (g.opportunity_id) {
      const { data: o } = await admin.from("funding_opportunities").select("title, opportunity_number, provider_name, opportunity_kind, summary, application_instructions, application_questions, close_date")
        .eq("id", g.opportunity_id).maybeSingle();
      if (o) {
        const { application_questions, application_instructions, ...rest } = o;
        opportunity = rest;
        listed = Array.isArray(application_questions) ? application_questions : [];
        source = String(application_instructions ?? "");
      }
    } else if (g.private_opportunity_id) {
      const { data: p } = await admin.from("private_opportunities").select("company_id, title, provider_name, opportunity_kind, summary, close_date, source_text")
        .eq("id", g.private_opportunity_id).maybeSingle();
      if (p && p.company_id === g.company_id) {
        const { source_text, company_id: _c, ...rest } = p;
        opportunity = rest;
        source = String(source_text ?? "");
      }
    }

    if (body.action === "extract") {
      const { added, typical } = await newQuestions(existing, listed, source, g.application_kind === "contract" ? "contract" : "grant");
      if (added.length) {
        const { error } = await admin.from("grants").update({ questions: [...existing, ...added] }).eq("id", g.id);
        if (error) throw new HttpError(400, error.message);
      }
      return json({ added: added.length, typical, had_source_text: source.trim().length > 0 });
    }

    // action === "draft"
    const q = existing.find((x) => x.id === body.questionId);
    if (!q) throw new HttpError(404, "Question not found");
    const docIds: string[] = Array.isArray(body.documentIds) ? body.documentIds.filter(isUuid).slice(0, MAX_DOCS) : [];
    const docs: { document_id: string; file_name: string; text: string }[] = [];
    const skipped: string[] = [];
    if (docIds.length) {
      const { data: rows } = await admin.from("documents").select("id, company_id, file_name, storage_path, file_size, access_level").in("id", docIds);
      for (const d of rows ?? []) {
        if (d.company_id !== g.company_id || !roleCanUseDocument(role, d.access_level)) { skipped.push(d.file_name); continue; }
        if ((d.file_size ?? 0) > MAX_DOC_BYTES) { skipped.push(d.file_name); continue; }
        const { data: blob } = await admin.storage.from("vault").download(d.storage_path);
        if (!blob) { skipped.push(d.file_name); continue; }
        try {
          const t = await documentText(new Uint8Array(await blob.arrayBuffer()));
          if (t.text.trim().length < 20) { skipped.push(d.file_name); continue; }
          docs.push({ document_id: d.id, file_name: d.file_name, text: t.text.slice(0, 12000) });
        } catch { skipped.push(d.file_name); }
      }
    }

    if (!aiConfigured()) throw new HttpError(503, "AI drafting is not configured yet. You can write this answer yourself.");
    const perOrg = Number(Deno.env.get("AI_DRAFT_DAILY_PER_ORG") ?? 40) || 40;
    const global = Number(Deno.env.get("AI_DAILY_GLOBAL_LIMIT") ?? 1000) || 1000;
    const { data: ok } = await admin.rpc("claim_ai_budget", { _company_id: g.company_id, _user_id: user.id, _feature: "application_prep",
      _units: 1, _company_daily_limit: perOrg, _global_daily_limit: global });
    if (ok !== true) throw new HttpError(429, "Today's AI drafting limit for this organization has been reached. Try again tomorrow.");

    const [{ data: company }, { data: profile }] = await Promise.all([
      admin.from("companies").select("name, entity_type, mission, programs, target_population, founder_name, website").eq("id", g.company_id).maybeSingle(),
      admin.from("applicant_profiles").select("*").eq("company_id", g.company_id).maybeSingle(),
    ]);
    const p = (profile ?? {}) as Record<string, unknown>;
    const organization = {
      ...(company ?? {}), services: p.services_summary, capabilities: p.capabilities, focus_areas: p.focus_areas,
      populations_served: p.populations_served, location: [p.hq_city, p.hq_state].filter(Boolean).join(", "), states_served: p.states_served,
      naics: p.naics_codes, year_established: p.year_established, employees: p.employee_band, ownership: p.ownership,
      active_registrations_and_certifications: [...confirmedRegistrations(profile), ...((p.certifications as string[] | undefined) ?? [])],
    };
    let raw: { answer?: unknown; missing_information?: unknown; sources_used?: unknown };
    try {
      raw = await callTool({ system: ANSWER_SYSTEM, user: answerPrompt({ question: q, organization, opportunity, documents: docs }), tool: ANSWER_TOOL, maxTokens: 3000 });
    } catch (e) {
      if (e instanceof AiUnavailableError) throw new HttpError(503, "AI capacity is temporarily unavailable. Try again shortly.");
      throw new HttpError(502, "AI service error");
    }
    const done = finishAnswer(raw, q.limit, docs.map(({ document_id, file_name }) => ({ document_id, file_name })));
    return json({ ...done, skipped_documents: skipped });
  } catch (e) {
    return errorResponse(e);
  }
});
