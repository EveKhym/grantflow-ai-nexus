// Federal Register adapter (official U.S. government publication, public API, no key).
// Funding notices are LEADS (D10): they become "verified" only when they merge with an official
// record (same opportunity number) or are confirmed by an admin against the agency/Grants.gov.
import { compact, httpUrl, IngestItem, plainText, present, toIsoDate } from "./util.ts";

export const FEDERAL_REGISTER_URL = "https://www.federalregister.gov/api/v1/documents.json";

const FIELDS = ["document_number", "title", "abstract", "html_url", "publication_date", "agencies", "dates", "type", "action"];
const TERM = '"notice of funding opportunity" | "notice of funding availability" | "applications for new awards" | "request for applications" | "solicitation of applications"';

const FUNDING_TITLE = /(notice of funding (opportunity|availability)|\bNOFO\b|\bNOFA\b|applications for new awards|request for (grant )?applications|solicitation of (grant )?applications|inviting applications|funding opportunity announcement)/i;
const NOT_FUNDING = /(information collection|paperwork reduction|request for comments?|notice of waiver|\bwaiver\b|meeting|privacy act|system of records|withdrawal of)/i;

export function buildFederalRegisterUrl(sinceIso: string, page = 1): string {
  const p = new URLSearchParams();
  p.set("per_page", "100");
  p.set("page", String(page));
  p.set("order", "newest");
  p.append("conditions[type][]", "NOTICE");
  p.set("conditions[term]", TERM);
  p.set("conditions[publication_date][gte]", sinceIso);
  for (const f of FIELDS) p.append("fields[]", f);
  return `${FEDERAL_REGISTER_URL}?${p.toString()}`;
}

export type FrDocument = {
  document_number?: string;
  title?: string;
  abstract?: string | null;
  html_url?: string;
  publication_date?: string;
  agencies?: { name?: string; raw_name?: string }[];
  dates?: string | null;
  action?: string | null;
};

export function isFundingNotice(doc: FrDocument): boolean {
  const title = doc.title ?? "";
  return FUNDING_TITLE.test(title) && !NOT_FUNDING.test(title);
}

/** Extracts identifiers only when they are explicitly labelled in the published text. */
export function extractOpportunityNumber(text: string): string | null {
  const m = /(?:Funding Opportunity (?:Announcement )?Number|Funding Opportunity No\.|FON)\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{5,40})/i.exec(text);
  return m ? m[1].replace(/[.-]+$/, "") : null;
}

export function extractAssistanceListings(text: string): string[] {
  const out = new Set<string>();
  const re = /(?:Assistance Listing|CFDA)(?: Numbers?)?[^0-9]{0,20}((?:\d{2}\.\d{3}[A-Z]?(?:[,;\s]+(?:and\s+)?)?)+)/gi;
  for (const m of text.matchAll(re)) for (const n of m[1].match(/\d{2}\.\d{3}[A-Z]?/g) ?? []) out.add(n);
  return [...out];
}

export function normalizeNotice(doc: FrDocument): IngestItem | null {
  const id = present(doc.document_number);
  const title = plainText(doc.title, 500);
  const url = httpUrl(doc.html_url);
  if (!id || !title || !url || !isFundingNotice(doc)) return null;
  const abstract = plainText(doc.abstract, 6000);
  const text = `${title}\n${abstract ?? ""}\n${doc.dates ?? ""}`;
  const agency = (doc.agencies ?? []).map((a) => present(a.name) ?? present(a.raw_name)).filter(Boolean);
  const dates = plainText(doc.dates, 1500);
  return {
    external_id: id,
    source_url: url,
    part: "list",
    raw: doc,
    record: compact({
      title,
      opportunity_number: extractOpportunityNumber(text),
      provider_name: agency[agency.length - 1] ?? agency[0] ?? null,  // most specific agency is listed last
      provider_type: "federal_agency",
      category: "grant",
      cfda_numbers: extractAssistanceListings(text),
      summary: abstract,
      official_source_url: url,
      official_documents: [{ label: `Federal Register notice ${id} (${toIsoDate(doc.publication_date) ?? "published"})`, url }],
      // Dates are kept verbatim as published; no deadline is inferred from prose (never fabricate).
      application_instructions: dates ? `DATES section as published in the Federal Register: ${dates}` : null,
      field_notes: { deadline: "unknown", application_fee: "not_applicable" },
      source_state: "unknown",
    }),
  };
}

export async function listFederalRegisterNotices(
  fetchFn: typeof fetch,
  sinceIso: string,
  maxPages = 5,
): Promise<{ items: IngestItem[]; scanned: number; newest: string | null }> {
  const items: IngestItem[] = [];
  let scanned = 0;
  let newest: string | null = null;
  for (let page = 1; page <= maxPages; page++) {
    const res = await fetchFn(buildFederalRegisterUrl(sinceIso, page), { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Federal Register HTTP ${res.status}`);
    const body = await res.json();
    const results: FrDocument[] = body?.results ?? [];
    for (const doc of results) {
      scanned++;
      const pub = toIsoDate(doc.publication_date);
      if (pub && (!newest || pub > newest)) newest = pub;
      const item = normalizeNotice(doc);
      if (item) items.push(item);
    }
    if (!body?.next_page_url || results.length === 0) break;
  }
  return { items, scanned, newest };
}
