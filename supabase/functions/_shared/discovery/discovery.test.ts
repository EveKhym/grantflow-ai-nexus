// Adapter tests against real API responses captured on 2026-12-07 (fixtures/, U.S. government public data).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { federalRegistrations, type GrantsGovHit, mapApplicantType, normalizeDetail, normalizeSearchHit } from "./grantsGov.ts";
import { buildFederalRegisterUrl, type FrDocument, extractAssistanceListings, extractOpportunityNumber, isFundingNotice, normalizeNotice } from "./federalRegister.ts";
import { chunk, compact, fetchWithRetry, type IngestItem, mapLimit, plainText, toAmount, toBool, toIsoDate } from "./util.ts";

const fixture = (name: string) => JSON.parse(Deno.readTextFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

Deno.test("util: dates, amounts and booleans never invent values", () => {
  assertEquals(toIsoDate("03/04/2027"), "2027-03-04");
  assertEquals(toIsoDate("2027-04-05-00-00-00"), "2027-04-05");
  assertEquals(toIsoDate("Mar 04, 2027 12:00:00 AM EST"), "2027-03-04");
  assertEquals(toIsoDate("02/30/2027"), null);
  assertEquals(toIsoDate(""), null);
  assertEquals(toAmount("none"), null);
  assertEquals(toAmount("None"), null);
  assertEquals(toAmount("0"), null);
  assertEquals(toAmount("$1,250,000"), 1250000);
  assertEquals(toBool("False"), false);
  assertEquals(toBool("maybe"), null);
  assertEquals(plainText("<p>A &amp; B</p><p>C&nbsp;D</p>"), "A & B\nC D");
  assertEquals(plainText("Moldova&rsquo;s Energy &ndash; Trade"), "Moldova\u2019s Energy \u2013 Trade");
  assertEquals(compact({ a: null, b: [], c: 0, d: "x" }), { c: 0, d: "x" });
  assertEquals(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

Deno.test("util: mapLimit preserves order", async () => {
  assertEquals(await mapLimit([3, 1, 2], 2, async (n) => { await new Promise((r) => setTimeout(r, n)); return n * 2; }), [6, 2, 4]);
});

Deno.test("util: fetchWithRetry retries 503 then succeeds", async () => {
  let calls = 0;
  const fake = (() => { calls++; return Promise.resolve(new Response("x", { status: calls < 2 ? 503 : 200 })); }) as typeof fetch;
  const res = await fetchWithRetry("https://example.gov", {}, { fetchFn: fake, retries: 2 });
  assertEquals(res.status, 200);
  assertEquals(calls, 2);
});

Deno.test("grants.gov: applicant mapping matches SQL vocabulary", () => {
  assertEquals(mapApplicantType({ id: "23", description: "Small businesses" }), "small_business");
  assertEquals(mapApplicantType({ id: "21" }), "individual");
  assertEquals(mapApplicantType("Nonprofits having a 501(c)(3) status with the IRS, other than institutions of higher education"), "nonprofit_501c3");
  assertEquals(mapApplicantType("Unrestricted (i.e., open to any type of entity above)"), "unrestricted");
  assertEquals(mapApplicantType("Something new"), "other");
});

Deno.test("grants.gov: individuals do not need SAM.gov; organizations do (§8.9, acceptance #6/#7)", () => {
  assertEquals(federalRegistrations(["individual"]), ["grants_gov", "login_gov"]);
  assertEquals(federalRegistrations(["small_business", "individual"]), ["sam", "uei", "grants_gov", "login_gov"]);
  assertEquals(federalRegistrations([]), ["sam", "uei", "grants_gov", "login_gov"]);
});

Deno.test("grants.gov: listing hits normalize (real search2 response)", () => {
  const hits: GrantsGovHit[] = fixture("grants-gov-search.json").data.oppHits;
  const items = hits.map(normalizeSearchHit).filter((i): i is IngestItem => i !== null);
  assertEquals(items.length, hits.length);
  for (const it of items) {
    assert(String(it.record.official_source_url).startsWith("https://www.grants.gov/search-results-detail/"));
    assertEquals(it.record.provider_type, "federal_agency");
    assert(["open", "forecasted"].includes(String(it.record.source_state)));
    assertEquals((it.record.field_notes as Record<string, string>).application_fee, "not_applicable");
  }
  const forecast = items.find((i) => i.record.source_state === "forecasted")!;
  assertEquals(forecast.record.open_date, undefined, "forecast open date is not presented as an actual open date");
});

Deno.test("grants.gov: synopsis detail normalizes (real PA-27-100 SBIR response)", () => {
  const item = normalizeDetail(fixture("grants-gov-detail-synopsis.json"))!;
  const r = item.record as Record<string, any>;
  assertEquals(item.part, "detail");
  assertEquals(r.opportunity_number, "PA-27-100");
  assertEquals(r.provider_name, "National Institutes of Health", "agency, never the contact person");
  assertEquals(r.source_state, "open");
  assertEquals(r.close_date, "2027-04-05");
  assertEquals(r.close_timezone, "America/New_York");
  assertEquals(r.applicant_types, ["small_business"]);
  assertEquals(r.registrations_required, ["sam", "uei", "grants_gov", "login_gov"]);
  assertEquals(r.category, "grant");
  assertEquals(r.matching_required, false);
  assertEquals(r.contact_email, "SEEDinfo@nih.gov");
  assertEquals(r.amount_max, undefined, "\"none\" ceiling stays unknown");
  assert(String(r.eligibility_text).includes("small business"));
  assert(!String(r.summary).includes("<"), "summary is plain text");
});

Deno.test("grants.gov: forecast detail keeps estimated dates out of the deadline", () => {
  const r = normalizeDetail(fixture("grants-gov-detail-forecast.json"))!.record as Record<string, any>;
  assertEquals(r.source_state, "forecasted");
  assertEquals(r.provider_name, "Office of the Assistant Secretary for Health");
  assertEquals(r.close_date, undefined);
  assertEquals(r.field_notes.deadline, "unknown");
});

Deno.test("federal register: only funding notices become leads", () => {
  const results: FrDocument[] = fixture("federal-register.json").results;
  const items = results.map(normalizeNotice).filter((i): i is IngestItem => i !== null);
  assert(items.length >= 1, "at least one real funding notice in fixture");
  for (const it of items) {
    assert(String(it.record.official_source_url).startsWith("https://www.federalregister.gov/"));
    assertEquals((it.record.field_notes as Record<string, string>).deadline, "unknown");
    assertEquals(it.record.close_date, undefined, "no deadline inferred from prose");
  }
  assert(!isFundingNotice({ title: "Agency Information Collection Activities; Request for Comments" }));
  assert(!isFundingNotice({ title: "30-Day Notice Waiver for Continuum of Care Program (CoC); Notice of Waiver" }));
  assert(isFundingNotice({ title: "FY27 Social Impact Partnerships To Pay for Results Act Notice of Funding Opportunity" }));
});

Deno.test("federal register: identifiers extracted only when labelled", () => {
  assertEquals(extractOpportunityNumber("Funding Opportunity Number: HHS-2027-ACF-OCS-EE-0012."), "HHS-2027-ACF-OCS-EE-0012");
  assertEquals(extractOpportunityNumber("No identifiers here 2027"), null);
  assertEquals(extractAssistanceListings("Assistance Listing Numbers 84.305A and 84.324B"), ["84.305A", "84.324B"]);
  const url = new URL(buildFederalRegisterUrl("2026-11-01"));
  assertEquals(url.searchParams.get("conditions[publication_date][gte]"), "2026-11-01");
  assertEquals(url.searchParams.getAll("conditions[type][]"), ["NOTICE"]);
});

Deno.test("link check: only definitive failures mark a link broken (acceptance #10)", async () => {
  const { classifyLinkResult } = await import("./linkCheck.ts");
  assertEquals(classifyLinkResult(200), true);
  assertEquals(classifyLinkResult(301), true);
  assertEquals(classifyLinkResult(404), false);
  assertEquals(classifyLinkResult(410), false);
  assertEquals(classifyLinkResult(403), null);
  assertEquals(classifyLinkResult(429), null);
  assertEquals(classifyLinkResult(503), null);
  assertEquals(classifyLinkResult(null, "TypeError: dns error: failed to lookup address"), false);
  assertEquals(classifyLinkResult(null, "AbortError: timed out"), null);
});
