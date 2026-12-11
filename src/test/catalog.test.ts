import { describe, expect, it } from "vitest";
import { daysUntil, deadlineText, fieldNoteText, formatAward, geographyText, safeUrl, isConfirmed, applicantLabel } from "@/lib/catalog";

describe("catalog helpers", () => {
  it("formats award ranges without inventing figures", () => {
    expect(formatAward({ amount_min: 500, amount_max: 3000, total_funding: null })).toBe("$500 – $3,000");
    expect(formatAward({ amount_min: null, amount_max: 4000, total_funding: null })).toBe("Up to $4,000");
    expect(formatAward({ amount_min: 10000, amount_max: 10000, total_funding: null })).toBe("$10,000");
    expect(formatAward({ amount_min: null, amount_max: null, total_funding: 2_000_000 })).toBe("$2,000,000 total program funding");
    expect(formatAward({ amount_min: null, amount_max: null, total_funding: null })).toBeNull();
  });

  it("describes deadlines honestly", () => {
    const base = { is_rolling: false, verification_status: "verified_open" as const };
    expect(daysUntil("2026-12-17", "2026-12-07")).toBe(10);
    expect(deadlineText({ ...base, close_date: "2026-12-17" }, "2026-12-07")).toBe("Due Dec 17, 2026 · 10 days left");
    expect(deadlineText({ ...base, close_date: "2026-12-07" }, "2026-12-07")).toMatch(/^Due today/);
    expect(deadlineText({ ...base, close_date: "2026-11-30", verification_status: "expired" }, "2026-12-07")).toBe("Closed Nov 30, 2026");
    // Still open in the provider's time zone: never contradict the status.
    expect(deadlineText({ ...base, close_date: "2026-12-06" }, "2026-12-07")).toBe("Due Dec 6, 2026 · may already be closed");
    expect(deadlineText({ ...base, close_date: "2027-03-01" }, "2026-12-07")).toBe("Due Mar 1, 2027");
    expect(deadlineText({ ...base, close_date: null, is_rolling: true }, "2026-12-07")).toBe("Rolling deadline");
    expect(deadlineText({ close_date: null, is_rolling: false, verification_status: "upcoming" }, "2026-12-07")).toBe("Deadline not announced yet");
    expect(deadlineText({ ...base, close_date: null }, "2026-12-07")).toBe("Deadline not published");
  });

  it("distinguishes unknown from not published and not applicable", () => {
    expect(fieldNoteText(undefined)).toBe("Not yet confirmed");
    expect(fieldNoteText("not_published")).toBe("Not published by the provider");
    expect(fieldNoteText("not_applicable")).toBe("Not applicable");
  });

  it("describes geography", () => {
    expect(geographyText({ geo_scope: "national", geo_states: [] })).toBe("Nationwide");
    expect(geographyText({ geo_scope: "state", geo_states: ["WA"] })).toBe("Washington");
    expect(geographyText({ geo_scope: "city", geo_states: ["WA"], geo_cities: ["seattle"] })).toBe("Seattle, WA");
    expect(geographyText({ geo_scope: "unknown", geo_states: [] })).toBe("Geography not published");
  });

  it("only renders http(s) links", () => {
    expect(safeUrl("https://www.grants.gov/search-results-detail/1")).toBe("https://www.grants.gov/search-results-detail/1");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("not a url")).toBeNull();
    expect(safeUrl(null)).toBeNull();
  });

  it("treats only provider-confirmed statuses as confirmed", () => {
    expect(isConfirmed("verified_open")).toBe(true);
    expect(isConfirmed("rolling")).toBe(true);
    expect(isConfirmed("verification_pending")).toBe(false);
    expect(isConfirmed("unable_to_verify")).toBe(false);
  });

  it("labels applicant types", () => {
    expect(applicantLabel("nonprofit_501c3")).toBe("Nonprofit (501(c)(3))");
    expect(applicantLabel("unrestricted")).toBe("Open to all applicant types");
  });
});
