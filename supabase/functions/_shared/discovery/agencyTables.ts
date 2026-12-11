// Official agency solicitation tables (PROJECT_REQUIREMENTS §9.1, §9.2): public pages where a Washington public agency
// itself lists its open solicitations in an HTML table (no login, robots.txt allows, records are public under RCW 42.56).
// One configurable parser: columns are found by their header text, so a reordered table still parses and a redesigned
// page fails loudly (no table found → the run is recorded as failed, nothing is closed).
// Third-party bid portals (OpenGov, Bonfire, Bid Locker, Public Purchase) and login-only systems are NOT read here; they
// are registered with their status in the source registry (see migration 20261207232000).
import { compact, decodeEntities, type IngestItem } from "./util.ts";

export type ColumnKey = "ref" | "type" | "due" | "time" | "title" | "issued";
export type AgencyTableConfig = {
  slug: string;
  provider: string;
  providerType: "local_government" | "state_agency" | "university" | "school_district";
  pages: { url: string; label: string }[];
  /** Header text patterns per column; the first matching header wins. `title` and `due` are required. */
  columns: Partial<Record<ColumnKey, RegExp>>;
  geo: { scope: "state" | "county" | "city"; states: string[]; counties?: string[]; cities?: string[] };
  applicationInstructions: string;
  submissionMethod: string;
};

export const AGENCY_TABLES: AgencyTableConfig[] = [
  {
    slug: "city-of-tacoma-purchasing",
    provider: "City of Tacoma (incl. Tacoma Public Utilities)",
    providerType: "local_government",
    pages: [
      { url: "https://tacoma.gov/government/departments/finance/procurement-and-payables-division/purchasing/contracting-opportunities/services-solicitations/", label: "Services" },
      { url: "https://tacoma.gov/government/departments/finance/procurement-and-payables-division/purchasing/contracting-opportunities/supplies-solicitations/", label: "Supplies" },
      { url: "https://tacoma.gov/government/departments/finance/procurement-and-payables-division/purchasing/contracting-opportunities/public-works-and-improvements-solicitations/", label: "Public works" },
    ],
    columns: { ref: /specification/i, type: /^type$/i, due: /due date/i, time: /time due/i, title: /title/i, issued: /date issued/i },
    geo: { scope: "city", states: ["WA"], counties: ["53053"], cities: ["tacoma"] },
    applicationInstructions:
      "Download the specification from the City of Tacoma's solicitation page and respond as it instructs. Register on the solicitation's bid holders list to receive addenda.",
    submissionMethod: "As stated in the City of Tacoma specification",
  },
  {
    slug: "wa-doh-business-opportunities",
    provider: "Washington State Department of Health",
    providerType: "state_agency",
    pages: [{ url: "https://doh.wa.gov/about-us/agency-budget-and-business-opportunities/business-opportunities", label: "Business opportunities" }],
    columns: { type: /solicitation type/i, ref: /reference/i, title: /solicitation notice/i, issued: /date issued/i, due: /response due/i },
    geo: { scope: "state", states: ["WA"] },
    applicationInstructions:
      "Read the notice on the Department of Health page and respond by the due date as it instructs. DOH also posts competitive solicitations in WEBS; register there for amendments.",
    submissionMethod: "As stated in the DOH notice (often via WEBS)",
  },
];

export type AgencyRow = { ref: string | null; type: string | null; due: string | null; time: string | null; title: string; issued: string | null; links: string[] };

const cellText = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/[​ ]/g, " ").replace(/\s+/g, " ").trim();

/** Rows of every table whose header row has the required columns. */
export function parseAgencyTable(html: string, cfg: Pick<AgencyTableConfig, "columns">, pageUrl: string): { rows: AgencyRow[]; tables: number } {
  const rows: AgencyRow[] = [];
  let tables = 0;
  for (const table of html.match(/<table[\s\S]*?<\/table>/gi) ?? []) {
    const trs = table.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
    if (!trs.length) continue;
    const header = (trs[0]!.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) ?? []).map(cellText);
    const idx: Partial<Record<ColumnKey, number>> = {};
    for (const [k, re] of Object.entries(cfg.columns) as [ColumnKey, RegExp][]) {
      const i = header.findIndex((h, j) => re.test(h) && !Object.values(idx).includes(j));
      if (i >= 0) idx[k] = i;
    }
    if (idx.title === undefined || idx.due === undefined) continue;
    tables++;
    for (const tr of trs.slice(1)) {
      const cellsHtml = tr.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) ?? [];
      const cells = cellsHtml.map(cellText);
      const get = (k: ColumnKey) => (idx[k] !== undefined ? cells[idx[k]!] || null : null);
      const titleCell = idx.title !== undefined ? cellsHtml[idx.title] ?? "" : "";
      // Title: the text before the first link (Tacoma: "Name<br><a>Specification</a>…"); if the cell is only a link, its text (DOH).
      const before = cellText(titleCell.split(/<a\b/i)[0]);
      const firstLink = /<a[^>]*>([\s\S]*?)<\/a>/i.exec(titleCell);
      const title = (before || (firstLink ? cellText(firstLink[1]) : get("title") ?? "")).replace(/\s*\((PDF|DOCX?)\)\s*$/i, "").trim();
      if (!title || /^no (current )?(solicitations|contracts)/i.test(title)) continue;
      // Links in the row, the solicitation document first ("Specification", "Notice", the title link itself).
      const linkPairs = [...tr.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => {
        try { return { url: new URL(decodeEntities(m[1]), pageUrl).toString(), text: cellText(m[2]) }; } catch { return null; }
      }).filter((l): l is { url: string; text: string } => !!l && /^https?:/i.test(l.url));
      const isDoc = (l: { text: string }) => /specification|notice|solicitation|rfp|rfq|rfi/i.test(l.text) || (!before && l.text === title);
      const links = [...linkPairs.filter(isDoc), ...linkPairs.filter((l) => !isDoc(l))].map((l) => l.url);
      rows.push({ ref: get("ref"), type: get("type"), due: get("due"), time: get("time"), title, issued: get("issued"), links });
    }
  }
  return { rows, tables };
}

/** "12/15/2026", "10/06/2026 by 2 p.m. PST" → { date: "2026-12-15", time: "14:00" }. Anything else → null date. */
export function parseDue(due: string | null, time: string | null): { date: string | null; time: string | null; rolling: boolean } {
  const s = `${due ?? ""} ${time ?? ""}`.trim();
  if (/continuous|ongoing|open until filled|rolling/i.test(s)) return { date: null, time: null, rolling: true };
  const d = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (!d) return { date: null, time: null, rolling: false };
  const date = `${d[3]}-${d[1].padStart(2, "0")}-${d[2].padStart(2, "0")}`;
  const t = /(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?/i.exec(s.slice(d.index + d[0].length));
  let hhmm: string | null = null;
  if (t) {
    let h = Number(t[1]) % 12;
    if (t[3].toLowerCase() === "p") h += 12;
    hhmm = `${String(h).padStart(2, "0")}:${t[2] ?? "00"}`;
  }
  return { date, time: hhmm, rolling: false };
}

const TYPE_MAP: [RegExp, string][] = [
  [/sole source/i, "sole_source"], [/\bRFQQ\b|\bRFQ\b|request for (quotes?|qualifications)/i, "rfq"], [/\bRFP\b|request for proposals?/i, "rfp"],
  [/\bRFI\b|request for information/i, "rfi"], [/\bITB\b|\bIFB\b|\bRFB\b|invitation (to|for) bid|request for bids?|\bbid\b/i, "ifb"], [/\bRFA\b|request for applications?/i, "rfa"],
  [/application|program/i, "other"],
];
export const agencySolicitationType = (type: string | null, title: string) => {
  for (const [re, t] of TYPE_MAP) if (re.test(type ?? "")) return t;
  for (const [re, t] of TYPE_MAP.slice(0, 6)) if (re.test(title)) return t;
  return null;
};

export function normalizeAgencyRow(r: AgencyRow, cfg: AgencyTableConfig, page: { url: string; label: string }): IngestItem {
  const due = parseDue(r.due, r.time);
  const doc = r.links[0] && /\.(pdf|docx?)(\?|$)/i.test(r.links[0]) ? r.links[0] : null;
  const externalId = (r.ref ?? `${page.label}:${r.title}`).slice(0, 200);
  const record = compact({
    title: r.title.slice(0, 500),
    opportunity_number: r.ref,
    provider_name: cfg.provider,
    provider_type: cfg.providerType === "school_district" ? "local_government" : cfg.providerType,
    category: "contract",
    solicitation_type: agencySolicitationType(r.type, r.title),
    summary: `${cfg.provider} ${page.label.toLowerCase()} solicitation${r.issued ? `, issued ${r.issued}` : ""}. Scope, requirements and evaluation are in the solicitation documents.`,
    official_source_url: page.url,
    application_url: doc ?? page.url,
    application_instructions: cfg.applicationInstructions,
    submission_method: cfg.submissionMethod,
    close_date: due.date,
    close_time: due.time,
    close_timezone: "America/Los_Angeles",
    is_rolling: due.rolling || undefined,
    geo_scope: cfg.geo.scope,
    geo_states: cfg.geo.states,
    geo_county_fips: cfg.geo.counties,
    geo_cities: cfg.geo.cities,
    eligibility_text: "Requirements (licensing, insurance, experience, registration) are stated in the solicitation documents.",
    source_state: "open",
    field_notes: {
      amount: "not_published", applicant_types: "not_published", required_documents: "not_published",
      application_fee: "not_applicable", matching: "not_applicable",
      ...(due.date || due.rolling ? {} : { close_date: "not_published" }),
    },
  });
  return { external_id: externalId, record, raw: { row: r, page: page.url }, source_url: page.url, part: "list" };
}

export type AgencyFetch = (url: string) => Promise<{ status: number; html: string }>;

/** Reads every page of one agency. `complete` only when every page answered 200 with a recognisable table. */
export async function listAgencyTable(cfg: AgencyTableConfig, get: AgencyFetch, robotsOk: (u: string) => Promise<boolean>) {
  const items: IngestItem[] = [];
  const pages: Record<string, unknown>[] = [];
  let complete = true;
  for (const page of cfg.pages) {
    if (!(await robotsOk(page.url))) { complete = false; pages.push({ page: page.label, skipped: "robots.txt disallows" }); continue; }
    const { status, html } = await get(page.url);
    if (status !== 200) { complete = false; pages.push({ page: page.label, status }); continue; }
    const { rows, tables } = parseAgencyTable(html, cfg, page.url);
    if (tables === 0) { complete = false; pages.push({ page: page.label, error: "solicitation table not found (page layout changed?)" }); continue; }
    pages.push({ page: page.label, rows: rows.length });
    const seen = new Set(items.map((i) => i.external_id));
    for (const r of rows) {
      const it = normalizeAgencyRow(r, cfg, page);
      if (!seen.has(it.external_id)) { items.push(it); seen.add(it.external_id); }
    }
  }
  return { items, complete, pages };
}
