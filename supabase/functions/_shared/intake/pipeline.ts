// Rules first, then (if configured and within budget) AI with verbatim-quote validation. Shared by manual import and
// email intake. Dependencies are injected so the whole step is unit-tested without network access.
import { type Classification, EXTRACT_SYSTEM, EXTRACT_TOOL, type Extraction, extractionPrompt, mergeAi, type RawAi, ruleExtract } from "./extract.ts";

export type ExtractDeps = {
  claimBudget: () => Promise<boolean>;
  callAi: (args: { system: string; user: string }) => Promise<RawAi>;
  aiConfigured: boolean;
  model: string;
};

export async function extractOpportunity(text: string, hints: { subject?: string; htmlTitle?: string; suspiciousLinks?: string[] }, deps: ExtractDeps) {
  const rules = ruleExtract(text, hints);
  let merged: Extraction = rules;
  let method = "rules";
  let dropped: string[] = [];
  let aiNote: string | null = null;
  if (deps.aiConfigured) {
    try {
      if (await deps.claimBudget()) {
        const ai = await deps.callAi({ system: EXTRACT_SYSTEM, user: extractionPrompt(text) });
        ({ merged, dropped } = mergeAi(rules, ai, text));
        method = "rules+ai";
      } else aiNote = "AI extraction skipped: daily AI limit reached; rule-based extraction only.";
    } catch (e) {
      aiNote = `AI extraction unavailable (${String((e as Error)?.message ?? e).slice(0, 120)}); rule-based extraction only.`;
    }
  } else aiNote = "AI extraction is not configured; rule-based extraction only.";
  if (aiNote) merged.warnings.push(aiNote);
  // A link whose visible text names a different site is never used as the application link.
  if (merged.application_url && hints.suspiciousLinks?.includes(merged.application_url)) {
    merged.warnings.push(`The link ${merged.application_url} shows one address but points to another; it was not used. Check it before visiting.`);
    delete merged.application_url;
    delete merged.evidence.application_url;
    if (merged.submission_method === "portal") merged.submission_method = undefined;
  }
  return { extraction: merged, method, dropped, model: method === "rules+ai" ? deps.model : null };
}

export type { Classification };
