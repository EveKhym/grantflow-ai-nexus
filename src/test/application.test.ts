import { describe, expect, it } from "vitest";
import {
  asBudget, budgetByCategory, budgetTotal, ceilingWarning, complianceCsv, packageMarkdown, readiness, sectionsFor, userRequirementId,
  type RequirementItem,
} from "@/lib/application";

const items: RequirementItem[] = [
  { id: "elig:state", text: "Located in Washington", category: "eligibility", mandatory: true, status: "met", origin: "eligibility" },
  { id: "doc:abc", text: "Certificate of insurance", category: "document", mandatory: true, status: "open", origin: "listing" },
  { id: "std:x", text: "Project budget", category: "document", mandatory: false, status: "open", origin: "standard" },
  { id: "sub:deadline", text: "Submit by Feb 12", category: "submission", mandatory: true, status: "blocked", origin: "listing" },
  { id: "src:q", text: "=HYPERLINK(\"x\")", category: "other", mandatory: true, status: "not_applicable", origin: "document_text", quote: "Bidders \"must\" sign, date" },
];

describe("application workspace helpers", () => {
  it("shows contract sections for contracts and grant sections for grants", () => {
    const c = sectionsFor("contract").map((s) => s.key);
    expect(c).toContain("technical_approach");
    expect(c).toContain("capability_statement");
    expect(c).not.toContain("statement_of_need");
    expect(sectionsFor("grant").map((s) => s.key)).toContain("statement_of_need");
    expect(sectionsFor(null).map((s) => s.key)).not.toContain("pricing_narrative");
  });

  it("totals the budget and warns above the stated ceiling", () => {
    const b = asBudget({ lines: [{ category: "personnel", description: "Coordinator", amount: 40000.5 }, { category: "supplies", description: "Kits", amount: 9999.5 }, { category: "personnel", description: "Aide", amount: 10000 }] });
    expect(budgetTotal(b)).toBe(60000);
    expect(budgetByCategory(b)).toEqual([{ category: "personnel", total: 50000.5 }, { category: "supplies", total: 9999.5 }]);
    expect(ceilingWarning(b, 50000)).toMatch(/above the stated maximum/);
    expect(ceilingWarning(b, 60000)).toBeNull();
    expect(ceilingWarning(b, null)).toBeNull();
    expect(asBudget("nonsense")).toEqual({ lines: [] });
  });

  it("counts readiness over mandatory items only", () => {
    const r = readiness(items);
    expect(r.mandatory).toBe(3);
    expect(r.done).toBe(1);
    expect(r.open.map((i) => i.id)).toEqual(["doc:abc"]);
    expect(r.blocked.map((i) => i.id)).toEqual(["sub:deadline"]);
  });

  it("makes user requirement ids the database accepts, without collisions", () => {
    const id = userRequirementId("Signed W-9", []);
    expect(id).toMatch(/^[a-z]+:[A-Za-z0-9_:.-]{1,80}$/);
    const again = userRequirementId("Signed W-9", [{ ...items[0], id }]);
    expect(again).not.toBe(id);
    expect(again).toMatch(/^[a-z]+:[A-Za-z0-9_:.-]{1,80}$/);
  });

  it("exports a compliance CSV that escapes quotes and neutralizes formulas", () => {
    const csv = complianceCsv(items);
    expect(csv.split("\r\n")[0]).toBe("Requirement,Category,Mandatory,Status,Source,Official wording,Notes");
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(`"Bidders ""must"" sign, date"`);
    expect(csv).toContain("Typical item (not stated by the funder)");
  });

  it("marks an unapproved package as a draft and includes only the official route", () => {
    const md = packageMarkdown({
      name: "RFQ EXT-2027-014", funder: "City of Exampleton", organization: "Acme", kind: "contract", deadline: "2027-02-12",
      draft: { technical_approach: "We will do the work.", statement_of_need: "should not appear for contracts" },
      requirements: items, budget: { lines: [{ category: "price", description: "Lot | 1", amount: 1200 }] },
      plan: { method: "email", email: "purchasing@exampleton.example.gov", url: "https://exampleton.example.gov/bids/1" }, generatedAt: "2026-12-07",
    });
    expect(md).toContain("DRAFT — not yet approved");
    expect(md).toContain("## Technical approach");
    expect(md).not.toContain("should not appear");
    expect(md).toContain("Lot \\| 1");
    expect(md).toContain("| **Total** | | **$1,200** | |");
    expect(md).toContain("Submission email (stated in the official source): purchasing@exampleton.example.gov");
    expect(md).toMatch(/No outcome is guaranteed/);
  });
});
