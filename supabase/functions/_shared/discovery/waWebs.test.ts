import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  normalizeWebsRow, parseWebsHiddenFields, parseWebsOrgs, parseWebsPager, parseWebsRows, websDate, websProviderType, websSolicitationType,
} from "./waWebs.ts";

const dir = new URL("./fixtures/", import.meta.url);
const calendar = await Deno.readTextFile(new URL("wa-webs-calendar.html", dir));
const org70 = await Deno.readTextFile(new URL("wa-webs-org70.html", dir));

Deno.test("WEBS: organization filter and form state are read from the real calendar", () => {
  const orgs = parseWebsOrgs(calendar);
  assert(orgs.length >= 25, `orgs=${orgs.length}`);
  assert(orgs.some((o) => o.name === "Health Care Authority"));
  assert(orgs.every((o) => o.id !== "0"));
  const f = parseWebsHiddenFields(calendar);
  assert(f.__VIEWSTATE && f.__EVENTVALIDATION);
});

Deno.test("WEBS: rows parse with dates, reference, Q&A deadline, pre-bid and contact", () => {
  const rows = parseWebsRows(calendar);
  assertEquals(rows.length, 25);
  const r = rows.find((x) => x.id === "57740")!;
  assertEquals(r.title, "Poly Mailer Shipping Bags");
  assertEquals(r.ref, "RFQ296");
  assertEquals(r.closeDate, "2026-12-07");
  assertEquals(r.amendmentDate, "2026-12-01");
  assertEquals(r.questionsDue, "2026-11-30");
  assertEquals(r.inclusionPlan, true);
  assertEquals(r.contact, "Cody LaCourse");
  assert(r.description?.startsWith("The Washington State Lottery is soliciting Quotations"));
  const aoc = rows.find((x) => x.ref === "2026-10-15")!;
  assertEquals(aoc.prebid, "10/29/26 11:00");
  assert(rows.every((x) => x.closeDate && /^\d+$/.test(x.id)));
});

Deno.test("WEBS: pager lists only later pages", () => {
  const next = parseWebsPager(calendar);
  assertEquals(next.length, 4);
  assertEquals(next[0], "DataGrid1$_ctl29$_ctl1");
  assertEquals(parseWebsPager(org70), []);
});

Deno.test("WEBS: organization-filtered page", () => {
  const rows = parseWebsRows(org70);
  assertEquals(rows.length, 2);
  assert(rows.some((r) => r.title === "WA State AOC Mutli Conference RFP"));
});

Deno.test("WEBS: normalization links to the official WEBS record and never invents values", () => {
  const r = parseWebsRows(calendar).find((x) => x.id === "57740")!;
  const item = normalizeWebsRow(r, { id: "1", name: "Lottery, State" });
  const rec = item.record as Record<string, unknown>;
  assertEquals(item.external_id, "57740");
  assertEquals(rec.category, "contract");
  assertEquals(rec.solicitation_type, "rfq");
  assertEquals(rec.official_source_url, "https://pr-webs-vendor.des.wa.gov/Search_BidDetails.aspx?ID=57740");
  assertEquals(rec.geo_states, ["WA"]);
  assertEquals(rec.registrations_required, ["state_vendor"]);
  assertEquals(rec.set_asides, ["inclusion_plan"]);
  assertEquals(rec.provider_type, "state_agency");
  assertEquals("amount_min" in rec || "amount_max" in rec, false);
  assertEquals((rec.field_notes as Record<string, string>).amount, "not_published");
});

Deno.test("WEBS: helpers", () => {
  assertEquals(websDate("12/07/26"), "2026-12-07");
  assertEquals(websDate("13/40/26"), null);
  assertEquals(websProviderType("University of Washington"), "university");
  assertEquals(websProviderType("Snohomish County Public Utility District No. 1"), "local_government");
  assertEquals(websProviderType("Health Care Authority"), "state_agency");
  assertEquals(websSolicitationType({ title: "Candid - Sole Source Letter", ref: "KB-WWU2026-1118", description: "*See attached documents*" }), "sole_source");
  assertEquals(websSolicitationType({ title: "WA State AOC Mutli Conference RFP", ref: "2026-10-15", description: null }), "rfp");
  assertEquals(websSolicitationType({ title: "Office chairs", ref: "PF1", description: "The agency is soliciting Quotations for chairs." }), "rfq");
  assertEquals(websSolicitationType({ title: "Office chairs", ref: "PF1", description: null }), null);
});
