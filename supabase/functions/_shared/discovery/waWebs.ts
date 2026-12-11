// Washington WEBS (Washington's Electronic Business Solution), the State's official procurement system.
// Only the public bid calendar is read: no login, no document downloads. Solicitation details and documents need a free
// WEBS vendor registration, which is the official destination Synara links to (PROJECT_REQUIREMENTS §9.2, D15).
import { compact, decodeEntities, fetchWithRetry, type IngestItem, plainText } from "./util.ts";

export const WEBS_BASE = "https://pr-webs-vendor.des.wa.gov/";
export const WEBS_CALENDAR_URL = `${WEBS_BASE}BidCalendar.aspx`;
export const WEBS_VENDOR_REGISTRATION_URL = "https://pr-webs-vendor.des.wa.gov/";
const UA = "SynaraFundingBot/1.0 (+https://synthbridgeai.com; funding catalog verification)";

export type WebsOrg = { id: string; name: string };
export type WebsRow = {
  id: string;
  title: string;
  ref: string | null;
  description: string | null;
  closeDate: string | null;
  amendmentDate: string | null;
  prebid: string | null;
  questionsDue: string | null;
  inclusionPlan: boolean | null;
  contact: string | null;
};

/** "12/07/26" → "2026-12-07" (WEBS uses two-digit years). */
export function websDate(v: string | null | undefined): string | null {
  const m = /(\d{2})\/(\d{2})\/(\d{2})\b/.exec(v ?? "");
  if (!m) return null;
  const iso = `20${m[3]}-${m[1]}-${m[2]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

export function parseWebsOrgs(html: string): WebsOrg[] {
  const sel = /<select name="ddlOrgNames"[\s\S]*?<\/select>/.exec(html)?.[0] ?? "";
  return [...sel.matchAll(/<option[^>]*value="(\d+)"[^>]*>([^<]*)</g)]
    .filter((m) => m[1] !== "0")
    .map((m) => ({ id: m[1], name: decodeEntities(m[2]).trim() }));
}

export function parseWebsHiddenFields(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of html.matchAll(/<input type="hidden" name="(__[A-Z]+)" id="[^"]*" value="([^"]*)"/g)) out[m[1]] = decodeEntities(m[2]);
  return out;
}

/** Pager postback targets for pages after the current one, e.g. DataGrid1$_ctl29$_ctl1. */
export function parseWebsPager(html: string): string[] {
  const cell = /<td colspan="3">((?:\s*(?:<span>\d+<\/span>|<a [^>]*>\d+<\/a>)(?:&nbsp;)?)+)\s*<\/td>/.exec(html)?.[1] ?? "";
  const current = Number(/<span>(\d+)<\/span>/.exec(cell)?.[1] ?? 1);
  return [...cell.matchAll(/__doPostBack\(&#39;([^&]+)&#39;,&#39;&#39;\)">(\d+)</g)]
    .filter((m) => Number(m[2]) > current)
    .map((m) => m[1]);
}

const span = (row: string, id: string) => {
  const m = new RegExp(`id="DataGrid1__ctl\\d+_${id}"[^>]*>([^<]*)<`).exec(row);
  return m ? decodeEntities(m[1]).trim() || null : null;
};

export function parseWebsRows(html: string): WebsRow[] {
  const grid = /<table[^>]*id="DataGrid1"[\s\S]*?<\/table>\s*<\/td>\s*<\/tr>\s*<\/table>|<table[^>]*id="DataGrid1"[\s\S]*$/.exec(html)?.[0] ?? html;
  const rows = grid.split(/<tr class="grid_item(?:_alt)?">/).slice(1);
  const out: WebsRow[] = [];
  for (const row of rows) {
    const link = /href="Search_BidDetails\.aspx\?ID=(\d+)">([^<]+)<\/a>/.exec(row);
    if (!link) continue;
    const firstCell = /<div class="grid_item_td"[^>]*>([\s\S]*?)<\/div>/.exec(row)?.[1] ?? "";
    const after = row.slice(row.indexOf(link[0]) + link[0].length, row.indexOf("SolicitationsUpdatePanel"));
    const parts = after.split(/<br\s*\/?>/i).map((p) => plainText(p.replace(/<div[^>]*$/, "")) ?? "").filter(Boolean);
    const refPart = parts.find((p) => /^Ref#:/i.test(p));
    const contactAt = row.lastIndexOf('<span class="grid_item_td">');
    const contact = contactAt >= 0 ? /<span class="grid_item_td">([\s\S]*?)<\/span>/.exec(row.slice(contactAt))?.[1] : undefined;
    const inclusion = span(row, "InclusionPlanLabel");
    out.push({
      id: link[1],
      title: decodeEntities(link[2]).trim(),
      ref: refPart ? refPart.replace(/^Ref#:\s*/i, "").trim() || null : null,
      description: parts.filter((p) => p !== refPart).join("\n").trim() || null,
      closeDate: websDate(firstCell.split(/<br/i)[0]),
      amendmentDate: websDate(span(row, "lblAmendmentDate")),
      prebid: span(row, "PreBidConferenceLabel"),
      questionsDue: websDate(span(row, "QAPeriodLabel")),
      inclusionPlan: inclusion === "Y" ? true : inclusion === "N" ? false : null,
      contact: contact ? plainText(contact) : null,
    });
  }
  return out;
}

const SOLICITATION_TYPES: [RegExp, string][] = [
  [/\b(sole source|single source)\b/i, "sole_source"],
  [/\bsources? sought\b/i, "sources_sought"],
  [/\b(RFI|request for information)\b/i, "rfi"],
  [/\b(RFQQ|RFQ|request for quot(e|ation)s?)\b/i, "rfq"],
  [/\b(RFP|request for proposals?)\b/i, "rfp"],
  [/\b(RFA|request for applications?)\b/i, "rfa"],
  [/\b(IFB|ITB|invitation (for|to) bid)\b/i, "ifb"],
];
const DESCRIPTION_TYPES: [RegExp, string][] = [
  [/soliciting quotations|quotes? (are|is) (being )?(requested|solicited)/i, "rfq"],
  [/competitive proposals|soliciting proposals/i, "rfp"],
  [/soliciting bids|sealed bids/i, "ifb"],
];

/** Reads the type from the reference and title first; the description only when they are silent. */
export function websSolicitationType(r: Pick<WebsRow, "title" | "ref" | "description">): string | null {
  const head = `${r.ref ?? ""} ${r.title}`;
  for (const [re, t] of SOLICITATION_TYPES) if (re.test(head)) return t;
  for (const [re, t] of [...SOLICITATION_TYPES, ...DESCRIPTION_TYPES]) if (re.test(r.description ?? "")) return t;
  return null;
}

export function websProviderType(org: string): string {
  if (/universit|college/i.test(org)) return "university";
  if (/public utility district|transit authority|county|public health district|educational service district|city of/i.test(org)) return "local_government";
  return "state_agency";
}

export function normalizeWebsRow(r: WebsRow, org: WebsOrg | null): IngestItem {
  const detailUrl = `${WEBS_BASE}Search_BidDetails.aspx?ID=${r.id}`;
  const record = compact({
    title: r.title.slice(0, 500),
    opportunity_number: r.ref,
    provider_name: org?.name ?? null,
    provider_type: org ? websProviderType(org.name) : "unknown",
    category: "contract",
    solicitation_type: websSolicitationType(r),
    summary: r.description,
    official_source_url: detailUrl,
    application_url: detailUrl,
    application_instructions:
      "Submit through WEBS, Washington's official procurement system. Sign in with a free WEBS vendor account to download the solicitation documents, amendments and response instructions.",
    submission_method: "WEBS (Washington's Electronic Business Solution)",
    close_date: r.closeDate,
    close_timezone: "America/Los_Angeles",
    questions_due_date: r.questionsDue,
    prebid_conference: r.prebid,
    geo_scope: "state",
    geo_states: ["WA"],
    eligibility_text:
      "Open to vendors registered in WEBS. Mandatory qualifications, licensing, insurance and experience requirements are in the solicitation documents.",
    registrations_required: ["state_vendor"],
    set_asides: r.inclusionPlan ? ["inclusion_plan"] : [],
    contact_name: r.contact,
    source_state: "open",
    field_notes: {
      application_fee: "not_applicable",
      matching: "not_applicable",
      amount: "not_published",
      applicant_types: "not_published",
      required_documents: "not_published",
      ...(r.contact ? {} : { contact: "not_published" }),
    },
  });
  return { external_id: r.id, record, raw: { row: r, organization: org }, source_url: detailUrl, part: "list" };
}

/** Polite, cookie-carrying client for the calendar's own public form (organization filter and pager). */
export async function listWebsSolicitations(
  { fetchFn = fetch, delayMs = 1000, deadline = Date.now() + 100_000 }: { fetchFn?: typeof fetch; delayMs?: number; deadline?: number } = {},
): Promise<{ items: IngestItem[]; complete: boolean; organizations: number }> {
  let cookie = "";
  const remember = (res: Response) => {
    const sc = res.headers.get("set-cookie");
    if (sc) cookie = sc.split(/,(?=\s*[A-Za-z0-9_.]+=)/).map((c) => c.split(";")[0].trim()).join("; ");
  };
  const get = async () => {
    const res = await fetchWithRetry(WEBS_CALENDAR_URL, { headers: { "user-agent": UA, ...(cookie ? { cookie } : {}) } }, { fetchFn });
    if (!res.ok) throw new Error(`WEBS calendar HTTP ${res.status}`);
    remember(res);
    return await res.text();
  };
  const post = async (form: Record<string, string>) => {
    await new Promise((r) => setTimeout(r, delayMs));
    const res = await fetchWithRetry(WEBS_CALENDAR_URL, {
      method: "POST",
      headers: { "user-agent": UA, "content-type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}) },
      body: new URLSearchParams(form).toString(),
    }, { fetchFn });
    if (!res.ok) throw new Error(`WEBS calendar POST HTTP ${res.status}`);
    remember(res);
    return await res.text();
  };

  const home = await get();
  const orgs = parseWebsOrgs(home);
  if (orgs.length === 0) throw new Error("WEBS calendar layout changed: no organization filter found");
  const items = new Map<string, IngestItem>();
  let complete = true;
  for (const org of orgs) {
    if (Date.now() > deadline) { complete = false; break; }
    let page = await post({ ...parseWebsHiddenFields(home), __EVENTTARGET: "", __EVENTARGUMENT: "", ddlOrgNames: org.id, ImageButton1: "Search" });
    for (let guard = 0; guard < 20; guard++) {
      for (const row of parseWebsRows(page)) items.set(row.id, normalizeWebsRow(row, org));
      const next = parseWebsPager(page)[0];
      if (!next || Date.now() > deadline) break;
      page = await post({ ...parseWebsHiddenFields(page), __EVENTTARGET: next, __EVENTARGUMENT: "", ddlOrgNames: org.id });
    }
  }
  return { items: [...items.values()], complete, organizations: orgs.length };
}
