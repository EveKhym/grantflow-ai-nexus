// Grants.gov adapter (official U.S. federal API, public domain, no key).
// Listing: POST https://api.grants.gov/v1/api/search2   (all posted + forecasted in one call)
// Detail:  POST https://api.grants.gov/v1/api/fetchOpportunity
import { compact, httpUrl, IngestItem, plainText, present, toAmount, toBool, toIsoDate, decodeEntities } from "./util.ts";

export const GRANTS_GOV_SEARCH_URL = "https://api.grants.gov/v1/api/search2";
export const GRANTS_GOV_DETAIL_URL = "https://api.grants.gov/v1/api/fetchOpportunity";
export const grantsGovListingUrl = (id: string | number) => `https://www.grants.gov/search-results-detail/${id}`;

// Grants.gov eligibility codes → Synara applicant vocabulary (app_private.applicant_type_vocab()).
const APPLICANT_CODE: Record<string, string> = {
  "00": "state_government", "01": "county_government", "02": "city_government", "04": "special_district",
  "05": "school_district", "06": "public_higher_ed", "07": "tribal_government", "08": "public_housing_authority",
  "11": "tribal_organization", "12": "nonprofit_501c3", "13": "nonprofit_other", "20": "private_higher_ed",
  "21": "individual", "22": "for_profit", "23": "small_business", "25": "other", "99": "unrestricted",
};

/** Same mapping as SQL app_private.map_grants_gov_applicant_type (kept in sync; see tests). */
export function mapApplicantType(t: { id?: string; description?: string } | string): string {
  const id = typeof t === "string" ? undefined : t.id;
  if (id && APPLICANT_CODE[id]) return APPLICANT_CODE[id];
  const d = (typeof t === "string" ? t : t.description ?? "").toLowerCase();
  if (d.startsWith("small businesses")) return "small_business";
  if (d.startsWith("for profit organizations other than small businesses")) return "for_profit";
  if (d.startsWith("nonprofits having a 501(c)(3)")) return "nonprofit_501c3";
  if (d.startsWith("nonprofits that do not have a 501(c)(3)")) return "nonprofit_other";
  if (d.startsWith("individuals")) return "individual";
  if (d.startsWith("state governments")) return "state_government";
  if (d.startsWith("county governments")) return "county_government";
  if (d.startsWith("city or township governments")) return "city_government";
  if (d.startsWith("special district governments")) return "special_district";
  if (d.startsWith("independent school districts")) return "school_district";
  if (d.startsWith("public and state controlled institutions of higher education")) return "public_higher_ed";
  if (d.startsWith("private institutions of higher education")) return "private_higher_ed";
  if (d.startsWith("native american tribal governments")) return "tribal_government";
  if (d.startsWith("native american tribal organizations")) return "tribal_organization";
  if (d.startsWith("public housing authorities")) return "public_housing_authority";
  if (d.startsWith("unrestricted")) return "unrestricted";
  return "other";
}

const INSTRUMENT: Record<string, string> = { G: "grant", CA: "cooperative_agreement", PC: "contract", O: "other" };

/**
 * Federal registration requirements for applying through Grants.gov:
 * organizations need SAM.gov (which issues the UEI) and a Grants.gov account (Login.gov sign-in);
 * individuals applying on their own behalf need Grants.gov/Login.gov but not SAM.gov.
 * (Grants.gov "Applicant Registration" guidance; PROJECT_REQUIREMENTS §8.9.)
 */
export function federalRegistrations(applicantTypes: string[]): string[] {
  if (applicantTypes.length > 0 && applicantTypes.every((t) => t === "individual")) return ["grants_gov", "login_gov"];
  return ["sam", "uei", "grants_gov", "login_gov"];
}

export type GrantsGovHit = {
  id: string | number;
  number?: string;
  title?: string;
  agency?: string;
  agencyCode?: string;
  openDate?: string;
  closeDate?: string;
  oppStatus?: string;
  docType?: string;
  cfdaList?: string[];
};

const STATE: Record<string, string> = { posted: "open", forecasted: "forecasted", closed: "closed", archived: "archived" };

/** Listing hit → partial record (fields the listing actually provides). */
export function normalizeSearchHit(h: GrantsGovHit): IngestItem | null {
  const id = present(h.id);
  const title = plainText(h.title, 500);
  if (!id || !title || title.length < 3) return null;
  const close = toIsoDate(h.closeDate);
  const url = grantsGovListingUrl(id);
  return {
    external_id: id,
    source_url: url,
    part: "list",
    raw: h,
    record: compact({
      title,
      opportunity_number: present(h.number),
      provider_name: present(h.agency) ? decodeEntities(String(h.agency)) : null,
      provider_type: "federal_agency",
      official_source_url: url,
      application_url: url,
      submission_method: "Grants.gov Workspace",
      open_date: STATE[String(h.oppStatus ?? "").toLowerCase()] === "forecasted" ? null : toIsoDate(h.openDate),
      close_date: close,
      close_timezone: close ? "America/New_York" : null,
      cfda_numbers: (h.cfdaList ?? []).map((c) => String(c)).filter(Boolean),
      geo_scope: "national",
      geo_notes: "Federal program. Check the eligibility details and the official notice for any geographic restrictions.",
      source_state: STATE[String(h.oppStatus ?? "").toLowerCase()] ?? "unknown",
      // Federal grant applications carry no application fee (registration on SAM.gov and Grants.gov is free).
      field_notes: { application_fee: "not_applicable", ...(close ? {} : { deadline: "unknown" }) },
    }),
  };
}

type Desc = { id?: string; description?: string };

/** fetchOpportunity payload (synopsis or forecast) → full record. */
export function normalizeDetail(payload: { data?: Record<string, unknown> } | Record<string, unknown>): IngestItem | null {
  const d = ((payload as { data?: Record<string, unknown> }).data ?? payload) as Record<string, any>;
  const id = present(d.id);
  const title = plainText(d.opportunityTitle, 500);
  if (!id || !title) return null;
  const isForecast = String(d.docType ?? "").toLowerCase() === "forecast" || (!d.synopsis && !!d.forecast);
  const s: Record<string, any> = (isForecast ? d.forecast : d.synopsis) ?? {};
  const url = grantsGovListingUrl(id);

  const applicantTypes = [...new Set(((s.applicantTypes ?? []) as Desc[]).map(mapApplicantType))].sort();
  const instruments = ((s.fundingInstruments ?? []) as Desc[]).map((i) => INSTRUMENT[i.id ?? ""] ?? "other");
  const category = instruments.includes("grant") ? "grant" : instruments[0] ?? "grant";
  const close = isForecast ? null : toIsoDate(s.responseDateStr ?? s.responseDate);
  const estDue = isForecast ? toIsoDate(s.estApplicationResponseDateStr ?? s.estApplicationResponseDate) : null;
  const docs: { label: string; url: string }[] = [];
  const nofo = httpUrl(s.fundingDescLinkUrl);
  if (nofo) docs.push({ label: plainText(s.fundingDescLinkDesc, 200) ?? "Full announcement", url: nofo });
  for (const u of (d.synopsisDocumentURLs ?? []) as { url?: string; description?: string }[]) {
    const link = httpUrl(u?.url);
    if (link) docs.push({ label: plainText(u.description, 200) ?? "Related document", url: link });
  }
  const eligibility = plainText(s.applicantEligibilityDesc, 6000);
  const contactEmail = present(s.agencyContactEmail);
  const fieldNotes: Record<string, string> = { application_fee: "not_applicable" };
  if (!close) fieldNotes.deadline = "unknown";

  const instructions = [
    "Apply through Grants.gov Workspace from the official listing; follow the full announcement (NOFO) for required forms and attachments.",
    estDue ? `Forecast only: the agency estimates applications will be due around ${estDue}. This date is an estimate and may change.` : null,
  ].filter(Boolean).join(" ");

  return {
    external_id: id,
    source_url: url,
    part: "detail",
    raw: d,
    record: compact({
      title,
      opportunity_number: present(d.opportunityNumber),
      // synopsis.agencyName sometimes carries the contact person's name; the agency comes from agencyDetails.
      provider_name: present(d.agencyDetails?.agencyName) ?? present(d.topAgencyDetails?.agencyName),
      provider_type: "federal_agency",
      category,
      funding_categories: ((s.fundingActivityCategories ?? []) as Desc[]).map((c) => present(c.description)).filter(Boolean),
      cfda_numbers: ((d.cfdas ?? []) as { cfdaNumber?: string }[]).map((c) => present(c.cfdaNumber)).filter(Boolean),
      summary: plainText(isForecast ? s.forecastDesc : s.synopsisDesc, 8000),
      official_source_url: url,
      application_url: url,
      application_instructions: instructions,
      submission_method: "Grants.gov Workspace",
      official_documents: docs,
      amount_min: toAmount(s.awardFloor),
      amount_max: toAmount(s.awardCeiling),
      total_funding: toAmount(s.estimatedFunding),
      expected_awards: toAmount(s.numberOfAwards),
      open_date: isForecast ? null : toIsoDate(s.postingDateStr ?? s.postingDate),
      close_date: close,
      close_timezone: close ? "America/New_York" : null,
      geo_scope: "national",
      applicant_types: applicantTypes,
      eligibility_text: eligibility,
      registrations_required: federalRegistrations(applicantTypes),
      matching_required: toBool(s.costSharing),
      contact_name: present(s.agencyContactName),
      contact_email: contactEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail) ? contactEmail : null,
      contact_phone: present(s.agencyContactPhone),
      source_state: isForecast ? "forecasted" : "open",
      field_notes: fieldNotes,
      requirement_citations: eligibility
        ? { eligibility: { url, section: "Grants.gov listing: Eligibility / Additional Information on Eligibility" } }
        : undefined,
    }),
  };
}

export type FetchLike = typeof fetch;

export async function listAllGrantsGov(fetchFn: FetchLike): Promise<{ hits: GrantsGovHit[]; hitCount: number }> {
  const res = await fetchFn(GRANTS_GOV_SEARCH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rows: 5000, startRecordNum: 0, oppStatuses: "forecasted|posted" }),
  });
  if (!res.ok) throw new Error(`Grants.gov search2 HTTP ${res.status}`);
  const body = await res.json();
  if (body?.errorcode && body.errorcode !== 0) throw new Error(`Grants.gov search2 error: ${body.msg ?? body.errorcode}`);
  const hits: GrantsGovHit[] = body?.data?.oppHits ?? [];
  return { hits, hitCount: Number(body?.data?.hitCount ?? hits.length) };
}

export async function fetchGrantsGovDetail(fetchFn: FetchLike, id: string): Promise<IngestItem | null> {
  const res = await fetchFn(GRANTS_GOV_DETAIL_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ opportunityId: Number(id) }),
  });
  if (!res.ok) throw new Error(`Grants.gov fetchOpportunity ${id} HTTP ${res.status}`);
  return normalizeDetail(await res.json());
}
