/**
 * Single source of truth for product branding (PROJECT_REQUIREMENTS.md §1).
 * Never hard-code the product name elsewhere in the UI.
 */
export const BRAND = {
  /** Company/product brand. */
  product: "SYNARA AI",
  /** Product line name used for the app itself. */
  productLine: "Synara Funding OS",
  /** Endorsement line. */
  endorsement: "powered by SynthBridge",
  /** Short name for tight spaces (sidebar, mobile header). */
  shortName: "Synara",
  tagline: "Funding intelligence for U.S. businesses, nonprofits, startups and grant agencies.",
  /** Public support address — empty until the founder confirms one (FOUNDER_ACTION_CHECKLIST C2). */
  supportEmail: (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined) ?? "",
} as const;

export const fullTitle = `${BRAND.product} — ${BRAND.productLine}`;
