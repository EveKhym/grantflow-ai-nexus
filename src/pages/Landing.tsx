import { Link, Navigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { tierChip } from "@/lib/statusStyles";
import {
  Search, FileLock2, Sparkles, KanbanSquare, Users, BellRing, Check, ArrowRight,
} from "lucide-react";

const features = [
  { icon: Search, title: "Live grant discovery", body: "Daily Grants.gov ingestion with AI-structured funders, deadlines, and award ranges." },
  { icon: Sparkles, title: "AI fit scoring", body: "Every opportunity scored against your real company profile, with a plain-language reason." },
  { icon: FileLock2, title: "Secure document vault", body: "Category-based storage with per-role access levels and document locking." },
  { icon: KanbanSquare, title: "Pipeline tracker", body: "Ten stages from discovery to approval, with an enforced human approval gate before submission." },
  { icon: Users, title: "Roles & team tasks", body: "Owner, Admin, Grant Manager, Writer, Reviewer, Viewer — permissions enforced server-side." },
  { icon: BellRing, title: "Deadline alerts", body: "Automated email reminders at 14, 7, 2, and 0 days for grants and tasks." },
];

const plans = [
  {
    id: "individual",
    name: "Individual",
    price: "$29",
    tagline: "For solo founders and consultants.",
    features: ["1 company profile", "Unlimited grant discovery", "AI fit scoring & match reasons", "AI proposal drafting", "Document vault", "Deadline alerts"],
  },
  {
    id: "team",
    name: "Team",
    price: "$89",
    tagline: "For nonprofits and growing orgs.",
    highlighted: true,
    features: ["Up to 3 company profiles", "Everything in Individual", "Team roles & task assignment", "Approval gate before submission", "Auto-import of strong matches", "Shared activity log"],
  },
  {
    id: "agency",
    name: "Agency",
    price: "$199",
    tagline: "For grant writers managing clients.",
    features: ["Unlimited company profiles", "Everything in Team", "Bulk lead import (CSV/JSON)", "Authenticated leads API", "Priority AI throughput", "Multi-client pipeline view"],
  },
];

export default function Landing() {
  const { user, loading } = useAuth();
  if (!loading && user) return <Navigate to="/dashboard" replace />;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <span className="font-display text-xl tracking-tight text-primary">GrantFlow OS</span>
          <nav className="flex items-center gap-2">
            <a href="#pricing" className="hidden px-3 text-sm text-muted-foreground hover:text-foreground sm:block">Pricing</a>
            <Button asChild variant="ghost" size="sm"><Link to="/auth">Sign in</Link></Button>
            <Button asChild size="sm" className="gradient-gold text-primary-foreground hover:opacity-90">
              <Link to="/auth?mode=signup">Start free</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-6 py-24 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-border/60 px-3 py-1 text-xs text-muted-foreground">
            Live Grants.gov ingestion · AI matching · Human approval gates
          </span>
          <h1 className="font-display mt-6 text-4xl leading-tight sm:text-6xl">
            Find grants. Draft faster.<br />
            <span className="text-primary">Win more funding.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-muted-foreground">
            GrantFlow OS is the operating system for grant teams — discovery, document vault,
            AI drafting, roles, and a pipeline that tracks every application from lead to award.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Button asChild size="lg" className="gradient-gold text-primary-foreground hover:opacity-90">
              <Link to="/auth?mode=signup">Create your account <ArrowRight className="ml-2 h-4 w-4" /></Link>
            </Button>
            <Button asChild size="lg" variant="outline"><a href="#pricing">See pricing</a></Button>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 pb-24">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <Card key={f.title} className="border-border/60 bg-card/60 p-6">
                <f.icon className="h-6 w-6 text-primary" />
                <h3 className="font-display mt-4 text-lg">{f.title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{f.body}</p>
              </Card>
            ))}
          </div>
        </section>

        <section id="pricing" className="border-t border-border/60 bg-card/20 py-24">
          <div className="mx-auto max-w-6xl px-6">
            <div className="text-center">
              <h2 className="font-display text-3xl sm:text-4xl">Simple, per-organization pricing</h2>
              <p className="mt-3 text-muted-foreground">Start free. Upgrade when your pipeline grows.</p>
            </div>
            <div className="mt-12 grid gap-6 lg:grid-cols-3">
              {plans.map((p) => (
                <Card
                  key={p.id}
                  className={`relative flex flex-col p-8 ${p.highlighted ? "border-primary/60 shadow-lg" : "border-border/60"}`}
                >
                  <span className={`self-start rounded-full px-2.5 py-1 text-xs font-medium ${tierChip(p.id)}`}>
                    {p.name}
                  </span>
                  <div className="mt-5 flex items-baseline gap-1">
                    <span className="font-display text-4xl">{p.price}</span>
                    <span className="text-sm text-muted-foreground">/month</span>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">{p.tagline}</p>
                  <ul className="mt-6 flex-1 space-y-3 text-sm">
                    {p.features.map((f) => (
                      <li key={f} className="flex gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                        <span className="text-muted-foreground">{f}</span>
                      </li>
                    ))}
                  </ul>
                  <Button
                    asChild
                    className={`mt-8 ${p.highlighted ? "gradient-gold text-primary-foreground hover:opacity-90" : ""}`}
                    variant={p.highlighted ? "default" : "outline"}
                  >
                    <Link to={`/auth?mode=signup&plan=${p.id}`}>Get started</Link>
                  </Button>
                </Card>
              ))}
            </div>
            <p className="mt-8 text-center text-sm text-muted-foreground">
              Checkout is not enabled yet — creating an account today gives you full access while billing is finalized.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/60 py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 text-sm text-muted-foreground sm:flex-row">
          <span>© {new Date().getFullYear()} GrantFlow OS</span>
          <Link to="/auth" className="hover:text-foreground">Sign in</Link>
        </div>
      </footer>
    </div>
  );
}
