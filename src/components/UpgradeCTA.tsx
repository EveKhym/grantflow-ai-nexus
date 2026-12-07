import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { PLANS_URL, planById } from "@/lib/plans";
import { PlanLink } from "@/components/PlanLink";

type Props = {
  title?: string;
  body?: string;
  /** Optional specific plan to send the user to; otherwise the plans page. */
  suggestPlan?: "individual" | "team" | "agency";
  cta?: string;
  className?: string;
};

/**
 * Upgrade / subscribe prompt. Links to the plan's hosted checkout when one is
 * configured, otherwise to the plans page.
 */
export function UpgradeCTA({
  title = "Need more room to grow?",
  body = "Add more company profiles, team seats, and priority AI throughput.",
  suggestPlan,
  cta,
  className = "",
}: Props) {
  const plan = planById(suggestPlan);
  const href = plan?.checkoutUrl ?? PLANS_URL;
  const label = cta ?? (plan ? `Upgrade to ${plan.name}` : "See plans");

  return (
    <Card className={`flex flex-col items-start justify-between gap-4 border-primary/40 bg-gradient-to-br from-primary/5 to-transparent p-5 sm:flex-row sm:items-center ${className}`}>
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-sm font-medium text-primary">
          <Sparkles className="h-4 w-4" /> {title}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{body}</p>
      </div>
      <Button asChild className="gradient-brand shrink-0 text-primary-foreground transition-opacity hover:opacity-90">
        <PlanLink href={href}>
          {label} <ArrowUpRight className="ml-1.5 h-4 w-4" />
        </PlanLink>
      </Button>
    </Card>
  );
}
