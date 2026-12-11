// California Grants Portal (state source). Official dataset published daily by the California State Library
// on data.ca.gov, license "Other (Public Domain)". State agencies post their own grants to the portal.
// We download the published CSV (the /dataset/.../download path); data.ca.gov's robots.txt disallows /api/,
// so the datastore API is deliberately not used.
import { compact, httpUrl, IngestItem, parseCsv, plainText, present, toAmount, toIsoDate } from "./util.ts";

export const CA_GRANTS_CSV_URL =
  "https://data.ca.gov/dataset/e1b1c799-cdd4-4219-af6d-93b79747fffb/resource/111c8c88-21f6-453c-ae2c-b4785a0624f5/download/california-grants-portal-data.csv";
export const CA_GRANTS_DATASET_URL = "https://data.ca.gov/dataset/california-grants-portal";

const APPLICANT_MAP: Record<string, string[]> = {
  business: ["small_business", "for_profit"],
  individual: ["individual"],
  nonprofit: ["nonprofit_501c3", "nonprofit_other"],
  "public agency": ["state_government", "county_government", "city_government", "special_district", "school_district", "public_higher_ed"],
  "tribal government": ["tribal_government"],
  "other legal entity": ["other"],
};

export function mapCaApplicantTypes(v: string): string[] {
  const out = new Set<string>();
  for (const part of v.split(";").map((s) => s.trim().toLowerCase()).filter(Boolean)) {
    for (const t of APPLICANT_MAP[part] ?? ["other"]) out.add(t);
  }
  return [...out].sort();
}

/** "Between $10,000.00 and $300,000.00" | "$2,000,000.00" | "Up to $X" | "Dependant on ..." */
export function parseCaAmounts(v: string): { min: number | null; max: number | null } {
  const s = present(v) ?? "";
  const nums = [...s.matchAll(/\$\s?([\d,]+(?:\.\d+)?)/g)].map((m) => toAmount(m[1]));
  if (/^between/i.test(s) && nums.length >= 2) {
    const min = nums[0] !== null && nums[0] > 1 ? nums[0] : null; // "$1.00" is a portal placeholder, not a real minimum
    return { min, max: nums[1] };
  }
  if (/^up to/i.test(s) && nums.length >= 1) return { min: null, max: nums[0] };
  if (/^\$/.test(s) && nums.length === 1) return { min: nums[0], max: nums[0] };
  return { min: null, max: null };
}

export function parseCaAwards(v: string): number | null {
  const m = /^exactly\s+(\d+)/i.exec(present(v) ?? "");
  return m ? Number(m[1]) : null;
}

/** "name: X; email: Y; tel: Z;" */
export function parseCaContact(v: string): { name: string | null; email: string | null; phone: string | null } {
  const get = (k: string) => present(new RegExp(`${k}:\\s*([^;]+)`, "i").exec(v ?? "")?.[1]);
  const email = get("email");
  return { name: get("name"), email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null, phone: get("tel") };
}

const STATE: Record<string, string> = { active: "open", forecasted: "forecasted", closed: "closed" };

export function normalizeCaRow(r: Record<string, string>): IngestItem | null {
  const id = present(r.PortalID);
  const title = plainText(r.Title, 500);
  if (!id || !title || title.length < 3) return null;
  const deadlineRaw = present(r.ApplicationDeadline);
  const rolling = !!deadlineRaw && /ongoing|continuous|rolling/i.test(deadlineRaw);
  const close = rolling ? null : toIsoDate(deadlineRaw);
  const closeTime = !rolling && deadlineRaw ? /\s(\d{2}:\d{2})(:\d{2})?$/.exec(deadlineRaw)?.[1] ?? null : null;
  const { min, max } = parseCaAmounts(r.EstAmounts);
  const contact = parseCaContact(r.ContactInfo);
  const submission = present(r.ElecSubmission);
  const submissionUrl = httpUrl(/url:\s*([^;\s]+)/i.exec(submission ?? "")?.[1]);
  const grantUrl = httpUrl(r.GrantURL);
  const matching = present(r.MatchingFunds);
  const types = (present(r.Type) ?? "").toLowerCase();
  const geography = plainText(r.Geography, 1000);
  const notes: Record<string, string> = {};
  if (!close && !rolling) notes.deadline = "unknown";
  if (min === null && max === null && /depend/i.test(r.EstAmounts ?? "")) notes.amount = "not_published";
  const timeline = [present(r.ExpAwardDate) && `Expected award date: ${present(r.ExpAwardDate)}`, present(r.AwardPeriod) && `Award period: ${present(r.AwardPeriod)}`]
    .filter(Boolean).join(". ");

  return {
    external_id: id,
    source_url: grantUrl ?? CA_GRANTS_DATASET_URL,
    part: "list",
    raw: r,
    record: compact({
      title,
      opportunity_number: present(r.GrantID) ? `CA-${present(r.GrantID)}` : null,
      provider_name: present(r.AgencyDept),
      provider_type: "state_agency",
      provider_website: httpUrl(r.AgencyURL),
      category: types.includes("grant") ? "grant" : types.includes("loan") ? "loan" : "other",
      funding_categories: (present(r.Categories) ?? "").split(";").map((c) => c.trim()).filter(Boolean),
      summary: plainText([present(r.Purpose), present(r.Description)].filter(Boolean).join("\n\n"), 8000),
      official_source_url: grantUrl,
      application_url: submissionUrl,
      submission_method: submission ? plainText(submission.replace(/;\s*$/, ""), 300) : null,
      application_instructions: present(r.LOI) === "Yes" ? "A letter of intent (LOI) is required before applying. See the official grant page." : null,
      amount_min: min,
      amount_max: max,
      total_funding: toAmount(r.EstAvailFunds),
      expected_awards: parseCaAwards(r.EstAwards),
      open_date: toIsoDate(r.OpenDate),
      close_date: close,
      close_time: closeTime,
      close_timezone: close ? "America/Los_Angeles" : null,
      is_rolling: rolling,
      geo_scope: "state",
      geo_states: ["CA"],
      geo_notes: geography,
      applicant_types: mapCaApplicantTypes(r.ApplicantType ?? ""),
      eligibility_text: plainText(r.ApplicantTypeNotes, 6000),
      matching_required: matching ? !/^not required/i.test(matching) : null,
      matching_details: matching && !/^not required/i.test(matching)
        ? plainText(`${matching}${present(r.MatchingFundsNotes) ? `. ${present(r.MatchingFundsNotes)}` : ""}`, 1000) : null,
      contact_name: contact.name,
      contact_email: contact.email,
      contact_phone: contact.phone,
      notification_timeline: timeline || null,
      source_state: STATE[(present(r.Status) ?? "").toLowerCase()] ?? "unknown",
      field_notes: Object.keys(notes).length ? notes : null,
      requirement_citations: present(r.ApplicantTypeNotes)
        ? { eligibility: { url: grantUrl ?? CA_GRANTS_DATASET_URL, section: "California Grants Portal: Eligible applicants" } }
        : null,
    }),
  };
}

/** Returns active + forecasted rows (closed rows are only used to close what we already hold). */
export async function listCaGrants(fetchFn: typeof fetch): Promise<{ items: IngestItem[]; rows: number; open: number }> {
  const res = await fetchFn(CA_GRANTS_CSV_URL, { headers: { Accept: "text/csv" } });
  if (!res.ok) throw new Error(`California Grants Portal CSV HTTP ${res.status}`);
  const rows = parseCsv(await res.text());
  if (rows.length === 0 || !("PortalID" in rows[0])) throw new Error("California Grants Portal CSV: unexpected format");
  const open = rows.filter((r) => ["active", "forecasted"].includes((r.Status ?? "").toLowerCase()));
  return { items: open.map(normalizeCaRow).filter((i): i is IngestItem => i !== null), rows: rows.length, open: open.length };
}
