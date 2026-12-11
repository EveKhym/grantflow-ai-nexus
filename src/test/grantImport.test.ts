import { describe, expect, it } from "vitest";
import { normalizeGrantImport, parseCsv } from "@/lib/grantImport";

describe("parseCsv", () => {
  it("parses headers, quotes, escaped quotes and CRLF", () => {
    const rows = parseCsv('Name,Funder,Amount\r\n"Rural Health, Phase 2",HRSA,"$50,000"\r\n"Say ""hi""",X,1\r\n');
    expect(rows).toEqual([
      { name: "Rural Health, Phase 2", funder: "HRSA", amount: "$50,000" },
      { name: 'Say "hi"', funder: "X", amount: "1" },
    ]);
  });
  it("returns [] for empty input", () => {
    expect(parseCsv("\n\n")).toEqual([]);
  });
});

describe("normalizeGrantImport", () => {
  it("normalizes amount, US dates and title fallback", () => {
    expect(normalizeGrantImport({ title: "Grant", amount: "$1,250.50", deadline: "03/15/2027" })).toEqual({
      name: "Grant", amount: 1250.5, deadline: "2027-03-15",
    });
  });
  it("drops non-http application URLs", () => {
    expect(normalizeGrantImport({ name: "G", application_url: "javascript:alert(1)" }).application_url).toBeNull();
    expect(normalizeGrantImport({ name: "G", application_url: "https://a.org/apply" }).application_url).toBe("https://a.org/apply");
  });
  it("rejects zero/negative amounts and unparseable dates", () => {
    const r = normalizeGrantImport({ name: "G", amount: "TBD", deadline: "soon" });
    expect(r.amount).toBeNull();
    expect(r.deadline).toBeNull();
  });
});
