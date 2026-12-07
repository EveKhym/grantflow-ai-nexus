// Curated official-page programs (corporate, foundation, individual funding).
//
// How this stays honest (PROJECT_REQUIREMENTS §8.3, §8.7, D10, D11):
//  * Each program's facts were read by engineering from the provider's own official pages (reviewedAt).
//    Nothing here comes from aggregators, search snippets or AI summaries.
//  * The program is ingested through a LEAD-trust source, so ingestion alone never marks it verified.
//  * On every run the monitor re-fetches the official pages (respecting robots.txt) and requires each
//    "marker" text to still be present. Only then is the listing confirmed (record_official_page_check).
//    If a page changed, a marker is missing, or a page is unreachable, the listing drops to
//    "Verification pending" or "Unable to verify" until an administrator re-curates it.
//  * Recurring cycles (e.g. monthly deadlines) are extracted from the official page text; if the
//    pattern no longer matches, no deadline is published.
import { compact, toIsoDate } from "./util.ts";

export type Marker = { url: string; text: string };
export type CuratedProgram = {
  slug: string;                       // external_id within its source
  source: "curated-corporate" | "curated-foundation" | "curated-individual";
  reviewedAt: string;                 // date engineering read the official pages
  markers: Marker[];                  // all must be present on the live official pages
  deadlineFrom?: { url: string; pattern: string; time?: string; timezone: string; openOnFirstOfMonth?: boolean };
  record: Record<string, unknown>;    // catalog fields (see funding_opportunities), facts only
};

const AMBER_HOME = "https://ambergrantsforwomen.com/get-an-amber-grant/";
const AMBER_RULES = "https://ambergrantsforwomen.com/grant-rules/";
const NASE = "https://www.nase.org/become-a-member/member-benefits/business-resources/growth-grants";
const FCA = "https://www.foundationforcontemporaryarts.org/grants/emergency-grants/";
const FCA_GUIDE = "https://www.foundationforcontemporaryarts.org/grants/emergency-grants/guidelines/";
const WALMART = "https://www.walmart.org/how-we-give/local-community-grants";

export const CURATED_PROGRAMS: CuratedProgram[] = [
  {
    slug: "womensnet-amber-grant-monthly",
    source: "curated-corporate",
    reviewedAt: "2026-12-07",
    markers: [
      { url: AMBER_RULES, text: "at least 50% women-owned" },
      { url: AMBER_RULES, text: "$15 application fee is non-refundable" },
      { url: AMBER_HOME, text: "$15,000 Amber Grant" },
    ],
    deadlineFrom: {
      url: AMBER_HOME,
      pattern: "application cutoff for the next \\$15,000 Amber Grant is ([A-Z][a-z]+ \\d{1,2}, \\d{4})",
      time: "23:59",
      timezone: "America/New_York",
      openOnFirstOfMonth: true,
    },
    record: {
      title: "Amber Grant for Women-Owned Businesses (monthly $15,000 grants)",
      provider_name: "WomensNet (Amber Grants Funding)",
      provider_type: "corporation",
      provider_website: "https://ambergrantsforwomen.com/",
      category: "grant",
      funding_categories: ["Women-owned business", "Small business"],
      summary: "Each month WomensNet awards three $15,000 Amber Grants to women-owned businesses: the Monthly Amber Grant, the Monthly Startup Grant (idea-stage or under $10,000 in gross sales) and a rotating Business Category Grant. Three monthly winners each year also receive a $75,000 Year-End Grant. One application is considered for every grant the business qualifies for.",
      official_source_url: AMBER_RULES,
      application_url: "https://ambergrantsforwomen.com/get-an-amber-grant/apply-now/",
      application_instructions: "Complete the official online application. Each monthly entry period runs from the 1st of the month until 11:59 PM Eastern Time on the last day of the month. Applications for the Monthly Amber and Startup Grants expire at the end of the month you apply; they remain eligible for up to 11 more months for a matching Business Category Grant.",
      submission_method: "Online application on ambergrantsforwomen.com",
      amount_min: 15000,
      amount_max: 15000,
      expected_awards: 3,
      geo_scope: "national",
      geo_notes: "Businesses based in the United States or Canada.",
      applicant_types: ["small_business", "startup", "entrepreneur", "nonprofit_501c3", "nonprofit_other"],
      ownership_requirements: ["women_owned"],
      eligibility_text: "Open to women 18 or older whose business is at least 50% women-owned and based in the United States or Canada. Eligible businesses include pre-revenue ventures, idea-stage startups and revenue-generating nonprofit organizations. Nonprofits whose primary activity is charitable giving are not eligible.",
      revenue_requirement: "Monthly Startup Grant: idea phase or under $10,000 in gross sales. No revenue requirement for the Monthly Amber Grant.",
      application_fee: 15,
      application_fee_notes: "WomensNet charges a $15 non-refundable application fee (official rules). A fee waiver can be requested by email before applying (one waiver per person every two years). This fee is paid to WomensNet and is separate from your Synara subscription.",
      notification_timeline: "Winners are announced by the 21st of the following month.",
      contact_email: "info@ambergrantsforwomen.com",
      field_notes: { registrations: "not_applicable", matching: "not_published", required_documents: "not_published" },
      requirement_citations: {
        eligibility: { url: AMBER_RULES, section: "Amber Grant Rules, 1. Eligibility" },
        application_fee: { url: AMBER_RULES, section: "Amber Grant Rules, Terms and Conditions" },
        deadline: { url: AMBER_RULES, section: "Amber Grant Rules, 2. Entry Period" },
      },
    },
  },
  {
    slug: "nase-growth-grants",
    source: "curated-corporate",
    reviewedAt: "2026-12-07",
    markers: [
      { url: NASE, text: "up to $4,000" },
      { url: NASE, text: "member in good standing" },
      { url: NASE, text: "reviewed quarterly" },
    ],
    record: {
      title: "NASE Growth Grants (up to $4,000 for self-employed and micro-businesses)",
      provider_name: "National Association for the Self-Employed (NASE)",
      provider_type: "association",
      provider_website: "https://www.nase.org/",
      category: "grant",
      funding_categories: ["Small business", "Self-employed"],
      summary: "NASE members can apply for a Growth Grant of up to $4,000 for specific business needs. Applications are accepted at any time and reviewed quarterly.",
      official_source_url: NASE,
      submission_method: "NASE member application portal (sign-in required; the link is only available to members)",
      application_instructions: "Apply anytime through the member portal. Applications completed January to March are reviewed in April; April to June in July; July to September in October; October to December in January.",
      amount_max: 4000,
      is_rolling: true,
      geo_scope: "national",
      applicant_types: ["small_business", "entrepreneur", "independent_professional"],
      eligibility_text: "The applicant must be an NASE member in good standing when applying and remain in good standing through the award date. Annual, Veteran and Gold members are eligible immediately; Monthly members after 90 days. Other membership levels are not eligible.",
      membership_required: true,
      membership_details: "NASE membership is required (Annual, Veteran or Gold immediately; Monthly after 90 days). Membership dues are set by NASE and are separate from your Synara subscription.",
      required_documents: ["Grant-use statement", "Business plan", "Recent tax return or profit and loss statement", "Photo of you or your business"],
      eligible_expenses: "Marketing and advertising, part-time hires, equipment and software, office repairs, a new website, furniture and office setup, trade shows and conferences, advanced training and more.",
      ineligible_expenses: "Existing debt; rent or mortgage payments.",
      notification_timeline: "Applicants are notified by email after the quarterly review (allow up to 30 days after the review deadline). Checks are sent within 30 days of completing award paperwork.",
      field_notes: { registrations: "not_applicable", application_fee: "not_published", matching: "not_published", contact: "not_published" },
      requirement_citations: {
        eligibility: { url: NASE, section: "Growth Grants: Eligibility" },
        required_documents: { url: NASE, section: "Step 2. Gather Your Documents" },
      },
    },
  },
  {
    slug: "fca-emergency-grants",
    source: "curated-individual",
    reviewedAt: "2026-12-07",
    markers: [
      { url: FCA, text: "$500 to $3,000" },
      { url: FCA_GUIDE, text: "Applicants must be individual artists" },
      { url: FCA_GUIDE, text: "U.S. Tax ID Number" },
    ],
    record: {
      title: "FCA Emergency Grants for Artists ($500 to $3,000)",
      provider_name: "Foundation for Contemporary Arts",
      provider_type: "foundation",
      provider_website: "https://www.foundationforcontemporaryarts.org/",
      category: "grant",
      funding_categories: ["Arts", "Individual artists"],
      summary: "Urgent funding for visual and performing artists and poets with sudden, unanticipated opportunities to present experimental work, or unexpected expenses for committed presentations. FCA makes about 15 to 20 grants a month from about 100 applications; the average grant is about $2,200.",
      official_source_url: FCA_GUIDE,
      submission_method: "Online application through FCA (see the official guidelines).",
      application_instructions: "Apply 8 to 10 weeks (no earlier than 10 weeks) before a confirmed public performance or exhibition with specific dates. Review the guidelines and FAQs before applying.",
      amount_min: 500,
      amount_max: 3000,
      is_rolling: true,
      geo_scope: "national",
      geo_notes: "Applicants must live in the United States or U.S. territories; projects may take place in the U.S. or abroad.",
      applicant_types: ["individual", "artist"],
      eligibility_text: "Individual artists (or an individual representing an artist collective, ensemble or group) who make innovative, experimental work, live in the United States or U.S. territories, have a U.S. tax ID (SSN, EIN, ITIN or other) and have committed performance or exhibition dates. Curators, producers, organizations, presenters and artists enrolled in degree-granting programs are not eligible.",
      eligible_expenses: "Expenses urgently needed to present the project publicly, such as artists' fees, airfare, accommodations, materials, shipping and transport, fabrication and production.",
      ineligible_expenses: "Non-project living expenses (food, rent, medical bills, childcare and other basic necessities); expenses paid before applying; residency or educational program fees and living expenses; exhibition deposits or registration fees; work-in-progress showings and projects presented by commercial galleries or art fairs.",
      field_notes: { registrations: "not_applicable", application_fee: "not_published", matching: "not_published", required_documents: "not_published", contact: "not_published" },
      requirement_citations: {
        eligibility: { url: FCA_GUIDE, section: "Guidelines: Who is eligible to apply?" },
        eligible_expenses: { url: FCA_GUIDE, section: "Guidelines: What expenses are supported?" },
      },
    },
  },
  {
    slug: "walmart-local-community-grants",
    source: "curated-corporate",
    reviewedAt: "2026-12-07",
    markers: [
      { url: WALMART, text: "Grant amounts range from $250 to $5,000" },
      { url: WALMART, text: "In FY27, there will be three grant cycles" },
      { url: WALMART, text: "last day to submit a grant proposal will be November 30" },
    ],
    record: {
      title: "Walmart Local Community Grants (Spark Good), FY27",
      provider_name: "Walmart (Walmart U.S. stores, Sam's Clubs and distribution centers)",
      provider_type: "corporation",
      provider_website: "https://www.walmart.org/",
      category: "grant",
      funding_categories: ["Community", "Nonprofit"],
      summary: "Walmart U.S. stores, Sam's Clubs and distribution centers award local cash grants of $250 to $5,000 to eligible organizations serving the facility's service area.",
      official_source_url: WALMART,
      submission_method: "Spark Good account on Walmart.com (organization verified by Deed)",
      application_instructions: "FY27 cycles as published: Cycle 1 February 1 to April 15; Cycle 2 May 1 to July 15; Cycle 3 August 1 to December 31. Walmart also states that the last day to submit a grant proposal is November 30, so the earlier date is used. FY28 dates have not been published.",
      amount_min: 250,
      amount_max: 5000,
      open_date: "2026-08-01",
      close_date: "2026-11-30",
      close_timezone: "America/Chicago",
      geo_scope: "national",
      geo_notes: "Organizations must serve the same service area as the Walmart or Sam's Club facility they request funding from.",
      applicant_types: ["nonprofit_501c3", "faith_based", "state_government", "county_government", "city_government", "school_district", "public_higher_ed"],
      eligibility_text: "Eligible: 501(c)(3) public charities; government entities; K-12 schools and higher education institutions; churches and faith-based organizations with community-wide projects such as food pantries. All must have a Spark Good account verified by Deed. Non-charities such as 501(c)(4), (c)(6) and (c)(19) organizations are not eligible.",
      certifications_required: ["Spark Good account verified by Deed"],
      award_restrictions: "One grant per facility per fiscal year (February 1 to January 31); at most 25 pending or approved applications per organization at a time.",
      notification_timeline: "Final decisions are made before the next application cycle opens.",
      field_notes: { registrations: "not_applicable", application_fee: "not_published", matching: "not_published", required_documents: "not_published", contact: "not_published" },
      requirement_citations: { eligibility: { url: WALMART, section: "Organization Eligibility" } },
    },
  },
];

export type CuratedEvaluation = {
  ok: boolean;
  failures: string[];
  record: Record<string, unknown>;
};

/** Pure check of a program against fetched official page texts (url → plain text, null if unavailable). */
export function evaluateCuratedProgram(p: CuratedProgram, pages: Record<string, string | null>): CuratedEvaluation {
  const failures: string[] = [];
  const norm = (s: string) => s.replace(/\s+/g, " ").replace(/[‘’]/g, "'").toLowerCase();
  for (const m of p.markers) {
    const text = pages[m.url];
    if (text === null || text === undefined) failures.push(`page unavailable: ${m.url}`);
    else if (!norm(text).includes(norm(m.text))) failures.push(`marker missing on ${m.url}: "${m.text}"`);
  }
  const record: Record<string, unknown> = { ...p.record };
  if (p.deadlineFrom) {
    const text = pages[p.deadlineFrom.url];
    const match = text ? new RegExp(p.deadlineFrom.pattern).exec(text.replace(/\s+/g, " ")) : null;
    const iso = match ? toIsoDate(match[1]) : null;
    if (iso) {
      Object.assign(record, compact({
        close_date: iso,
        close_time: p.deadlineFrom.time ?? null,
        close_timezone: p.deadlineFrom.timezone,
        open_date: p.deadlineFrom.openOnFirstOfMonth ? `${iso.slice(0, 8)}01` : null,
      }));
    } else {
      failures.push(`current deadline not found on ${p.deadlineFrom.url}`);
      record.field_notes = { ...(record.field_notes as Record<string, string> ?? {}), deadline: "unknown" };
    }
  }
  record.source_state = record.source_state ?? "open";
  return { ok: failures.length === 0, failures, record };
}
