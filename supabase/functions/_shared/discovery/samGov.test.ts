// SIMULATED fixture: field names follow the documented v2 search response (open.gsa.gov); values are illustrative, not real
// notices. Live SAM.gov verification waits for the free API key (founder checklist B3).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { buildSamUrl, normalizeSamNotice, runSamBudget, samDeadline, samSolicitationType, type SamNotice } from "./samGov.ts";

const notice: SamNotice = {
  noticeId: "sim-0001", title: "Home Health Aide Services - VA Puget Sound (SIMULATED)", solicitationNumber: "36C26027Q0001",
  fullParentPathName: "VETERANS AFFAIRS, DEPARTMENT OF.VETERANS AFFAIRS, DEPARTMENT OF.260-NETWORK CONTRACT OFFICE 20 (36C260)",
  postedDate: "2026-12-01", type: "Combined Synopsis/Solicitation", baseType: "Combined Synopsis/Solicitation",
  responseDeadLine: "2027-01-15T14:00:00-08:00", naicsCode: "621610", classificationCode: "Q201", typeOfSetAside: "SDVOSBC",
  typeOfSetAsideDescription: "Service-Disabled Veteran-Owned Small Business (SDVOSB) Set-Aside (FAR 19.14)", active: "Yes",
  pointOfContact: [{ fullName: "Contracting Officer (simulated)", email: "co@example.invalid", type: "primary" }],
  placeOfPerformance: { city: { name: "Seattle" }, state: { code: "WA" }, zip: "98108" },
  uiLink: "https://sam.gov/opp/sim-0001/view", resourceLinks: ["https://sam.gov/api/prod/opps/v3/opportunities/resources/files/x/download"],
};

Deno.test("SAM.gov: notice normalizes to a federal contract linked to SAM.gov", () => {
  const item = normalizeSamNotice(notice)!;
  const r = item.record as Record<string, unknown>;
  assertEquals(r.category, "contract");
  assertEquals(r.solicitation_type, "combined_synopsis");
  assertEquals(r.provider_name, "Veterans Affairs, Department of");
  assertEquals(r.official_source_url, "https://sam.gov/opp/sim-0001/view");
  assertEquals(r.close_date, "2027-01-15");
  assertEquals(r.close_time, "14:00");
  assertEquals(r.close_timezone, "Etc/GMT+8");
  assertEquals(r.naics_codes, ["621610"]);
  assertEquals(r.psc_codes, ["Q201"]);
  assertEquals(r.set_asides, ["sdvosb"]);
  assertEquals(r.geo_states, ["WA"]);
  assertEquals(r.registrations_required, ["sam", "uei"]);
  assertEquals("amount_max" in r, false);
});

Deno.test("SAM.gov: award notices and empty records are skipped", () => {
  assertEquals(normalizeSamNotice({ ...notice, type: "Award Notice", baseType: "Award Notice" }), null);
  assertEquals(normalizeSamNotice({ ...notice, noticeId: "" }), null);
});

Deno.test("SAM.gov: helpers", () => {
  assertEquals(samSolicitationType("Sources Sought"), "sources_sought");
  assertEquals(samSolicitationType("Presolicitation"), "presolicitation");
  assertEquals(samSolicitationType("Solicitation"), "rfp");
  assertEquals(samDeadline("2027-01-15T14:00:00-05:00").zone, "Etc/GMT+5");
  assertEquals(samDeadline("2027-01-15").time, null);
  const u = new URL(buildSamUrl("KEY", { postedFrom: new Date("2026-12-01T00:00:00Z"), postedTo: new Date("2026-12-07T00:00:00Z"), state: "WA" }));
  assertEquals(u.searchParams.get("postedFrom"), "12/01/2026");
  assertEquals(u.searchParams.get("state"), "WA");
  assertEquals(u.searchParams.get("ptype"), "o,k,p,r");
});

Deno.test("SAM.gov: daily request budget, new notices first, then Washington-first backfill", async () => {
  const seen: string[] = [];
  const fake: typeof fetch = (input) => {
    const u = new URL(String(input));
    seen.push(`${u.searchParams.get("state") ?? "ALL"}@${u.searchParams.get("offset")}`);
    const total = u.searchParams.get("state") === "WA" ? 1500 : u.searchParams.has("state") ? 0 : 1200;
    return Promise.resolve(new Response(JSON.stringify({ totalRecords: total, opportunitiesData: [notice] }), { status: 200 }));
  };
  const now = new Date("2026-12-07T12:00:00Z");
  const r1 = await runSamBudget("KEY", {}, { budget: 4, now, fetchFn: fake });
  assertEquals(r1.calls, 4);
  assertEquals(seen, ["ALL@0", "ALL@1000", "WA@0", "WA@1000"]);   // new notices (2 pages), then WA backfill
  assertEquals(r1.cursor.backfill_done, ["WA"]);
  const r2 = await runSamBudget("KEY", r1.cursor, { budget: 4, now, fetchFn: fake });
  assertEquals(r2.calls, 0);                                         // budget for the day already spent
  const r3 = await runSamBudget("KEY", r1.cursor, { budget: 8, now: new Date("2026-12-08T12:00:00Z"), fetchFn: fake });
  assert(r3.calls > 0 && r3.cursor.used === r3.calls);
  assert(r3.items.length > 0);
});
