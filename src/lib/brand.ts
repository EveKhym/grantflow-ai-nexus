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
    "Synara helps individuals, businesses and nonprofit organizations discover, evaluate, prepare and pursue grants, contracts and funding opportunities.",
  /** Public support address — empty until the founder confirms one (FOUNDER_ACTION_CHECKLIST). */
  supportEmail: (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined) ?? "",
} as const;

export const fullTitle = `${BRAND.product} — ${BRAND.productLine}`;
