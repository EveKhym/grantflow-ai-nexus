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
  colors: { bg: "#0d0d0d", text: "#f5f2ea", muted: "#b3ada0", gold: "#c9a84c" },
} as const;
