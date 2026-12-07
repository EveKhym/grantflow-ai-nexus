import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { type Delivery, type Finish, renderBriefingEmail, resendSender, runBriefingEmail } from "./briefingEmail.ts";

const delivery = (over: Partial<Delivery> = {}): Delivery => ({
  id: "d1", briefing_date: "2027-01-15", timezone: "America/Los_Angeles", deliver_at: "2027-01-15T14:00:00Z", attempts: 1,
  email: "lou@example.com", display_name: "Lou <script>",
  briefings: [{
    company_id: "c1", company_name: "Org & Co",
    content: {
      date: "2027-01-15", counts: { go: 1, partner: 2, no_go: 4 },
      ready_to_apply: [{ opportunity_id: "o1", title: "Promotional products RFQQ", provider_name: "University of Washington", close_date: "2027-01-28", tier: "go" }],
      closing_soon: [{ opportunity_id: "o2", title: "Bus schedule printing", close_date: "2027-01-16", tier: "partner" }],
      new: [],
      registration_gaps: [{ label: "SAM.gov entity registration", url: "https://sam.gov/content/entity-registration", matches: 7 },
                          { label: "Sneaky", url: "javascript:alert(1)", matches: 1 }],
      catalog_note: "Some sources have not refreshed on schedule: [\"WA WEBS\"].",
      note: "Recommendations are suggestions based on your profile and published requirements. Funders decide eligibility and awards.",
    },
  }],
  ...over,
});

Deno.test("renders counts, links to the app, official https links only, and escapes names", () => {
  const m = renderBriefingEmail(delivery(), "https://app.example/");
  assertEquals(m.subject, "Your Synara Funding OS briefing for 2027-01-15: 1 ready to apply, 1 closing within 14 days");
  assertStringIncludes(m.html, 'href="https://app.example/discover/o1"');
  assertStringIncludes(m.html, "Org &amp; Co");
  assertStringIncludes(m.html, "Lou &lt;script&gt;");
  assertStringIncludes(m.html, "1 go · 2 partner");
  assert(!m.html.includes("no-go"), "non-pursuable tiers are not counted as opportunities");
  assertStringIncludes(m.html, 'href="https://sam.gov/content/entity-registration"');
  assert(!m.html.includes("javascript:"), "non-https links are never rendered");
  assertStringIncludes(m.text, "due 2027-01-28 · 13 days left");
  assertStringIncludes(m.text, "due tomorrow (2027-01-16)");
  assertStringIncludes(m.html, "have not refreshed on schedule");
  assertStringIncludes(m.html, "Funders decide eligibility and awards");
  assert(!/guarantee/i.test(m.html));
  assertStringIncludes(m.text, "https://app.example/settings");
});

Deno.test("nothing ready: says so instead of inventing", () => {
  const d = delivery();
  d.briefings[0].content.ready_to_apply = [];
  const m = renderBriefingEmail(d, "https://app.example");
  assertStringIncludes(m.text, "Nothing is fully ready to apply yet");
});

Deno.test("worker: sends due, skips stale/no-email, records failures for retry", async () => {
  const finished: Finish[] = [];
  const sent: string[] = [];
  const batch = [
    delivery({ id: "ok" }),
    delivery({ id: "late", deliver_at: "2027-01-14T14:00:00Z" }),
    delivery({ id: "noemail", email: null }),
    delivery({ id: "boom", email: "boom@example.com" }),
    delivery({ id: "empty", briefings: [] }),
  ];
  const out = await runBriefingEmail({
    claim: async () => batch,
    finish: async (f) => { finished.push(f); },
    send: async (m) => { if (m.to.startsWith("boom")) throw new Error("Resend 503: unavailable"); sent.push(m.to); return "msg_1"; },
    now: () => new Date("2027-01-15T14:02:00Z"),
  }, "https://app.example");
  assertEquals(out, { claimed: 5, sent: 1, failed: 1, skipped: 3 });
  assertEquals(sent, ["lou@example.com"]);
  const by = Object.fromEntries(finished.map((f) => [f.id, f]));
  assertEquals(by.ok, { id: "ok", status: "sent", providerId: "msg_1" });
  assertEquals(by.late.status, "skipped");
  assertStringIncludes(by.late.error!, "12 hours late");
  assertEquals(by.noemail.status, "skipped");
  assertEquals(by.boom.status, "failed");
  assertStringIncludes(by.boom.error!, "Resend 503");
  assertEquals(by.empty.status, "skipped");
});

Deno.test("resend sender posts the documented payload and returns the id; errors carry the status", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const ok = resendSender("re_test", "Synara <briefing@mail.example>", (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return new Response(JSON.stringify({ id: "49a3999c" }), { status: 200 });
  }) as unknown as typeof fetch);
  assertEquals(await ok({ to: "a@example.com", subject: "s", html: "<p>h</p>", text: "h" }), "49a3999c");
  assertEquals(seen!.url, "https://api.resend.com/emails");
  assertEquals((seen!.init.headers as Record<string, string>).Authorization, "Bearer re_test");
  assertEquals(JSON.parse(String(seen!.init.body)), { from: "Synara <briefing@mail.example>", to: ["a@example.com"], subject: "s", html: "<p>h</p>", text: "h" });
  const bad = resendSender("re_test", "x@y", (async () => new Response("domain not verified", { status: 403 })) as unknown as typeof fetch);
  let msg = "";
  try { await bad({ to: "a@example.com", subject: "s", html: "h", text: "h" }); } catch (e) { msg = (e as Error).message; }
  assertStringIncludes(msg, "Resend 403");
});
