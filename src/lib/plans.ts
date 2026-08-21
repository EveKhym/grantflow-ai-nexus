/**
 * Plan catalog + checkout links.
 *
 * Billing is owned by GoHighLevel: the app never runs Stripe Checkout itself.
 * Every purchase CTA links out to the GHL-hosted funnel/checkout page below.
 *
 * TODO: GHL checkout URL — replace each `checkoutUrl` with the real
 * GoHighLevel-hosted checkout page once the funnel is published.
 */

export type PlanId = "individual" | "team" | "agency";

export type Plan = {
  id: PlanId;
  name: string;
  monthly: string;
  annual: string;
  tagline: string;
  highlighted?: boolean;
  features: string[];
  /** TODO: GHL checkout URL */
  checkoutUrl: string;
};

export const PLANS: Plan[] = [
  {
    id: "individual",
    name: "Individual",
    monthly: "$29",
    annual: "$290",
    tagline: "For solo founders and consultants.",
    features: [
      "1 company profile",
      "Unlimited grant discovery",
      "AI fit scoring & match reasons",
      "AI proposal drafting",
      "Document vault",
      "Deadline alerts",
    ],
    checkoutUrl: "https://checkout.grantflowos.com/individual", // TODO: GHL checkout URL
  },
  {
    id: "team",
    name: "Team",
    monthly: "$89",
    annual: "$890",
    tagline: "For nonprofits and growing orgs.",
    highlighted: true,
    features: [
      "Up to 3 company profiles",
      "Everything in Individual",
      "Team roles & task assignment",
      "Approval gate before submission",
      "Auto-import of strong matches",
      "Shared activity log",
    ],
    checkoutUrl: "https://checkout.grantflowos.com/team", // TODO: GHL checkout URL
  },
  {
    id: "agency",
    name: "Agency",
    monthly: "$199",
    annual: "$1,990",
    tagline: "For grant writers managing multiple clients.",
    features: [
      "Unlimited company profiles",
      "Everything in Team",
      "Bulk lead import (CSV/JSON)",
      "Authenticated leads API",
      "Priority AI throughput",
      "Multi-client pipeline view",
    ],
    checkoutUrl: "https://checkout.grantflowos.com/agency", // TODO: GHL checkout URL
  },
];

/** Generic "see all plans" destination. TODO: GHL checkout URL */
export const PLANS_URL = "https://checkout.grantflowos.com/plans";

export const planById = (id?: string | null) => PLANS.find((p) => p.id === id);

/** Company-profile limits per tier — drives the in-app upgrade prompts. */
export const PLAN_COMPANY_LIMIT: Record<PlanId, number> = {
  individual: 1,
  team: 3,
  agency: Infinity,
};

/** Required grant niche / focus options collected during onboarding. */
export const NICHES = [
  "Healthcare & public health",
  "Home care & aging services",
  "Healthcare workforce development",
  "Workforce development & staffing",
  "Housing & homelessness",
  "Education & youth services",
  "Environmental & climate",
  "Arts & culture",
  "Veterans services",
  "Food security & agriculture",
  "Economic & small business development",
  "Technology & innovation",
  "Disability services",
  "Community development",
  "Other",
];
