import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SubscriptionGate } from "@/components/SubscriptionGate";
import { UpgradeCTA } from "@/components/UpgradeCTA";

const subscription = { active: false, loading: false };
const platformAdmin = { isAdmin: false, loading: false, refresh: vi.fn() };

vi.mock("@/hooks/useSubscription", () => ({
  useSubscription: () => subscription,
}));

vi.mock("@/hooks/usePlatformAdmin", () => ({
  usePlatformAdmin: () => platformAdmin,
}));

vi.mock("@/pages/Subscribe", () => ({
  default: () => <div>Client checkout</div>,
}));

describe("subscription access rules", () => {
  beforeEach(() => {
    subscription.active = false;
    subscription.loading = false;
    platformAdmin.isAdmin = false;
    platformAdmin.loading = false;
  });

  it("allows an internal admin without an active client subscription", () => {
    platformAdmin.isAdmin = true;
    render(<SubscriptionGate><div>Founder workspace</div></SubscriptionGate>);
    expect(screen.getByText("Founder workspace")).toBeInTheDocument();
    expect(screen.queryByText("Client checkout")).not.toBeInTheDocument();
  });

  it("requires an inactive client account to subscribe", () => {
    render(<SubscriptionGate><div>Client workspace</div></SubscriptionGate>);
    expect(screen.getByText("Client checkout")).toBeInTheDocument();
    expect(screen.queryByText("Client workspace")).not.toBeInTheDocument();
  });

  it("does not show upgrade prompts to an internal admin", () => {
    platformAdmin.isAdmin = true;
    const { container } = render(<UpgradeCTA />);
    expect(container).toBeEmptyDOMElement();
  });
});
