/**
 * Plan catalog + checkout links.
 *
 * Checkout is hosted by the billing provider (GoHighLevel today; see
 * FOUNDER_ACTION_CHECKLIST A2). Checkout URLs come from build-time env vars so
 * no button ever points at an unowned domain; when a URL is not configured the
 * UI shows "Checkout opening soon" instead of a link.
 *
 *   VITE_CHECKOUT_URL_INDIVIDUAL / _TEAM / _AGENCY  — per-plan checkout pages
 *   VITE_PLANS_URL                                  — optional external plans page
 */
import { safeHttpUrl } from "@/lib/url";

const env = import.meta.env as Record<string, string | undefined>;

export type PlanId = "individual" | "team" | "agency";

export type Plan = {
  id: PlanId;
  name: string;
  monthly: string;
  annual: string;
  tagline: string;
  highlighted?: boolean;
  features: string[];
  /** Hosted checkout page, or null when not configured yet. */
  checkoutUrl: string | null;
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
    checkoutUrl: safeHttpUrl(env.VITE_CHECKOUT_URL_INDIVIDUAL),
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
    checkoutUrl: safeHttpUrl(env.VITE_CHECKOUT_URL_TEAM),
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
    checkoutUrl: safeHttpUrl(env.VITE_CHECKOUT_URL_AGENCY),
  },
];

/** "See all plans" destination: external page if configured, else the in-app /plans page. */
export const PLANS_URL: string = safeHttpUrl(env.VITE_PLANS_URL) ?? "/plans";

export const isExternalUrl = (href: string) => /^https?:\/\//i.test(href);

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
