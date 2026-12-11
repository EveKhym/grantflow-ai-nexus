/**
 * Single source of truth for product branding (PROJECT_REQUIREMENTS.md §1).
 * Never hard-code the product name elsewhere in the UI.
 */
export const BRAND = {
  /** Company/product brand. */
  product: "SYNARA AI",
  /** Product line shown under the name. */
  productLine: "Funding & Opportunity OS",
  /** Endorsement line. */
  endorsement: "Powered by SynthBridge",
  /** Short name for tight spaces and in sentences ("your Synara account"). */
  shortName: "Synara",
  tagline: "Intelligent Funding. Limitless Possibilities.",
  /** One-sentence description of what the product does (no coverage or outcome claims). */
  description:
    "Discover relevant grants and government contracts, understand your eligibility, prepare stronger applications and manage funding opportunities across your organizations, all in one intelligent platform.",
  /** Public support address — empty until the founder confirms one (FOUNDER_ACTION_CHECKLIST). */
  supportEmail: (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined) ?? "",
  /** Enterprise enquiries ("Contact us"). Falls back to the support address; hidden until one is configured. */
  salesEmail: ((import.meta.env.VITE_SALES_EMAIL as string | undefined) || (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined)) ?? "",
} as const;

export const fullTitle = `${BRAND.product} — ${BRAND.productLine}`;
