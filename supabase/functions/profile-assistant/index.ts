// AI Business Profile Assistant endpoint. POST { company_id, pasted_text? } with the user's JWT. Requires the admin role in that
// organization and an active subscription; spends from the AI budget (claim_ai_budget). Returns suggestions; never writes
// the profile (the user confirms each suggestion in the app).
import { adminClient, requireCompanyRole, requireUser } from "../_shared/auth.ts";
import { corsHeaders, errorResponse, HttpError, isUuid, json } from "../_shared/http.ts";
import { AiUnavailableError, callTool } from "../_shared/ai.ts";
import { robotsAllows } from "../_shared/discovery/robots.ts";
import { fetchWithRetry } from "../_shared/discovery/util.ts";
import { guardedFetch } from "../_shared/intake/fetchGuard.ts";
import {
  CODES_SYSTEM, CODES_TOOL, type CodeCandidate, type CodeChoice, EXTRACT_SYSTEM, EXTRACT_TOOL, extractPrompt, type RawExtraction,
  runProfileAssistant,
} from "../_shared/profileAssistant.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed");
    const admin = adminClient();
    const user = await requireUser(req, admin);
    const { company_id, pasted_text } = await req.json().catch(() => ({}));
    if (!isUuid(company_id)) throw new HttpError(400, "company_id is required");
    await requireCompanyRole(company_id, user.id, "admin", admin);
    const { data: company } = await admin.from("companies").select("website").eq("id", company_id).maybeSingle();
    const raw = (company?.website ?? "").trim();
    const website = raw && !/^[a-z][a-z0-9+.-]*:/i.test(raw) ? `https://${raw}` : raw;
    const pastedText = typeof pasted_text === "string" ? pasted_text.trim() : "";
    const hasSite = /^https?:\/\//i.test(website);
    if (!hasSite && !pastedText) throw new HttpError(400, "Add the organization's official website, or paste a description of it");

    const limit = Number(Deno.env.get("AI_PROFILE_ASSISTANT_DAILY_PER_ORG") ?? 5) || 5;
    const global = Number(Deno.env.get("AI_DAILY_GLOBAL_LIMIT") ?? 1000) || 1000;
    const { data: ok, error } = await admin.rpc("claim_ai_budget", {
      _company_id: company_id, _user_id: user.id, _feature: "profile_assistant", _units: 2, _company_daily_limit: limit * 2, _global_daily_limit: global,
    });
    if (error) throw new Error(error.message);
    if (!ok) throw new HttpError(429, "Daily AI limit reached for this organization. Try again tomorrow.");

    // The website is subscriber-supplied: every page, redirect and robots.txt request goes through the SSRF guard.
    const fetchFn = guardedFetch((u, init) => fetchWithRetry(String(u), init, { retries: 1, timeoutMs: 15_000 }));
    const result = await runProfileAssistant(hasSite ? website : null, {
      fetchFn,
      robotsAllows: (u) => robotsAllows(u, fetchFn),
      extract: (pages) => callTool<RawExtraction>({ system: EXTRACT_SYSTEM, user: extractPrompt(pages), tool: EXTRACT_TOOL, maxTokens: 3000 }),
      recommend: async (description) => {
        const { data, error } = await admin.rpc("recommend_classification_codes", { _description: description, _limit: 20 });
        if (error) throw new Error(error.message);
        return data as { naics: CodeCandidate[]; psc: CodeCandidate[] };
      },
      chooseCodes: (services, candidates) => callTool<{ naics?: CodeChoice[]; psc?: CodeChoice[] }>({
        system: CODES_SYSTEM, tool: CODES_TOOL, maxTokens: 1200,
        user: JSON.stringify({ services, naics_candidates: candidates.naics.map(({ code, title }) => ({ code, title })),
          psc_candidates: candidates.psc.map(({ code, title }) => ({ code, title })) }),
      }),
    }, { pastedText });
    return json(result);
  } catch (e) {
    if (e instanceof AiUnavailableError) return json({ error: "AI is temporarily unavailable. Please try again later." }, 503);
    return errorResponse(e);
  }
});
