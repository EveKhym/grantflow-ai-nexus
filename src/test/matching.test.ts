import { describe, expect, it } from "vitest";
import { isNew, isPursuable, sortMatches, TIER_META, type Tier } from "@/lib/matching";

describe("matching helpers", () => {
  it("orders by tier, then score, then earliest deadline", () => {
    const rows = [
      { id: "a", tier: "long_shot" as Tier, score: 90, close: null },
      { id: "b", tier: "good_possibility" as Tier, score: 40, close: "2027-02-01" },
      { id: "c", tier: "good_possibility" as Tier, score: 40, close: "2027-01-01" },
      { id: "d", tier: "go" as Tier, score: 10, close: null },
      { id: "e", tier: "not_eligible" as Tier, score: 99, close: null },
    ];
    expect(sortMatches(rows, (r) => r.close).map((r) => r.id)).toEqual(["d", "c", "b", "a", "e"]);
  });
  it("every tier has a label and never-pursuable tiers are flagged", () => {
    expect(Object.keys(TIER_META)).toHaveLength(9);
    expect(isPursuable("not_eligible")).toBe(false);
    expect(isPursuable("no_go")).toBe(false);
    expect(isPursuable("subcontract")).toBe(true);
  });
  it("new means recent and untouched", () => {
    const now = Date.parse("2026-12-07T12:00:00Z");
    expect(isNew({ status: "new", first_matched_at: "2026-12-07T05:00:00Z" }, now)).toBe(true);
    expect(isNew({ status: "saved", first_matched_at: "2026-12-07T05:00:00Z" }, now)).toBe(false);
    expect(isNew({ status: "new", first_matched_at: "2026-12-04T05:00:00Z" }, now)).toBe(false);
  });
});

describe("AI review ordering", () => {
  it("reorders only within a tier and never across tiers", () => {
    const rows = [
      { id: "a", tier: "good_possibility" as const, score: 60, ai_adjust: -10 },
      { id: "b", tier: "good_possibility" as const, score: 52, ai_adjust: 10 },
      { id: "c", tier: "high_priority" as const, score: 66, ai_adjust: -10 },
      { id: "d", tier: "long_shot" as const, score: 39, ai_adjust: 99 },
    ];
    expect(sortMatches(rows).map((r) => r.id)).toEqual(["c", "b", "a", "d"]);
  });
});
