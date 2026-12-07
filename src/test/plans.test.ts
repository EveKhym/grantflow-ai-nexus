import { describe, expect, it } from "vitest";
import { PLAN_COMPANY_LIMIT, PLANS, planById } from "@/lib/plans";

// Must stay in sync with app_private.enforce_company_limit (migration 20261207120000).
describe("plan catalogue", () => {
  it("company limits match the database trigger", () => {
    expect(PLAN_COMPANY_LIMIT).toEqual({ individual: 1, team: 3, agency: Infinity });
  });
  it("every plan resolves by id", () => {
    for (const p of PLANS) expect(planById(p.id)).toBe(p);
    expect(planById("none")).toBeUndefined();
  });
});
