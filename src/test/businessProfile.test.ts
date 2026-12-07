import { describe, expect, it } from "vitest";
import { BASE_FOUNDER_CONFIRMATIONS, canEditBusinessProfile, founderChecklist, parseBusinessProfile, setFounderConfirmation, type BusinessProfile } from "@/lib/businessProfile";

const emptyProfile = (): BusinessProfile => parseBusinessProfile({ schema_version: 1 })!;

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

  it("marks the profile founder reviewed only when every checklist item is confirmed", () => {
    let profile = emptyProfile();
    for (const item of founderChecklist(profile)) profile = setFounderConfirmation(profile, item, true);
    expect(profile.review_status).toBe("founder_reviewed");
    expect(profile.founder_confirmed_items).toHaveLength(BASE_FOUNDER_CONFIRMATIONS.length);
  });

  it("reopens founder review when any confirmed item is unchecked", () => {
    let profile = emptyProfile();
    for (const item of founderChecklist(profile)) profile = setFounderConfirmation(profile, item, true);
    profile = setFounderConfirmation(profile, BASE_FOUNDER_CONFIRMATIONS[2], false);
    expect(profile.review_status).toBe("needs_founder_review");
    expect(profile.founder_confirmed_items).not.toContain(BASE_FOUNDER_CONFIRMATIONS[2]);
  });

  it("allows only owners and admins to record profile confirmations", () => {
    expect(canEditBusinessProfile("owner")).toBe(true);
    expect(canEditBusinessProfile("admin")).toBe(true);
    expect(canEditBusinessProfile("grant_manager")).toBe(false);
    expect(canEditBusinessProfile("viewer")).toBe(false);
    expect(canEditBusinessProfile(null)).toBe(false);
  });

  it("ignores unknown items and removes stale confirmations", () => {
    let profile = emptyProfile();
    profile = { ...profile, founder_confirmed_items: ["Stale item"] };
    const unchanged = setFounderConfirmation(profile, "Unknown item", true);
    expect(unchanged).toBe(profile);

    profile = setFounderConfirmation(profile, BASE_FOUNDER_CONFIRMATIONS[0], true);
    expect(profile.founder_confirmed_items).toEqual([BASE_FOUNDER_CONFIRMATIONS[0]]);
  });
});
