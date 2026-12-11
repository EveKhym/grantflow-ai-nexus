// Turn an extraction into a private_opportunities row (shared by manual import and email intake). Pure.
import type { Extraction } from "./extract.ts";

const SOLICITATION_TYPES = new Set(["rfp", "rfq", "ifb", "rfi", "sources_sought", "presolicitation", "combined_synopsis", "sole_source", "special_notice", "tender", "rfa", "other"]);
const VALID_REG = new Set(["ein", "sam", "uei", "cage", "grants_gov", "login_gov", "aor", "state_business_registration", "business_license",
  "professional_license", "state_vendor", "local_vendor", "irs_501c3", "wosb", "edwosb", "mbe", "vosb", "sdvosb", "sdb", "sba_8a", "hubzone", "dbe", "era_commons", "research_gov"]);

export type PrivateRow = Record<string, unknown>;

export function toPrivateRow(x: Extraction, ctx: {
  companyId: string; userId: string | null; origin: "url" | "document" | "paste" | "email"; originUrl?: string | null;
  documentId?: string | null; inboundMessageId?: string | null; sourceText: string; method: string; model?: string | null; dropped?: string[];
}): PrivateRow {
  const title = (x.title ?? "").trim();
  return {
    company_id: ctx.companyId,
    created_by: ctx.userId,
    origin: ctx.origin,
    origin_url: ctx.originUrl && /^https?:\/\//i.test(ctx.originUrl) ? ctx.originUrl : null,
    origin_document_id: ctx.documentId ?? null,
    inbound_message_id: ctx.inboundMessageId ?? null,
    title: title.length >= 3 ? title.slice(0, 500) : "Untitled opportunity (add a title)",
    opportunity_number: x.opportunity_number ?? null,
    provider_name: x.provider_name ?? null,
    category: x.category === "contract" ? "contract" : "grant",
    solicitation_type: x.solicitation_type && SOLICITATION_TYPES.has(x.solicitation_type) ? x.solicitation_type : null,
    summary: x.summary ?? null,
    eligibility_text: x.eligibility_text ?? null,
    application_instructions: x.application_instructions ?? null,
    submission_method: x.submission_method ?? null,
    submission_email: x.submission_email ?? null,
    official_source_url: ctx.origin === "url" ? ctx.originUrl ?? null : null,
    application_url: x.application_url ?? null,
    amount_max: x.amount_max ?? null,
    close_date: x.close_date ?? null,
    close_time: x.close_time ?? null,
    close_timezone: x.close_timezone ?? null,
    is_rolling: x.field_notes.close_date === "rolling",
    questions_due_date: x.questions_due_date ?? null,
    geo_scope: x.geo_states.length === 1 ? "state" : x.geo_states.length > 1 ? "multi_state" : "unknown",
    geo_states: x.geo_states,
    applicant_types: x.applicant_types,
    registrations_required: x.registrations_required.filter((r) => VALID_REG.has(r)),
    set_asides: x.set_asides,
    naics_codes: x.naics_codes,
    required_documents: x.required_documents.slice(0, 60),
    requirements: x.requirements.slice(0, 150),
    evidence: x.evidence,
    field_notes: x.field_notes,
    extraction: {
      method: ctx.method, model: ctx.model ?? null, extracted_at: new Date().toISOString(), warnings: x.warnings,
      dropped: (ctx.dropped ?? []).slice(0, 40), note: "Extracted from a document you provided; confirm every detail with the issuer.",
    },
    source_text: ctx.sourceText.slice(0, 400_000),
  };
}
