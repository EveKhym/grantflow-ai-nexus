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
  // Approved palette: black/charcoal, warm ivory, platinum, champagne gold.
  colors: { bg: "#141414", text: "#F8F5EF", muted: "#B8B4AC", gold: "#C9AB75", platinum: "#E5E4E2", ivory: "#F8F5EF" },
  headingFont: "'Playfair Display',Georgia,serif",
  bodyFont: "Inter,Arial,Helvetica,sans-serif",
} as const;
