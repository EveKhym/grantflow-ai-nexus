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

// Features list only what every plan actually includes today; the numbers are the plan_limits defaults.
export const PLANS: Plan[] = [
  {
    id: "individual",
    name: "Individual",
    monthly: "$29",
    annual: "$290",
    tagline: "For individuals, solo founders and consultants.",
    features: [
      "1 organization profile, up to 2 people",
      "Grant and contract discovery with eligibility checks",
      "Import any opportunity by link, document or text",
      "Application workspace: checklist, questions, budget",
      "30 AI-assisted actions per day",
      "Word, PDF and ZIP application packages",
      "1 GB secure document vault",
      "Daily briefing and deadline alerts",
    ],
  },
  {
    id: "team",
    name: "Team",
    monthly: "$89",
    annual: "$890",
    tagline: "For nonprofits and growing businesses.",
    highlighted: true,
    features: [
      "Up to 3 organization profiles",
      "Up to 10 people per organization",
      "Everything in Individual",
      "Team roles, tasks and approval before submission",
      "80 AI-assisted actions per organization per day",
      "10 GB document vault per organization",
    ],
  },
  {
    id: "agency",
    name: "Agency",
    monthly: "$199",
    annual: "$1,990",
    tagline: "For grant writers and consultants serving several clients.",
    features: [
      "Unlimited organization profiles",
      "Up to 25 people per organization",
      "Everything in Team",
      "200 AI-assisted actions per organization per day",
      "50 GB document vault per organization",
      "One pipeline across all client organizations",
    ],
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
