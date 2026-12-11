import { describe, expect, it } from "vitest";
import { acceptSuggestion, emptyProfile, profileReadiness, provenanceOf, splitList, USER_TEXT_URL } from "@/lib/profile";

describe("profile helpers", () => {
  it("splitList trims, drops blanks and case-insensitive duplicates", () => {
    expect(splitList("Seniors, veterans;\n seniors ,, Youth")).toEqual(["Seniors", "veterans", "Youth"]);
  });

  it("readiness asks organizations for codes and registrations, individuals not", () => {
    const org = emptyProfile("c1");
    expect(profileReadiness(org, "organization").score).toBe(0);
    expect(profileReadiness(org, "organization").items.map((i) => i.key)).toContain("registrations");
    const ind = emptyProfile("c2", "individual");
    expect(ind.applicant_types).toEqual(["individual"]);
    const r = profileReadiness(ind, "individual");
    expect(r.items.map((i) => i.key)).not.toContain("naics");
    expect(r.score).toBe(20);
  });

  it("registrations count as known only when a status other than 'not sure' is set", () => {
    const p = { ...emptyProfile("c1"), registrations: { ein: { status: "active" }, state_business_registration: { status: "none" },
      login_gov: { status: "active" }, uei: { status: "in_progress" }, sam: { status: "unknown" } } };
    expect(profileReadiness(p, "organization").items.find((i) => i.key === "registrations")?.done).toBe(false);
    p.registrations = { ...p.registrations, sam: { status: "none" } };
    expect(profileReadiness(p, "organization").items.find((i) => i.key === "registrations")?.done).toBe(true);
  });

  it("accepting a website suggestion records a confirmed, cited provenance", () => {
    const p = acceptSuggestion(emptyProfile("c1"), "focus_areas", "Workforce training",
      { quote: "practical education and corporate training", url: "https://example.org/about" }, "2026-12-07T00:00:00Z");
    expect(p.focus_areas).toEqual(["Workforce training"]);
    expect(provenanceOf(p, "focus_areas")).toEqual({ source: "website", confirmed: true, at: "2026-12-07T00:00:00Z",
      citation: "https://example.org/about", quote: "practical education and corporate training" });
    // duplicates aren't added twice
    expect(acceptSuggestion(p, "focus_areas", "workforce TRAINING", null).focus_areas).toEqual(["Workforce training"]);
  });

  it("services become bullet lines; pasted-text evidence is attributed to the user", () => {
    let p = acceptSuggestion(emptyProfile("c1"), "services_summary", "Mobile specimen collection", { quote: "We provide mobile specimen collection", url: USER_TEXT_URL });
    p = acceptSuggestion(p, "services_summary", "Wellness screenings", null);
    p = acceptSuggestion(p, "services_summary", "mobile specimen collection", null);
    expect(p.services_summary).toBe("• Mobile specimen collection\n• Wellness screenings");
    expect(provenanceOf(p, "services_summary")?.source).toBe("user");
    expect(provenanceOf(p, "services_summary")?.citation).toBeUndefined();
  });
});
