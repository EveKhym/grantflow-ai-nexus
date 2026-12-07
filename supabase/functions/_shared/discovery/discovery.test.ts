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

Deno.test("california: real portal rows normalize (state source)", async () => {
  const { normalizeCaRow, parseCaAmounts, mapCaApplicantTypes, parseCaContact } = await import("./caGrantsPortal.ts");
  const { parseCsv } = await import("./util.ts");
  const rows = parseCsv(Deno.readTextFileSync(new URL("./fixtures/ca-grants-portal.csv", import.meta.url)));
  assertEquals(rows.length, 7);
  const items = rows.map(normalizeCaRow).filter((i): i is IngestItem => i !== null);
  assertEquals(items.length, 7);
  for (const it of items) {
    assertEquals(it.record.geo_states, ["CA"]);
    assertEquals(it.record.provider_type, "state_agency");
  }
  const ongoing = items.find((i) => i.record.is_rolling === true);
  assert(ongoing && ongoing.record.close_date === undefined, "Ongoing → rolling, no invented deadline");
  const business = items.find((i) => (i.record.applicant_types as string[]).includes("small_business"));
  assert(business, "business-eligible state grant present");
  assert(items.some((i) => i.record.source_state === "forecasted"));
  assert(items.some((i) => i.record.source_state === "closed"));
  const dated = items.find((i) => typeof i.record.close_date === "string")!;
  assertEquals(dated.record.close_timezone, "America/Los_Angeles");
  assertEquals(parseCaAmounts("Between $1.00 and $2,040,000.00"), { min: null, max: 2040000 });
  assertEquals(parseCaAmounts("Between $10,000.00 and $300,000.00"), { min: 10000, max: 300000 });
  assertEquals(parseCaAmounts("Dependant on number of submissions received"), { min: null, max: null });
  assertEquals(mapCaApplicantTypes("Individual; Tribal Government"), ["individual", "tribal_government"]);
  assertEquals(parseCaContact("name: SCDD Grants; email: grants@scdd.ca.gov; tel: 1-916-251-4482;"),
    { name: "SCDD Grants", email: "grants@scdd.ca.gov", phone: "1-916-251-4482" });
});

Deno.test("csv: quoted fields with commas, quotes and newlines", async () => {
  const { parseCsv } = await import("./util.ts");
  assertEquals(parseCsv('﻿a,b\r\n"x, y","He said ""hi""\nnext"\n'), [{ a: "x, y", b: 'He said "hi"\nnext' }]);
});

Deno.test("robots.txt: longest match wins; data.ca.gov /api/ is disallowed", async () => {
  const { isPathAllowed } = await import("./robots.ts");
  const ca = "User-agent: *\nDisallow: /search?\nDisallow: /api/\nDisallow: /datastore/";
  assert(!isPathAllowed(ca, "/api/3/action/datastore_search"));
  assert(isPathAllowed(ca, "/dataset/e1b1/resource/111c/download/california-grants-portal-data.csv"));
  assert(isPathAllowed("User-agent: *\nDisallow:", "/anything"));
  assert(!isPathAllowed("User-agent: *\nDisallow: /\nAllow: /grants", "/other"));
  assert(isPathAllowed("User-agent: *\nDisallow: /\nAllow: /grants", "/grants/x"));
  assert(!isPathAllowed("User-agent: SynaraFundingOS\nDisallow: /\n\nUser-agent: *\nDisallow:", "/x"), "agent-specific group applies");
});

Deno.test("curated: confirmed only when every marker is on the live official page", async () => {
  const { CURATED_PROGRAMS, evaluateCuratedProgram } = await import("./curated.ts");
  const amber = CURATED_PROGRAMS.find((p) => p.slug === "womensnet-amber-grant-monthly")!;
  const pages: Record<string, string> = {
    "https://ambergrantsforwomen.com/grant-rules/": "Open to women whose business is at least 50% women-owned ... The $15 application fee is non-refundable, regardless of outcome.",
    "https://ambergrantsforwomen.com/get-an-amber-grant/": "Hurry! The application cutoff for the next $15,000 Amber Grant is December 31, 2026 View",
  };
  const ok = evaluateCuratedProgram(amber, pages);
  assertEquals(ok.failures, []);
  assertEquals(ok.record.close_date, "2026-12-31");
  assertEquals(ok.record.open_date, "2026-12-01");
  assertEquals(ok.record.application_fee, 15, "#13 legitimate disclosed fee");
  const changed = evaluateCuratedProgram(amber, { ...pages, "https://ambergrantsforwomen.com/grant-rules/": "New rules: $25 fee" });
  assert(!changed.ok && changed.failures.length === 2);
  const noDeadline = evaluateCuratedProgram(amber, { ...pages, "https://ambergrantsforwomen.com/get-an-amber-grant/": "$15,000 Amber Grant coming soon" });
  assert(!noDeadline.ok);
  assertEquals(noDeadline.record.close_date, undefined, "no deadline published when the page no longer states one");
  const fca = CURATED_PROGRAMS.find((p) => p.slug === "fca-emergency-grants")!;
  assertEquals(fca.record.applicant_types, ["individual", "artist"]);
  assertEquals((fca.record.field_notes as Record<string, string>).registrations, "not_applicable", "#7/#8 no federal registration");
  for (const p of CURATED_PROGRAMS) {
    assert(p.markers.length >= 2, `${p.slug} has markers`);
    assert(String(p.record.official_source_url).startsWith("https://"), `${p.slug} official URL`);
  }
});
