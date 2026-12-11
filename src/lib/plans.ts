/**
 * Plan catalog. Checkout is Stripe (decision A2), started by the billing-checkout edge function; prices live in Stripe
 * under the lookup keys synara_<plan>_<monthly|annual>. The limits shown here are defaults; the enforced values are in
 * the plan_limits table (platform admins edit them).
 *
 *   VITE_PLANS_URL — optional external plans page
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
};

// Final pricing approved by the founder (11 Dec 2026). Annual = 10 x monthly. Features list only what the product does
// today; the numbers are the plan_limits defaults (migration 20261207257000 sets Agency to 10 organizations).
export const PLANS: Plan[] = [
  {
    id: "individual",
    name: "Individual",
    monthly: "$33",
    annual: "$330",
    tagline: "For individuals, entrepreneurs, solo founders and small businesses.",
    features: [
      "1 organization profile",
      "Grant and government contract discovery",
      "Personalized opportunity matching",
      "Eligibility assessment with AI-assisted review",
      "AI grant and proposal drafting",
      "Business profile from your website, with NAICS code help",
      "Secure document vault (1 GB)",
      "Private opportunity imports",
      "Daily personalized funding briefings and deadline alerts",
      "Budget preparation and application tracking",
      "Word, PDF and ZIP application exports",
      "Direct links to official applications",
    ],
  },
  {
    id: "team",
    name: "Team Plus",
    monthly: "$88",
    annual: "$880",
    tagline: "For growing businesses, nonprofits, teams and entrepreneurs managing multiple companies.",
    highlighted: true,
    features: [
      "Up to 3 independent organization profiles",
      "Everything in Individual",
      "Separate document vaults and funding pipelines",
      "Organization-specific recommendations",
      "Team collaboration with roles and permissions (up to 10 people per organization)",
      "Task assignments and collaborative application review",
      "Shared activity log",
      "Automated daily opportunity matching",
      "Higher AI allowance: 80 AI-assisted actions per organization per day",
      "Higher storage: 10 GB per organization",
      "Opportunity email forwarding, once enabled",
    ],
  },
  {
    id: "agency",
    name: "Agency",
    monthly: "$144",
    annual: "$1,440",
    tagline: "For grant writers, consultants, agencies, professional service providers and multi-business entrepreneurs.",
    features: [
      "Up to 10 independent organization profiles",
      "Everything in Team Plus",
      "Multi-client management",
      "Centralized opportunity and application overview",
      "Up to 25 people per organization",
      "200 AI-assisted actions per organization per day",
      "50 GB document vault per organization",
    ],
  },
];

/** Enterprise: custom pricing, sold by conversation; no self-serve checkout and no plan_limits row. */
export const ENTERPRISE = {
  name: "Enterprise",
  price: "Custom pricing",
  tagline: "For larger organizations, networks and programs that need more organizations, people or support.",
  features: [
    "Everything in Agency",
    "For more than 10 organizations or larger teams",
    "Pricing and terms agreed with you",
  ],
} as const;

/** "See all plans" destination: external page if configured, else the in-app /plans page. */
export const PLANS_URL: string = safeHttpUrl(env.VITE_PLANS_URL) ?? "/plans";

export const isExternalUrl = (href: string) => /^https?:\/\//i.test(href);

export const planById = (id?: string | null) => PLANS.find((p) => p.id === id);

/** Company-profile limits per tier — drives the in-app upgrade prompts. */
export const PLAN_COMPANY_LIMIT: Record<PlanId, number> = {
  individual: 1,
  team: 3,
  agency: 10,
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
