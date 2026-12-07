import { assert, assertEquals } from "jsr:@std/assert@1";
import { AGENCY_TABLES, agencySolicitationType, listAgencyTable, normalizeAgencyRow, parseAgencyTable, parseDue } from "./agencyTables.ts";

const fx = (n: string) => Deno.readTextFileSync(new URL(`./fixtures/${n}.html`, import.meta.url));
const tacoma = AGENCY_TABLES.find((c) => c.slug === "city-of-tacoma-purchasing")!;
const doh = AGENCY_TABLES.find((c) => c.slug === "wa-doh-business-opportunities")!;

Deno.test("Tacoma services (captured live): title from the cell text, the specification PDF as the document, due date and time", () => {
  const { rows, tables } = parseAgencyTable(fx("tacoma-services"), tacoma, tacoma.pages[0].url);
  assertEquals(tables, 1);
  const it = normalizeAgencyRow(rows[0], tacoma, tacoma.pages[0]);
  const r = it.record as Record<string, unknown>;
  assertEquals(it.external_id, "HR26-0250F");
  assertEquals(r.title, "Technology Landscape Assessment (Rebid)");
  assertEquals(r.solicitation_type, "rfp");
  assertEquals([r.close_date, r.close_time, r.close_timezone], ["2026-12-15", "11:00", "America/Los_Angeles"]);
  assertEquals(r.application_url, "https://cms.tacoma.gov/purchasing/formalbids/HR26-0250F_Final.pdf");
  assertEquals(r.official_source_url, tacoma.pages[0].url);
  assertEquals([r.geo_scope, r.geo_cities, r.geo_county_fips, r.provider_type], ["city", ["tacoma"], ["53053"], "local_government"]);
  const ally = normalizeAgencyRow(rows[1], tacoma, tacoma.pages[0]).record as Record<string, unknown>;
  assertEquals([ally.is_rolling, ally.close_date], [true, undefined]);
});

Deno.test("Tacoma supplies and public works: RFB is an invitation for bids; every row has a reference and title", () => {
  for (const [f, i] of [["tacoma-supplies", 1], ["tacoma-public-works", 2]] as const) {
    const { rows } = parseAgencyTable(fx(f), tacoma, tacoma.pages[i].url);
    assert(rows.length >= 5, f);
    for (const row of rows) {
      const r = normalizeAgencyRow(row, tacoma, tacoma.pages[i]).record as Record<string, unknown>;
      assert(String(r.title).length > 5 && r.title !== "Specification", `${f}: ${r.title}`);
      assert(r.close_date || r.is_rolling, `${f}: ${r.title} has no deadline`);
    }
  }
  assertEquals(agencySolicitationType("RFB", "Citywide Fasteners"), "ifb");
});

Deno.test("WA DOH (captured live): sole sources, RFI, 2 p.m. Pacific deadlines, notice PDF", () => {
  const { rows } = parseAgencyTable(fx("wa-doh"), doh, doh.pages[0].url);
  assertEquals(rows.length, 6);
  const items = rows.map((x) => normalizeAgencyRow(x, doh, doh.pages[0]));
  const rfi = items.find((i) => i.external_id === "DOH27-02C")!.record as Record<string, unknown>;
  assertEquals([rfi.solicitation_type, rfi.close_date, rfi.close_time], ["rfi", "2026-11-12", "14:00"]);
  assert(String(rfi.application_url).startsWith("https://doh.wa.gov/sites/default/files/contracts/"));
  assertEquals(items.filter((i) => (i.record as Record<string, unknown>).solicitation_type === "sole_source").length, 5);
  assertEquals((items[0].record as Record<string, unknown>).provider_type, "state_agency");
});

Deno.test("due-date parsing", () => {
  assertEquals(parseDue("10/06/2026 by 2 p.m. PST", null), { date: "2026-10-06", time: "14:00", rolling: false });
  assertEquals(parseDue("1/5/2027", "11 AM"), { date: "2027-01-05", time: "11:00", rolling: false });
  assertEquals(parseDue("12/01/2026", "12:30 PM"), { date: "2026-12-01", time: "12:30", rolling: false });
  assertEquals(parseDue("Continuous", ""), { date: null, time: null, rolling: true });
  assertEquals(parseDue("TBD", null), { date: null, time: null, rolling: false });
});

Deno.test("listing: robots refusal, HTTP errors and a changed layout make the pass incomplete (nothing gets closed)", async () => {
  const pages: Record<string, { status: number; html: string }> = {
    [tacoma.pages[0].url]: { status: 200, html: fx("tacoma-services") },
    [tacoma.pages[1].url]: { status: 403, html: "" },
    [tacoma.pages[2].url]: { status: 200, html: "<html><div>redesigned</div></html>" },
  };
  const res = await listAgencyTable(tacoma, async (u) => pages[u], async () => true);
  assertEquals(res.complete, false);
  assertEquals(res.items.length, 2);
  assertEquals(res.pages.map((p) => Object.keys(p).sort().join(",")), ["page,rows", "page,status", "error,page"]);
  const ok = await listAgencyTable(doh, async () => ({ status: 200, html: fx("wa-doh") }), async () => true);
  assertEquals([ok.complete, ok.items.length], [true, 6]);
  const blocked = await listAgencyTable(doh, async () => ({ status: 200, html: fx("wa-doh") }), async () => false);
  assertEquals([blocked.complete, blocked.items.length], [false, 0]);
});
