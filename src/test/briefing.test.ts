import { describe, expect, it } from "vitest";
import { formatInZone, timeChoices, US_TIME_ZONES } from "@/lib/briefing";

describe("briefing schedule helpers", () => {
  it("formats the next delivery in the subscriber's zone across daylight saving", () => {
    expect(formatInZone("2027-01-15T14:00:00Z", "America/Los_Angeles")).toBe("Fri, Jan 15, 6:00 AM PST");
    expect(formatInZone("2027-07-15T13:00:00Z", "America/Los_Angeles")).toBe("Thu, Jul 15, 6:00 AM PDT");
  });
  it("offers 15-minute choices with 12-hour labels", () => {
    const t = timeChoices();
    expect(t).toHaveLength(96);
    expect(t.find((x) => x.value === "06:00")?.label).toBe("6:00 AM");
    expect(t.find((x) => x.value === "00:00")?.label).toBe("12:00 AM");
    expect(t.find((x) => x.value === "13:45")?.label).toBe("1:45 PM");
  });
  it("lists Pacific first (the founder default)", () => {
    expect(US_TIME_ZONES[0].value).toBe("America/Los_Angeles");
  });
});
