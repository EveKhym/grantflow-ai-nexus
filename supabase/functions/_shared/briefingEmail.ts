// Daily briefing email: rendering and the delivery loop. Pure (dependencies injected) so it is unit-tested without
// network or database. The edge function `briefing-email` wires it to Supabase RPCs and Resend.
//
// Rules: only briefings already prepared by the database pipeline are sent (verification → matching → briefing happen in
// app_private.prepare_briefings); nothing is invented here. Links go to the app or to https official pages only.
// A delivery more than 12 hours late is skipped rather than sent stale.

export type BriefingItem = { opportunity_id: string; title: string; provider_name?: string | null; close_date?: string | null; tier?: string };
export type BriefingContent = {
  date: string;
  counts?: Record<string, number> | null;
  new?: BriefingItem[];
  ready_to_apply?: BriefingItem[];
  closing_soon?: BriefingItem[];
  registration_gaps?: { label: string; url?: string | null; matches: number }[];
  catalog_note?: string | null;
  note?: string;
};
export type Delivery = {
  id: string;
  briefing_date: string;
  timezone: string;
  deliver_at: string;
  attempts: number;
  email: string | null;
  display_name: string | null;
  briefings: { company_id: string; company_name: string; content: BriefingContent }[];
};
export type Finish = { id: string; status: "sent" | "failed" | "skipped"; error?: string; providerId?: string };
export type Deps = {
  claim: (limit: number) => Promise<Delivery[]>;
  finish: (f: Finish) => Promise<void>;
  send: (msg: { to: string; subject: string; html: string; text: string }) => Promise<string>; // returns provider message id
  now?: () => Date;
};

const MAX_LATE_MS = 12 * 3600_000;
const TIER_LABEL: Record<string, string> = {
  high_priority: "High priority", good_possibility: "Good possibility", long_shot: "Long shot", not_eligible: "Not eligible",
  go: "Go", prepare: "Prepare", partner: "Partner", subcontract: "Subcontract", no_go: "No-go",
};
const PURSUABLE = ["high_priority", "go", "prepare", "good_possibility", "partner", "subcontract", "long_shot"];

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" }[c]!));
/** Only absolute https URLs are linked (official pages); anything else is shown as text. */
export const httpsUrl = (u: unknown): string | null => {
  if (typeof u !== "string") return null;
  try { const x = new URL(u); return x.protocol === "https:" ? x.toString() : null; } catch { return null; }
};

function daysLeft(close: string | null | undefined, today: string): string {
  if (!close) return "no deadline published";
  const d = Math.round((Date.parse(close) - Date.parse(today)) / 86_400_000);
  return d === 0 ? `due today (${close})` : d === 1 ? `due tomorrow (${close})` : `due ${close} · ${d} days left`;
}

// Approved palette and fonts (kept here, not imported from brand.ts, so this module stays pure: brand.ts reads env).
const STYLE = {
  navy: "#0B1F3A", royal: "#174A8B", sky: "#E8F2FC", gold: "#C9AB75", platinum: "#E5E4E2", white: "#FFFFFF",
  headingFont: "'Playfair Display',Georgia,serif", bodyFont: "Inter,Arial,Helvetica,sans-serif",
  tagline: "Intelligent Funding. Limitless Possibilities.", endorsement: "Powered by SynthBridge",
} as const;

export function renderBriefingEmail(d: Delivery, appUrl: string, product = "SYNARA AI") {
  const app = appUrl.replace(/\/+$/, "");
  const totals = { ready: 0, closing: 0, fresh: 0 };
  for (const b of d.briefings) {
    totals.ready += b.content.ready_to_apply?.length ?? 0;
    totals.closing += b.content.closing_soon?.length ?? 0;
    totals.fresh += b.content.new?.length ?? 0;
  }
  const subject = `Your ${product} briefing for ${d.briefing_date}: ${totals.ready} ready to apply, ${totals.closing} closing within 14 days`;
  const html: string[] = [];
  const text: string[] = [];
  html.push(`<div style="font-family:${STYLE.bodyFont};max-width:640px;margin:0 auto;color:${STYLE.navy};background:${STYLE.white};border:1px solid ${STYLE.sky}">`);
  html.push(`<div style="background:${STYLE.navy};padding:16px 20px;border-bottom:3px solid ${STYLE.gold}"><img src="${esc(app)}/brand/synara-logo-email.png" width="280" alt="${esc(product)} · Funding &amp; Opportunity OS" style="display:block;border:0;max-width:100%;height:auto;color:${STYLE.white};font-family:${STYLE.headingFont};font-size:20px"></div><div style="padding:4px 20px 20px">`);
  html.push(`<h1 style="font-size:20px">Good morning${d.display_name ? `, ${esc(d.display_name)}` : ""}</h1>`);
  html.push(`<p>Your daily briefing for ${esc(d.briefing_date)}: ${totals.ready} ready to apply, ${totals.closing} closing within 14 days, ${totals.fresh} new.</p>`);
  text.push(`Your daily briefing for ${d.briefing_date}: ${totals.ready} ready to apply, ${totals.closing} closing within 14 days, ${totals.fresh} new.`, "");

  const list = (title: string, items: BriefingItem[] | undefined, today: string) => {
    if (!items?.length) return;
    html.push(`<h3 style="font-size:14px;margin:16px 0 6px">${esc(title)}</h3><ul style="padding-left:18px;margin:0">`);
    text.push(`${title}:`);
    for (const i of items.slice(0, 8)) {
      const link = `${app}/discover/${encodeURIComponent(i.opportunity_id)}`;
      const meta = [i.tier ? TIER_LABEL[i.tier] ?? i.tier : null, i.provider_name, daysLeft(i.close_date, today)].filter(Boolean).join(" · ");
      html.push(`<li style="margin:4px 0"><a style="color:${STYLE.royal}" href="${esc(link)}">${esc(i.title)}</a><br><span style="color:#666;font-size:12px">${esc(meta)}</span></li>`);
      text.push(`- ${i.title} (${meta}) ${link}`);
    }
    html.push(`</ul>`);
    text.push("");
  };

  for (const b of d.briefings) {
    const c = b.content;
    html.push(`<h2 style="font-size:17px;border-top:1px solid #ddd;padding-top:14px;margin-top:20px">${esc(b.company_name)}</h2>`);
    text.push(`== ${b.company_name} ==`);
    const counts = Object.entries(c.counts ?? {}).filter(([t]) => PURSUABLE.includes(t))
      .sort(([a], [z]) => PURSUABLE.indexOf(a) - PURSUABLE.indexOf(z)).map(([t, n]) => `${n} ${(TIER_LABEL[t] ?? t).toLowerCase()}`).join(" · ");
    if (counts) { html.push(`<p style="color:#444">${esc(counts)}</p>`); text.push(counts); }
    if (!c.ready_to_apply?.length) {
      const msg = "Nothing is fully ready to apply yet. Clearing the registrations below unlocks your strongest matches.";
      html.push(`<p style="color:#444">${esc(msg)}</p>`); text.push(msg);
    }
    list("Ready to apply", c.ready_to_apply, c.date);
    list("Closing within 14 days", c.closing_soon, c.date);
    list("New since your last briefing", c.new, c.date);
    if (c.registration_gaps?.length) {
      html.push(`<h3 style="font-size:14px;margin:16px 0 6px">Registrations that would unlock the most</h3><ul style="padding-left:18px;margin:0">`);
      text.push("Registrations that would unlock the most:");
      for (const g of c.registration_gaps.slice(0, 5)) {
        const u = httpsUrl(g.url);
        const n = `${g.matches} match${g.matches === 1 ? "" : "es"}`;
        html.push(`<li>${u ? `<a href="${esc(u)}">${esc(g.label)}</a>` : esc(g.label)} <span style="color:#666;font-size:12px">${esc(n)}</span></li>`);
        text.push(`- ${g.label} (${n})${u ? ` ${u}` : ""}`);
      }
      html.push(`</ul>`);
      text.push("");
    }
    if (c.catalog_note) { html.push(`<p style="color:#8a5a00;font-size:12px">${esc(c.catalog_note)}</p>`); text.push(c.catalog_note); }
  }
  const note = d.briefings[0]?.content.note ?? "Recommendations are suggestions based on your profile and published requirements. Funders decide eligibility and awards.";
  html.push(`<p style="font-size:12px;color:#666;margin-top:24px">${esc(note)} Always confirm details on the official listing before applying.</p>`);
  html.push(`<p style="font-size:12px;color:#435469"><a style="color:${STYLE.royal}" href="${esc(app)}/recommendations">Open recommendations</a> · <a style="color:${STYLE.royal}" href="${esc(app)}/settings">Change briefing time or turn off these emails</a></p><p style="font-size:11px;color:#435469">${esc(product)} · ${esc(STYLE.tagline)} · ${esc(STYLE.endorsement)}</p></div></div>`);
  text.push(note, "", `Open recommendations: ${app}/recommendations`, `Change briefing time or turn off these emails: ${app}/settings`);
  return { subject, html: html.join(""), text: text.join("\n") };
}

/** One worker pass: claim due deliveries, send each, record the outcome. Never throws for a single bad delivery. */
export async function runBriefingEmail(deps: Deps, appUrl: string, limit = 50) {
  const now = (deps.now ?? (() => new Date()))();
  const out = { claimed: 0, sent: 0, failed: 0, skipped: 0 };
  const batch = await deps.claim(limit);
  out.claimed = batch.length;
  for (const d of batch) {
    let f: Finish;
    if (!d.email) f = { id: d.id, status: "skipped", error: "No email address on the account" };
    else if (now.getTime() - Date.parse(d.deliver_at) > MAX_LATE_MS) f = { id: d.id, status: "skipped", error: "Not sent: more than 12 hours late; the briefing is in the app" };
    else if (!d.briefings.length) f = { id: d.id, status: "skipped", error: "No briefing content" };
    else {
      try {
        const m = renderBriefingEmail(d, appUrl);
        const providerId = await deps.send({ to: d.email, subject: m.subject, html: m.html, text: m.text });
        f = { id: d.id, status: "sent", providerId };
      } catch (e) {
        f = { id: d.id, status: "failed", error: String((e as Error)?.message ?? e).slice(0, 300) };
      }
    }
    await deps.finish(f);
    out[f.status === "sent" ? "sent" : f.status === "failed" ? "failed" : "skipped"]++;
  }
  return out;
}

/** Resend sender (https://resend.com/docs/api-reference/emails/send-email). Returns the message id. */
export function resendSender(apiKey: string, from: string, fetchFn: typeof fetch = fetch) {
  return async (m: { to: string; subject: string; html: string; text: string }) => {
    const res = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [m.to], subject: m.subject, html: m.html, text: m.text }),
    });
    const body = await res.text();
    if (!res.ok) throw new Error(`Resend ${res.status}: ${body.slice(0, 200)}`);
    try { return String(JSON.parse(body).id ?? ""); } catch { return ""; }
  };
}
