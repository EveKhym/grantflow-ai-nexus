import { describe, expect, it } from "vitest";
import { PLAN_COMPANY_LIMIT, PLANS, planById } from "@/lib/plans";

// Must stay in sync with the plan_limits defaults (migrations 20261207252000 and 20261207257000).
describe("plan catalogue", () => {
  it("company limits match the database trigger", () => {
    expect(PLAN_COMPANY_LIMIT).toEqual({ individual: 1, team: 3, agency: 10 });
  });
  it("every plan resolves by id", () => {
    for (const p of PLANS) expect(planById(p.id)).toBe(p);
    expect(planById("none")).toBeUndefined();
  });
  it("shows the approved prices", () => {
    expect(PLANS.map((p) => [p.name, p.monthly, p.annual])).toEqual([
      ["Individual", "$33", "$330"], ["Team Plus", "$88", "$880"], ["Agency", "$144", "$1,440"],
    ]);
    expect(PLANS.filter((p) => p.highlighted).map((p) => p.id)).toEqual(["team"]);
  });
});
