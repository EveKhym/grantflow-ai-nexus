// SAM.gov Contract Opportunities (official federal procurement API, https://open.gsa.gov/api/get-opportunities-public-api/).
// Needs a free SAM.gov public API key (SAM_GOV_API_KEY, founder checklist B3). Free non-federal keys allow ~10 requests a
// day, so the worker spends a fixed daily request budget: newly posted notices first, then a Washington-first backfill.
import { compact, fetchWithRetry, type IngestItem, present } from "./util.ts";

export const SAM_SEARCH_URL = "https://api.sam.gov/opportunities/v2/search";
export const SAM_PAGE_SIZE = 1000;
// o = solicitation, k = combined synopsis/solicitation, p = presolicitation, r = sources sought
export const SAM_NOTICE_TYPES = "o,k,p,r";

type SamContact = { fullName?: string; email?: string; phone?: string; type?: string };
export type SamNotice = {
  noticeId: string;
  title: string;
  solicitationNumber?: string | null;
  fullParentPathName?: string | null;
  postedDate?: string | null;
  type?: string | null;
  baseType?: string | null;
  responseDeadLine?: string | null;
  archiveDate?: string | null;
  naicsCode?: string | null;
  classificationCode?: string | null;
  typeOfSetAside?: string | null;
  typeOfSetAsideDescription?: string | null;
  active?: string | null;
  pointOfContact?: SamContact[] | null;
  placeOfPerformance?: { city?: { name?: string }; state?: { code?: string; name?: string }; zip?: string } | null;
  uiLink?: string | null;
  resourceLinks?: string[] | null;
  award?: unknown;
};

/** MM/dd/yyyy, as the API expects. */
export function samDate(d: Date): string {
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

export function buildSamUrl(apiKey: string, { postedFrom, postedTo, offset = 0, state }: { postedFrom: Date; postedTo: Date; offset?: number; state?: string }): string {
  const p = new URLSearchParams({
    api_key: apiKey, postedFrom: samDate(postedFrom), postedTo: samDate(postedTo), limit: String(SAM_PAGE_SIZE), offset: String(offset),
    ptype: SAM_NOTICE_TYPES,
  });
  if (state) p.set("state", state);
  return `${SAM_SEARCH_URL}?${p}`;
}

export function samSolicitationType(type: string | null | undefined): string | null {
  const t = (type ?? "").toLowerCase();
  if (t.includes("combined synopsis")) return "combined_synopsis";
  if (t.includes("presolicitation")) return "presolicitation";
  if (t.includes("sources sought")) return "sources_sought";
  if (t.includes("special notice")) return "special_notice";
  if (t.includes("justification") || t.includes("sole source")) return "sole_source";
  if (t.includes("solicitation")) return "rfp";   // SAM does not distinguish RFP/RFQ/IFB in the type; documents do
  return t ? "other" : null;
}

// SAM set-aside codes → catalog set-aside vocabulary (unknown codes are kept verbatim in lower case).
const SET_ASIDES: Record<string, string> = {
  SBA: "total_small_business", SBP: "total_small_business", "8A": "sba_8a", "8AN": "sba_8a", HZC: "hubzone", HZS: "hubzone",
  SDVOSBC: "sdvosb", SDVOSBS: "sdvosb", WOSB: "wosb", WOSBSS: "wosb", EDWOSB: "edwosb", EDWOSBSS: "edwosb", VSA: "vosb", VSS: "vosb",
};

/** Splits "2027-01-15T14:00:00-05:00" into date, time and a fixed-offset zone name. */
export function samDeadline(v: string | null | undefined): { date: string | null; time: string | null; zone: string | null } {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(?::\d{2})?(?:\.\d+)?(?:([+-]\d{2}):?(\d{2})|Z)?)?/.exec(present(v) ?? "");
  if (!m) return { date: null, time: null, zone: null };
  let zone: string | null = null;
  if (m[3] && m[4] === "00") {
    const h = Number(m[3]);
    zone = h === 0 ? "Etc/UTC" : `Etc/GMT${h < 0 ? "+" : "-"}${Math.abs(h)}`;   // POSIX sign convention
  }
  return { date: m[1], time: m[2] ?? null, zone };
}

export function normalizeSamNotice(n: SamNotice): IngestItem | null {
  if (!present(n.noticeId) || !present(n.title)) return null;
  if ((n.baseType ?? n.type ?? "").toLowerCase().includes("award")) return null;   // awards are not opportunities
  const path = (n.fullParentPathName ?? "").split(".").map((s) => s.trim()).filter(Boolean);
  const deadline = samDeadline(n.responseDeadLine);
  const pop = n.placeOfPerformance;
  const popState = present(pop?.state?.code)?.toUpperCase() ?? null;
  const contacts = (n.pointOfContact ?? []).filter((c) => present(c.fullName) || present(c.email));
  const primary = contacts.find((c) => c.type === "primary") ?? contacts[0];
  const ui = present(n.uiLink) ?? `https://sam.gov/opp/${n.noticeId}/view`;
  const setAside = present(n.typeOfSetAside);
  const record = compact({
    title: n.title.slice(0, 500),
    opportunity_number: present(n.solicitationNumber),
    provider_name: path[0] ? titleCaseAgency(path[0]) : null,
    provider_type: "federal_agency",
    issuing_office: path.length > 1 ? path.slice(1).map(titleCaseAgency).join(" · ") : null,
    category: "contract",
    solicitation_type: samSolicitationType(n.type),
    official_source_url: ui,
    application_url: ui,
    application_instructions:
      "Review the notice and attachments on SAM.gov and respond as the notice instructs (usually by email to the contracting officer or through the system it names). Most awards require an active SAM.gov entity registration.",
    submission_method: "As instructed in the SAM.gov notice",
    official_documents: (n.resourceLinks ?? []).filter((u) => /^https:\/\//.test(u)).slice(0, 20).map((url, i) => ({ title: `Attachment ${i + 1}`, url })),
    open_date: present(n.postedDate)?.slice(0, 10) ?? null,
    close_date: deadline.date,
    close_time: deadline.time,
    close_timezone: deadline.zone,
    naics_codes: present(n.naicsCode) ? [n.naicsCode!.trim()] : [],
    psc_codes: present(n.classificationCode) ? [n.classificationCode!.trim()] : [],
    set_asides: setAside ? [SET_ASIDES[setAside.toUpperCase()] ?? setAside.toLowerCase()] : [],
    eligibility_text: present(n.typeOfSetAsideDescription)
      ? `Set-aside: ${n.typeOfSetAsideDescription}. Other requirements are in the notice and attachments.`
      : "Full and open competition unless the notice says otherwise. Requirements are in the notice and attachments.",
    registrations_required: ["sam", "uei"],
    place_of_performance: [present(pop?.city?.name), popState, present(pop?.zip)].filter(Boolean).join(", ") || null,
    geo_scope: popState ? "state" : "national",
    geo_states: popState && /^[A-Z]{2}$/.test(popState) ? [popState] : [],
    contact_name: primary ? present(primary.fullName) : null,
    contact_email: primary ? present(primary.email) : null,
    contact_phone: primary ? present(primary.phone) : null,
    source_state: n.active === "No" ? "archived" : n.type?.toLowerCase().includes("presolicitation") || n.type?.toLowerCase().includes("sources sought") ? "forecasted" : "open",
    field_notes: { application_fee: "not_applicable", matching: "not_applicable", amount: "not_published", applicant_types: "not_published" },
  });
  return { external_id: n.noticeId, record, raw: n, source_url: ui, part: "list" };
}

function titleCaseAgency(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\b(Of|And|The|For)\b/g, (w) => w.toLowerCase())
    .replace(/^./, (c) => c.toUpperCase());
}

export async function fetchSamPage(url: string, fetchFn: typeof fetch = fetch): Promise<{ total: number; notices: SamNotice[] }> {
  const res = await fetchWithRetry(url, { headers: { accept: "application/json" } }, { fetchFn, retries: 1 });
  if (res.status === 429) throw new Error("SAM.gov daily request limit reached");
  if (!res.ok) throw new Error(`SAM.gov HTTP ${res.status}`);
  const body = await res.json() as { totalRecords?: number; opportunitiesData?: SamNotice[] };
  return { total: Number(body.totalRecords ?? 0), notices: body.opportunitiesData ?? [] };
}

export type SamCursor = { phase?: "new" | "backfill"; since?: string; offset?: number; backfill_state?: string; backfill_offset?: number; backfill_done?: string[]; day?: string; used?: number };

/**
 * Plans today's calls within the request budget: first everything posted since the last pass (paged), then backfill of
 * notices still open (posted in the last 90 days), Washington first, then nationwide. Returns the next cursor.
 */
export async function runSamBudget(apiKey: string, cursor: SamCursor, { budget = 8, now = new Date(), fetchFn = fetch, deadline = Date.now() + 90_000 }:
  { budget?: number; now?: Date; fetchFn?: typeof fetch; deadline?: number } = {}): Promise<{ items: IngestItem[]; cursor: SamCursor; calls: number }> {
  const today = now.toISOString().slice(0, 10);
  const c: SamCursor = { ...cursor, used: cursor.day === today ? cursor.used ?? 0 : 0, day: today };
  const items: IngestItem[] = [];
  let calls = 0;
  const spend = async (url: string) => {
    calls++; c.used = (c.used ?? 0) + 1;
    const page = await fetchSamPage(url, fetchFn);
    for (const n of page.notices) { const it = normalizeSamNotice(n); if (it) items.push(it); }
    return page;
  };
  while ((c.used ?? 0) < budget && Date.now() < deadline) {
    if (c.phase !== "backfill") {
      const since = c.since ? new Date(c.since) : new Date(now.getTime() - 86_400_000);
      const offset = c.offset ?? 0;
      const page = await spend(buildSamUrl(apiKey, { postedFrom: since, postedTo: now, offset }));
      if (offset + SAM_PAGE_SIZE < page.total) { c.offset = offset + SAM_PAGE_SIZE; continue; }
      c.since = today; c.offset = 0;
      if ((c.backfill_done ?? []).includes("ALL")) break;
      c.phase = "backfill";
      continue;
    }
    const order = ["WA", "ALL"];
    const state = c.backfill_state ?? order.find((s) => !(c.backfill_done ?? []).includes(s));
    if (!state) { c.phase = "new"; break; }
    const offset = c.backfill_offset ?? 0;
    const page = await spend(buildSamUrl(apiKey, {
      postedFrom: new Date(now.getTime() - 90 * 86_400_000), postedTo: now, offset, state: state === "ALL" ? undefined : state,
    }));
    if (offset + SAM_PAGE_SIZE < page.total) { c.backfill_state = state; c.backfill_offset = offset + SAM_PAGE_SIZE; continue; }
    c.backfill_done = [...(c.backfill_done ?? []), state];
    c.backfill_state = undefined; c.backfill_offset = 0;
    if (state === "ALL") { c.phase = "new"; break; }
  }
  return { items, cursor: c, calls };
}

