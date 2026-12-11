import { describe, expect, it } from "vitest";
import { safeExternalLink, safeHttpUrl } from "@/lib/url";

describe("safeHttpUrl", () => {
  it("allows http and https", () => {
    expect(safeHttpUrl("https://www.grants.gov/x")).toBe("https://www.grants.gov/x");
    expect(safeHttpUrl(" http://example.org ")).toBe("http://example.org/");
  });
  it("blocks script and data URLs", () => {
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("JaVaScRiPt:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,<script>")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });
  it("treats bare domains as https for external links", () => {
    expect(safeExternalLink("example.org")).toBe("https://example.org/");
    expect(safeExternalLink("javascript:alert(1)")).toBeNull();
  });
});
