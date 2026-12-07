import { forwardRef, type AnchorHTMLAttributes } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isExternalUrl, type Plan } from "@/lib/plans";

type Props = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };

/** Link that opens external checkout pages in a new tab and in-app routes in place. */
export const PlanLink = forwardRef<HTMLAnchorElement, Props>(({ href, children, ...rest }, ref) =>
  isExternalUrl(href)
    ? <a ref={ref} href={href} target="_blank" rel="noopener noreferrer" {...rest}>{children}</a>
    : <Link ref={ref} to={href} {...rest}>{children}</Link>,
);
PlanLink.displayName = "PlanLink";

/** Subscribe button for a plan; disabled with an explanation until checkout is configured. */
export function CheckoutButton({ plan, className, highlighted }: { plan: Plan; className?: string; highlighted?: boolean }) {
  const variant = highlighted ? "default" : "outline";
  const cls = `${className ?? ""} ${highlighted ? "gradient-brand text-primary-foreground transition-opacity hover:opacity-90" : ""}`;
  if (!plan.checkoutUrl) {
    return (
      <Button className={cls} variant={variant} disabled title="Online checkout for this plan is not open yet">
        Checkout opening soon
      </Button>
    );
  }
  return (
    <Button asChild className={cls} variant={variant}>
      <PlanLink href={plan.checkoutUrl}>
        Subscribe to {plan.name} <ArrowUpRight className="ml-1.5 h-4 w-4" />
      </PlanLink>
    </Button>
  );
}
