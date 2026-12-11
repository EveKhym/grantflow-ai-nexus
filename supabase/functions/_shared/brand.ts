// Brand constants for server-side output (emails). Mirrors src/lib/brand.ts.
export const BRAND = {
  product: "SYNARA AI",
  productLine: "Funding & Opportunity OS",
  shortName: "Synara",
  tagline: "Intelligent Funding. Limitless Possibilities.",
  endorsement: "Powered by SynthBridge",
  /** Set SUPPORT_EMAIL once the founder confirms the public support address. */
  supportEmail: Deno.env.get("SUPPORT_EMAIL") ?? null,
  appUrl: (Deno.env.get("APP_URL") ?? "https://grantflow-ai-nexus.lovable.app").replace(/\/+$/, ""),
  emailFrom: Deno.env.get("EMAIL_FROM") ?? "SYNARA AI <onboarding@resend.dev>",
  // Approved palette (final): deep navy, royal blue, sky, champagne gold accents, platinum, white.
  colors: { bg: "#0B1F3A", text: "#FFFFFF", muted: "#C9D6E8", gold: "#C9AB75", royal: "#174A8B", sky: "#E8F2FC", platinum: "#E5E4E2", ivory: "#F8F5EF" },
  headingFont: "'Playfair Display',Georgia,serif",
  bodyFont: "Inter,Arial,Helvetica,sans-serif",
} as const;
