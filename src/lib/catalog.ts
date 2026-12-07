/**
 * Funding catalog (Phase 3+) shared types, labels and pure helpers for the Discover and detail pages.
 * Labels mirror the vocabularies enforced in SQL (app_private.*_vocab, CHECK constraints).
 */

export type VerificationStatus =
  | "verified_open" | "upcoming" | "rolling" | "verification_pending" | "incomplete_information"
  | "deadline_changed" | "closed" | "expired" | "withdrawn" | "unable_to_verify";

export type SearchItem = {
  id: string;
  title: string;
  provider_name: string | null;
  provider_type: string;
  category: string;
  summary: string | null;
  amount_min: number | null;
  amount_max: number | null;
  total_funding: number | null;
  open_date: string | null;
  close_date: string | null;
  is_rolling: boolean;
  geo_scope: string;
  geo_states: string[];
  applicant_types: string[];
  verification_status: VerificationStatus;
  completeness_score: number;
  legitimacy_risk: "none" | "low" | "medium" | "high";
  last_verified_at: string | null;
  official_source_url: string | null;
  source_categories: string[];
  opportunity_kind: "grant" | "contract";
  solicitation_type: string | null;
  opportunity_number: string | null;
};

export type SearchResult = { total: number; items: SearchItem[] };

export type FieldNote = "unknown" | "not_published" | "not_applicable";

export type Opportunity = SearchItem & {
  provider_website: string | null;
  funding_categories: string[];
  cfda_numbers: string[];
  application_url: string | null;
  application_instructions: string | null;
  submission_method: string | null;
  official_documents: { title?: string; url?: string }[];
  expected_awards: number | null;
  close_time: string | null;
  close_timezone: string | null;
  geo_county_fips: string[];
  geo_cities: string[];
  geo_notes: string | null;
  eligibility_text: string | null;
  industries: string[];
  naics_codes: string[];
  business_age_requirement: string | null;
  revenue_requirement: string | null;
  employee_requirement: string | null;
  ownership_requirements: string[];
  certifications_required: string[];
  registrations_required: string[];
  required_documents: string[];
  eligible_expenses: string | null;
  ineligible_expenses: string | null;
  matching_required: boolean | null;
  matching_details: string | null;
  application_fee: number | null;
  application_fee_notes: string | null;
  membership_required: boolean | null;
  membership_details: string | null;
  award_restrictions: string | null;
  reporting_requirements: string | null;
  notification_timeline: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  faq_url: string | null;
  field_notes: Record<string, FieldNote>;
  source_state: string;
  status_reason: string | null;
  verified_by: string | null;
  last_link_check_at: string | null;
  link_ok: boolean | null;
  previous_close_date: string | null;
  deadline_changed_at: string | null;
  completeness_missing: string[];
  first_seen_at: string;
  last_seen_at: string;
  issuing_office: string | null;
  set_asides: string[];
  psc_codes: string[];
  place_of_performance: string | null;
  questions_due_date: string | null;
  prebid_conference: string | null;
  submission_method_notes: string | null;
};

export type OpportunityDetail = {
  opportunity: Opportunity;
  flags: { flag: string; severity: "info" | "low" | "medium" | "high"; details: string | null; origin: string; created_at: string }[];
  sources: { name: string; category: string; trust_level: string; source_url: string | null; first_seen_at: string; last_seen_at: string }[];
  checks: { check_type: string; result: string; http_status: number | null; checked_at: string }[];
  my_open_reports: number;
};

export type ZipResolution = {
  zip: string;
  state: string;
  states: string[];
  primary_county: { fips: string; name: string };
  counties: { fips: string; name: string; state: string; land_share: number }[];
};

export const STATUS_META: Record<VerificationStatus, { label: string; chip: string; help: string }> = {
  verified_open: { label: "Verified open", chip: "chip-emerald", help: "Confirmed with the provider and accepting applications." },
  upcoming: { label: "Upcoming", chip: "chip-sapphire", help: "Announced by the provider; applications are not open yet." },
  rolling: { label: "Rolling", chip: "chip-emerald", help: "Accepts applications on a rolling basis; no fixed deadline." },
  deadline_changed: { label: "Deadline changed", chip: "chip-gold", help: "The provider changed the deadline recently. Check the new date." },
  verification_pending: { label: "Verification pending", chip: "chip-muted", help: "Not yet confirmed with the provider. Don't rely on these details yet." },
  incomplete_information: { label: "Incomplete information", chip: "chip-muted", help: "Key details (deadline, amount, eligibility or how to apply) aren't published yet." },
  unable_to_verify: { label: "Unable to verify", chip: "chip-ruby", help: "The official link didn't work at the last check." },
  closed: { label: "Closed", chip: "chip-bronze", help: "The provider closed this opportunity." },
  expired: { label: "Expired", chip: "chip-bronze", help: "The deadline has passed." },
  withdrawn: { label: "Withdrawn", chip: "chip-garnet", help: "The provider withdrew this opportunity." },
};

export const DEFAULT_STATUSES: VerificationStatus[] = ["verified_open", "upcoming", "rolling", "deadline_changed"];
export const UNCONFIRMED_STATUSES: VerificationStatus[] = ["verification_pending", "incomplete_information"];

/** Applicant types a subscriber can pick (vocabulary from app_private.applicant_type_vocab). */
export const APPLICANT_TYPES: { value: string; label: string }[] = [
  { value: "small_business", label: "Small business" },
  { value: "for_profit", label: "For-profit company" },
  { value: "startup", label: "Startup" },
  { value: "entrepreneur", label: "Entrepreneur" },
  { value: "nonprofit_501c3", label: "Nonprofit (501(c)(3))" },
  { value: "nonprofit_other", label: "Nonprofit (other)" },
  { value: "faith_based", label: "Faith-based organization" },
  { value: "individual", label: "Individual" },
  { value: "independent_professional", label: "Independent professional" },
  { value: "artist", label: "Artist" },
  { value: "researcher", label: "Researcher" },
  { value: "student", label: "Student" },
  { value: "government_contractor", label: "Government contractor" },
  { value: "consultant_agency", label: "Consultant or agency" },
  { value: "state_government", label: "State government" },
  { value: "county_government", label: "County government" },
  { value: "city_government", label: "City or township government" },
  { value: "special_district", label: "Special district" },
  { value: "school_district", label: "School district" },
  { value: "public_higher_ed", label: "Public college or university" },
  { value: "private_higher_ed", label: "Private college or university" },
  { value: "tribal_government", label: "Tribal government" },
  { value: "tribal_organization", label: "Tribal organization" },
  { value: "public_housing_authority", label: "Public housing authority" },
];
const APPLICANT_LABEL = Object.fromEntries(APPLICANT_TYPES.map((a) => [a.value, a.label]));
export const applicantLabel = (v: string) =>
  v === "unrestricted" ? "Open to all applicant types" : v === "other" ? "Other (see eligibility)" : APPLICANT_LABEL[v] ?? v;

export const SOURCE_CATEGORIES: { value: string; label: string }[] = [
  { value: "federal", label: "Federal" },
  { value: "state", label: "State" },
  { value: "local", label: "Local" },
  { value: "foundation", label: "Foundation" },
  { value: "corporate", label: "Corporate" },
  { value: "individual", label: "Individual programs" },
];

export const CATEGORIES: { value: string; label: string }[] = [
  { value: "grant", label: "Grant" },
  { value: "cooperative_agreement", label: "Cooperative agreement" },
  { value: "loan", label: "Loan" },
  { value: "prize_competition", label: "Prize or competition" },
  { value: "fellowship", label: "Fellowship" },
  { value: "tax_credit", label: "Tax credit" },
  { value: "in_kind", label: "In-kind support" },
  { value: "personal_assistance", label: "Personal assistance" },
  { value: "other", label: "Other" },
];
const CATEGORY_LABEL = Object.fromEntries([...CATEGORIES, { value: "contract", label: "Contract" }, { value: "scholarship", label: "Scholarship" }]
  .map((c) => [c.value, c.label]));
export const categoryLabel = (v: string) => CATEGORY_LABEL[v] ?? v;

export const PROVIDER_TYPE_LABEL: Record<string, string> = {
  federal_agency: "Federal agency", state_agency: "State agency", local_government: "Local government",
  tribal_government: "Tribal government", corporation: "Corporation", foundation: "Foundation", nonprofit: "Nonprofit",
  association: "Association", university: "University", financial_institution: "Financial institution", other: "Other", unknown: "Provider type not published",
};

export const REGISTRATION_LABEL: Record<string, string> = {
  ein: "EIN", sam: "SAM.gov registration", uei: "Unique Entity ID (UEI)", cage: "CAGE code", grants_gov: "Grants.gov account",
  login_gov: "Login.gov account", aor: "Authorized Organization Representative (AOR)", state_business_registration: "State business registration",
  business_license: "Business license", professional_license: "Professional license", state_vendor: "State vendor registration",
  local_vendor: "Local vendor registration", irs_501c3: "IRS 501(c)(3) determination", wosb: "WOSB certification",
  edwosb: "EDWOSB certification", mbe: "MBE certification", vosb: "VOSB certification", sdvosb: "SDVOSB certification",
  sdb: "Small Disadvantaged Business", sba_8a: "SBA 8(a) certification", hubzone: "HUBZone certification",
  dbe: "DBE certification", era_commons: "eRA Commons", research_gov: "Research.gov",
};

export const REPORT_REASONS: { value: string; label: string }[] = [
  { value: "wrong_deadline", label: "Wrong deadline" },
  { value: "wrong_amount", label: "Wrong award amount" },
  { value: "broken_link", label: "Broken or wrong link" },
  { value: "wrong_eligibility", label: "Wrong eligibility" },
  { value: "closed_or_expired", label: "It's closed or expired" },
  { value: "duplicate", label: "Duplicate listing" },
  { value: "wrong_provider", label: "Wrong provider" },
  { value: "suspected_scam", label: "Looks like a scam" },
  { value: "other", label: "Something else" },
];

export const US_STATES: { code: string; name: string }[] = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"], ["CO", "Colorado"],
  ["CT", "Connecticut"], ["DE", "Delaware"], ["DC", "District of Columbia"], ["FL", "Florida"], ["GA", "Georgia"], ["HI", "Hawaii"],
  ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"], ["IA", "Iowa"], ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"],
  ["ME", "Maine"], ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"], ["MS", "Mississippi"],
  ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"], ["NJ", "New Jersey"],
  ["NM", "New Mexico"], ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"], ["OK", "Oklahoma"],
  ["OR", "Oregon"], ["PA", "Pennsylvania"], ["RI", "Rhode Island"], ["SC", "South Carolina"], ["SD", "South Dakota"],
  ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"], ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"],
  ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"], ["AS", "American Samoa"], ["GU", "Guam"],
  ["MP", "Northern Mariana Islands"], ["PR", "Puerto Rico"], ["VI", "U.S. Virgin Islands"],
].map(([code, name]) => ({ code, name }));

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** "$5,000 – $25,000", "Up to $4,000", "$15,000", or null when nothing is published. Never invents a figure. */
export function formatAward(o: Pick<SearchItem, "amount_min" | "amount_max" | "total_funding">): string | null {
  const { amount_min: min, amount_max: max } = o;
  if (min != null && max != null) return min === max ? usd.format(max) : `${usd.format(min)} – ${usd.format(max)}`;
  if (max != null) return `Up to ${usd.format(max)}`;
  if (min != null) return `From ${usd.format(min)}`;
  if (o.total_funding != null) return `${usd.format(o.total_funding)} total program funding`;
  return null;
}

export const formatUsd = (n: number) => usd.format(n);

/** Whole days from `today` (YYYY-MM-DD) until `date`; negative when past. */
export function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export function todayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Deadline text that is honest about rolling, forecast and unpublished deadlines. */
export function deadlineText(o: Pick<SearchItem, "close_date" | "is_rolling" | "verification_status">, today: string): string {
  if (o.close_date) {
    const days = daysUntil(o.close_date, today);
    const date = new Date(`${o.close_date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    // The status is computed in the provider's time zone (or the latest US one when none is published), so a date
    // that has passed locally can still be open: never call it closed while the status says otherwise.
    if (days < 0) return ["closed", "expired", "withdrawn"].includes(o.verification_status) ? `Closed ${date}` : `Due ${date} · may already be closed`;
    if (days === 0) return `Due today (${date})`;
    if (days <= 30) return `Due ${date} · ${days} day${days === 1 ? "" : "s"} left`;
    return `Due ${date}`;
  }
  if (o.is_rolling) return "Rolling deadline";
  if (o.verification_status === "upcoming") return "Deadline not announced yet";
  return "Deadline not published";
}

/** Shows what a field note means so "unknown" is never confused with "none". */
export function fieldNoteText(note: FieldNote | undefined): string {
  if (note === "not_published") return "Not published by the provider";
  if (note === "not_applicable") return "Not applicable";
  return "Not yet confirmed";
}

/** "Nationwide", "Washington", "King County, WA", "CA, OR, WA". */
export function geographyText(o: Pick<Opportunity, "geo_scope" | "geo_states"> & Partial<Pick<Opportunity, "geo_cities">>): string {
  if (o.geo_scope === "national") return "Nationwide";
  if (o.geo_scope === "unknown" && o.geo_states.length === 0) return "Geography not published";
  if (o.geo_states.length === 1 && o.geo_scope === "state") return US_STATES.find((s) => s.code === o.geo_states[0])?.name ?? o.geo_states[0];
  if (o.geo_scope === "city" && o.geo_cities?.length) return `${o.geo_cities.map(titleCase).join(", ")}, ${o.geo_states.join(", ")}`;
  return o.geo_states.length ? o.geo_states.join(", ") : "Geography not published";
}

function titleCase(s: string) {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Readable name for a completeness field (completeness_missing entries). */
export const COMPLETENESS_FIELD_LABEL: Record<string, string> = {
  provider: "provider", official_source_url: "official link", application_url: "application link", summary: "description",
  amount: "award amount", deadline: "deadline", open_date: "opening date", geography: "geography",
  applicant_types: "eligible applicant types", eligibility: "eligibility details", required_documents: "required documents",
  application_instructions: "how to apply", contact: "contact", application_fee: "application fee", matching: "matching requirement",
};
export const completenessFieldLabel = (f: string) => COMPLETENESS_FIELD_LABEL[f] ?? f.replace(/_/g, " ");

/** Only http(s) links are ever rendered as clickable; anything else is treated as missing (never fabricated). */
export function safeUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export const isConfirmed = (s: VerificationStatus) => DEFAULT_STATUSES.includes(s);

export const SOLICITATION_LABEL: Record<string, string> = {
  rfp: "Request for proposals (RFP)", rfq: "Request for quotes (RFQ)", ifb: "Invitation for bids (IFB)", rfi: "Request for information (RFI)",
  sources_sought: "Sources sought", presolicitation: "Presolicitation notice", combined_synopsis: "Combined synopsis/solicitation",
  sole_source: "Sole-source notice", special_notice: "Special notice", tender: "Tender", rfa: "Request for applications (RFA)", other: "Solicitation",
};
export const solicitationShort = (t: string | null) => (t ? (/\(([^)]+)\)/.exec(SOLICITATION_LABEL[t] ?? "")?.[1] ?? SOLICITATION_LABEL[t] ?? t) : "Solicitation");

export const SET_ASIDE_LABEL: Record<string, string> = {
  inclusion_plan: "Inclusion plan required (WA diverse-business inclusion)", total_small_business: "Total small business set-aside",
  sba_8a: "8(a) set-aside", hubzone: "HUBZone set-aside", sdvosb: "Service-disabled veteran-owned set-aside", wosb: "Women-owned small business set-aside",
  edwosb: "Economically disadvantaged WOSB set-aside", vosb: "Veteran-owned set-aside", sdb: "Small disadvantaged business",
};

export type OpportunityTab = "grants" | "contracts" | "all";
export const TAB_KINDS: Record<OpportunityTab, ("grant" | "contract")[] | undefined> = { grants: ["grant"], contracts: ["contract"], all: undefined };
