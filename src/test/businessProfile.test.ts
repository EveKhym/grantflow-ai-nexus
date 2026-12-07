import { describe, expect, it } from "vitest";
import { BASE_FOUNDER_CONFIRMATIONS, founderChecklist, parseBusinessProfile } from "@/lib/businessProfile";

describe("business profile review", () => {
  it("requires confirmation for identifiers and unverified capabilities", () => {
    const checklist = founderChecklist(null);
    expect(checklist).toContain("EIN and state registration / UBI");
    expect(checklist).toContain("UEI and CAGE code, or confirmation that none has been assigned");
    expect(checklist).toContain("Current versus planned services, delivery capacity, and fulfillment model");
  });

  it("keeps organization-specific confirmation items without duplicates", () => {
    const profile = parseBusinessProfile({
      schema_version: 1,
      founder_confirmation_required: [BASE_FOUNDER_CONFIRMATIONS[0], "Collection-only versus laboratory-testing scope"],
    });
    const checklist = founderChecklist(profile);
    expect(checklist.filter((item) => item === BASE_FOUNDER_CONFIRMATIONS[0])).toHaveLength(1);
    expect(checklist).toContain("Collection-only versus laboratory-testing scope");
  });

  it("rejects malformed profile data instead of presenting it as verified", () => {
    expect(parseBusinessProfile({ schema_version: 1, services: [{ name: "Screening", status: "verified" }] })?.services).toEqual([]);
    expect(parseBusinessProfile(null)).toBeNull();
  });
});
