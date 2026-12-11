// Applicant profiles, Funding Readiness and eligibility (PROJECT_REQUIREMENTS §9.3, §8.9, §8.10; D17–D19).
import type { Database } from "@/integrations/supabase/types";

export type ApplicantProfile = Database["public"]["Tables"]["applicant_profiles"]["Row"];
export type RegistrationCatalogRow = Database["public"]["Tables"]["registration_catalog"]["Row"];

export type ProvenanceSource = "founder" | "user" | "website" | "ai_suggestion";
export type Provenance = { source: ProvenanceSource; citation?: string; quote?: string; confirmed: boolean; at?: string };

export type RegistrationStatus = "active" | "in_progress" | "none" | "expired" | "unknown";
export type Registrations = Record<string, { status: RegistrationStatus; expires_on?: string | null }>;

export type CheckStatus = "pass" | "fail" | "action_needed" | "needs_confirmation" | "info" | "not_applicable";
export type EligibilityCheck = { key: string; label: string; status: CheckStatus; detail: string; action_url?: string | null };
export type Eligibility = {
  company_id: string;
  opportunity_id: string;
  overall: "eligible" | "eligible_with_actions" | "needs_review" | "not_eligible";
  checks: EligibilityCheck[];
  profile_complete: boolean;
  note: string;
};

export type CodeRecommendation = { code: string; title: string; matches?: number; evidence?: string[] };
export type CodeRecommendations = { source: { naics: string; psc: string }; naics: CodeRecommendation[]; psc: CodeRecommendation[] };

export type Evidence = { quote: string; url: string };
export type Suggested = { value: string; evidence: Evidence };
export type AssistantResult = {
  website: string;
  pages_read: string[];
  pages_skipped: { url: string; reason: string }[];
  suggestions: {
    organization_name?: Suggested; description?: Suggested; services_active?: Suggested[]; services_planned?: Suggested[];
    populations_served?: Suggested[]; focus_areas?: Suggested[]; service_areas?: Suggested[]; applicant_types?: Suggested[];
    ownership_claims?: Suggested[]; hq_city?: Suggested; hq_state?: Suggested;
    dropped: { field: string; value: unknown; reason: string }[];
  };
  naics: { code: string; title: string; reason: string; service?: string }[];
  psc: { code: string; title: string; reason: string; service?: string }[];
  needs_confirmation: string[];
  note: string;
};
export const USER_TEXT_URL = "user:pasted-text";

export const OWNERSHIP_OPTIONS: { value: string; label: string }[] = [
  { value: "women_owned", label: "Women-owned" },
  { value: "minority_owned", label: "Minority-owned" },
  { value: "black_owned", label: "Black-owned" },
  { value: "hispanic_owned", label: "Hispanic-owned" },
  { value: "asian_owned", label: "Asian-owned" },
  { value: "native_owned", label: "Native-owned" },
  { value: "veteran_owned", label: "Veteran-owned" },
  { value: "service_disabled_veteran_owned", label: "Service-disabled veteran-owned" },
  { value: "lgbtq_owned", label: "LGBTQ-owned" },
  { value: "disability_owned", label: "Disability-owned" },
  { value: "rural", label: "Rural" },
  { value: "low_income_community", label: "Low-income community" },
];

export const REGISTRATION_STATUS: { value: RegistrationStatus; label: string; chip: string }[] = [
  { value: "unknown", label: "Not sure", chip: "bg-muted text-muted-foreground" },
  { value: "active", label: "Active", chip: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30" },
  { value: "in_progress", label: "In progress", chip: "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/30" },
  { value: "expired", label: "Expired", chip: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30" },
  { value: "none", label: "Don't have it", chip: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30" },
];

export const EMPLOYEE_BANDS = ["0", "1-4", "5-9", "10-49", "50-99", "100-499", "500+"];
export const REVENUE_BANDS: { value: string; label: string }[] = [
  { value: "pre_revenue", label: "Pre-revenue" }, { value: "<100k", label: "Under $100k" }, { value: "100k-500k", label: "$100k–$500k" },
  { value: "500k-1m", label: "$500k–$1M" }, { value: "1m-5m", label: "$1M–$5M" }, { value: "5m-25m", label: "$5M–$25M" }, { value: "25m+", label: "$25M+" },
];

/** The registrations most funders and buyers ask about first, in the order a new applicant usually gets them. */
export const CORE_REGISTRATIONS = ["ein", "state_business_registration", "login_gov", "uei", "sam", "grants_gov", "state_vendor"];

export const OVERALL_META: Record<Eligibility["overall"], { label: string; chip: string; help: string }> = {
  eligible: { label: "Looks eligible", chip: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30", help: "Every published requirement we can check is met." },
  eligible_with_actions: { label: "Eligible after a few steps", chip: "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/30", help: "You can likely apply once the actions below are done." },
  needs_review: { label: "Needs your review", chip: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30", help: "Some requirements depend on facts the listing or your profile doesn't state." },
  not_eligible: { label: "Not eligible as listed", chip: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30", help: "A published mandatory requirement is not met." },
};

export const CHECK_META: Record<CheckStatus, { label: string; tone: string }> = {
  pass: { label: "Met", tone: "text-emerald-600 dark:text-emerald-400" },
  fail: { label: "Not met", tone: "text-rose-600 dark:text-rose-400" },
  action_needed: { label: "Action needed", tone: "text-sky-600 dark:text-sky-400" },
  needs_confirmation: { label: "Confirm", tone: "text-amber-600 dark:text-amber-400" },
  info: { label: "Note", tone: "text-muted-foreground" },
  not_applicable: { label: "N/A", tone: "text-muted-foreground" },
};

export function emptyProfile(companyId: string, kind: "organization" | "individual" = "organization"): ApplicantProfile {
  return {
    company_id: companyId, applicant_types: kind === "individual" ? ["individual"] : [], award_max: null, award_min: null, capabilities: [],
    certifications: [], cities_served: [], counties_served: [], employee_band: null, field_provenance: {}, focus_areas: [], hq_city: null,
    hq_county_fips: null, hq_state: null, hq_zip: null, interests: ["grant", "contract"], naics_codes: [], needs_confirmation: [], ownership: [],
    planned_services: null, populations_served: [], psc_codes: [], registrations: {}, revenue_band: null, services_summary: null,
    states_served: [], updated_at: "", updated_by: null, year_established: null,
  };
}

/** Comma/semicolon/newline separated text → trimmed unique list. */
export function splitList(text: string): string[] {
  const seen = new Set<string>();
  return text.split(/[,;\n]/).map((s) => s.trim()).filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
}

export const registrationsOf = (p: Pick<ApplicantProfile, "registrations">): Registrations =>
  (p.registrations && typeof p.registrations === "object" && !Array.isArray(p.registrations) ? p.registrations : {}) as Registrations;

export const provenanceOf = (p: Pick<ApplicantProfile, "field_provenance">, field: string): Provenance | undefined =>
  ((p.field_provenance ?? {}) as Record<string, Provenance>)[field];

export type ReadinessItem = { key: string; label: string; done: boolean; hint: string };

/** What the matching and eligibility checks need, and what's still missing. Individuals aren't asked for business registrations. */
export function profileReadiness(p: ApplicantProfile, kind: "organization" | "individual"): { score: number; items: ReadinessItem[] } {
  const regs = registrationsOf(p);
  const known = (k: string) => !!regs[k] && regs[k].status !== "unknown";
  const items: ReadinessItem[] = [
    { key: "applicant_types", label: "Applicant type", done: p.applicant_types.length > 0, hint: "Funders publish who can apply; we need yours to compare." },
    { key: "location", label: "Location", done: !!p.hq_state, hint: "Add your state and ZIP so local programs can be matched." },
    { key: "service_area", label: "Where you serve", done: p.states_served.length > 0 || p.counties_served.length > 0 || !!p.hq_county_fips, hint: "Add the states or counties you serve." },
    { key: "services", label: kind === "individual" ? "What you do" : "Services and programs", done: !!p.services_summary?.trim(), hint: "Describe the work you do now (planned services go separately)." },
    { key: "focus", label: "Focus areas or populations", done: p.focus_areas.length + p.populations_served.length > 0, hint: "Funders target causes and populations; add yours." },
  ];
  if (kind === "organization") {
    items.push(
      { key: "naics", label: "NAICS codes", done: p.naics_codes.length > 0, hint: "Contracts are filed by NAICS. Use Recommend codes to pick official ones." },
      { key: "registrations", label: "Core registrations", done: CORE_REGISTRATIONS.slice(0, 5).every(known), hint: "Tell us the status of EIN, state license, Login.gov, UEI and SAM.gov." },
    );
  }
  const done = items.filter((i) => i.done).length;
  return { score: Math.round((done / items.length) * 100), items };
}

type ListField = "focus_areas" | "populations_served" | "capabilities" | "applicant_types" | "ownership" | "cities_served" | "naics_codes" | "psc_codes";
type TextField = "services_summary" | "planned_services" | "hq_city" | "hq_state";

/**
 * A person accepted an assistant suggestion. Merges it into the profile and records where it came from (D19). The fact is
 * confirmed because a person accepted it; the citation keeps the quote's page so it can be re-checked.
 */
export function acceptSuggestion(p: ApplicantProfile, field: ListField | TextField, value: string, evidence: Evidence | null,
  now = new Date().toISOString(), sourceIfNoEvidence: ProvenanceSource = "user"): ApplicantProfile {
  const next = { ...p } as ApplicantProfile;
  if (field === "services_summary" || field === "planned_services") {
    const cur = (p[field] ?? "").trim();
    const has = cur.toLowerCase().split(/\n/).some((l) => l.trim().replace(/^[-•]\s*/, "") === value.toLowerCase());
    next[field] = has ? cur : [cur, `• ${value}`].filter(Boolean).join("\n").slice(0, 4000);
  } else if (field === "hq_city" || field === "hq_state") {
    next[field] = value;
  } else {
    const cur = p[field] ?? [];
    next[field] = cur.some((v) => v.toLowerCase() === value.toLowerCase()) ? cur : [...cur, value];
  }
  const source: ProvenanceSource = evidence ? (evidence.url === USER_TEXT_URL ? "user" : "website") : sourceIfNoEvidence;
  const prov: Provenance = { source, confirmed: true, at: now, ...(evidence && evidence.url !== USER_TEXT_URL ? { citation: evidence.url } : {}), ...(evidence ? { quote: evidence.quote.slice(0, 300) } : {}) };
  next.field_provenance = { ...((p.field_provenance ?? {}) as Record<string, unknown>), [field]: prov } as ApplicantProfile["field_provenance"];
  return next;
}

/** Fields the founder must confirm because they can't be read from public text (never guessed). */
export const ALWAYS_CONFIRM_LABEL: Record<string, string> = {
  ein: "EIN", uei: "UEI", "state_business_registration (WA UBI)": "Washington UBI / business license", cage: "CAGE code", sam: "SAM.gov registration",
  annual_revenue: "Annual revenue", employee_count: "Number of employees", certifications: "Certifications", licenses: "Licenses",
  insurance: "Insurance", past_performance: "Past performance", ownership: "Ownership (e.g., women-owned)",
};
