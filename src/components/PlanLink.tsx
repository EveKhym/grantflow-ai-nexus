import { forwardRef, useState, type AnchorHTMLAttributes } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { isExternalUrl, type Plan } from "@/lib/plans";
import { useAuth } from "@/contexts/AuthContext";
import { startCheckout, type Interval } from "@/lib/billing";

type Props = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };

/** Link that opens external pages in a new tab and in-app routes in place. */
export const PlanLink = forwardRef<HTMLAnchorElement, Props>(({ href, children, ...rest }, ref) =>
  isExternalUrl(href)
    ? <a ref={ref} href={href} target="_blank" rel="noopener noreferrer" {...rest}>{children}</a>
    : <Link ref={ref} to={href} {...rest}>{children}</Link>,
);
PlanLink.displayName = "PlanLink";

/**
 * Subscribe button for a plan. Signed out: goes to sign-up first. Signed in: opens Stripe Checkout, or switches the plan
 * of an existing subscription (the change takes effect when Stripe confirms it).
 */
export function CheckoutButton({ plan, className, highlighted, interval = "month", current, onChanged }: {
  plan: Plan; className?: string; highlighted?: boolean; interval?: Interval; current?: boolean; onChanged?: () => void;
}) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const variant = highlighted ? "default" : "outline";
  const cls = `${className ?? ""} ${highlighted ? "gradient-brand text-primary-foreground transition-opacity hover:opacity-90" : ""}`;
  if (!user) {
    return (
      <Button asChild className={cls} variant={variant}>
        <Link to={`/auth?plan=${plan.id}&interval=${interval}`}>Start with {plan.name} <ArrowUpRight className="ml-1.5 h-4 w-4" /></Link>
      </Button>
    );
  }
  if (current) return <Button className={cls} variant="outline" disabled>Your current plan</Button>;
  const go = async () => {
    setBusy(true);
    try {
      const r = await startCheckout(plan.id, interval);
      if (r === "changed") { toast.success(`Switching to ${plan.name}. Your access updates as soon as Stripe confirms.`); onChanged?.(); }
      if (r === "unchanged") toast.info("That's already your plan.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Checkout couldn't start");
    } finally { setBusy(false); }
  };
  return (
    <Button className={cls} variant={variant} onClick={go} disabled={busy} data-testid={`checkout-${plan.id}`}>
      {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
      Choose {plan.name} {interval === "year" ? "annual" : "monthly"}
    </Button>
  );
}
