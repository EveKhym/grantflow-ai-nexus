import { Link, Navigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { ThemeToggle } from "@/components/ThemeToggle";
import { tierChip } from "@/lib/statusStyles";
import {
  Search, FileLock2, Sparkles, KanbanSquare, Users, BellRing, Check, ArrowRight,
  ShieldCheck, Building2, Mail,
} from "lucide-react";

const features = [
  { icon: Search, title: "Live grant discovery", body: "Daily Grants.gov ingestion with AI-structured funders, deadlines, and award ranges." },
  { icon: Sparkles, title: "AI fit scoring", body: "Every opportunity scored against your real company profile, with a plain-language reason." },
  { icon: FileLock2, title: "Secure document vault", body: "Category-based storage with per-role access levels and document locking." },
  { icon: KanbanSquare, title: "Pipeline tracker", body: "Ten stages from discovery to approval, with an enforced approval gate before submission." },
  { icon: Users, title: "Roles & team tasks", body: "Owner, Admin, Grant Manager, Writer, Reviewer, Viewer — permissions enforced server-side." },
  { icon: BellRing, title: "Deadline alerts", body: "Automated email reminders at 14, 7, 2, and 0 days for grants and tasks." },
];

const steps = [
  { n: "01", title: "Build your profile", body: "Add your organization details, mission, budget, and eligibility once. Upload core documents to the vault." },
  { n: "02", title: "Get matched daily", body: "GrantFlow ingests live federal opportunities, structures them with AI, and scores each one against your profile." },
  { n: "03", title: "Draft and assign", body: "Generate proposal sections with AI, assign writers and reviewers, and track every task with due dates." },
  { n: "04", title: "Review, submit, win", body: "A human approval gate keeps unreviewed applications from going out. Track outcomes through award." },
];

const testimonials = [
  {
    quote:
      "We were checking Grants.gov maybe once a month and missing things. Now the matches come to me with a short reason why they fit our agency, so I can tell in about a minute whether it's worth the paperwork. We submitted two applications last quarter instead of zero.",
    name: "Dana R.",
    role: "Owner",
    org: "home care agency, Ohio",
    detail: "9 caregivers • referred by her billing consultant",
  },
  {
    quote:
      "The vault is what sold my board. Our 501(c)(3) letter, audits, and budget are all in one place with the right people locked out, so when a deadline hits I'm not emailing three people for attachments. The AI draft gets us maybe 60% of the way and I edit from there — which is honestly all I wanted.",
    name: "Marcus T.",
    role: "Executive Director",
    org: "youth services nonprofit",
    detail: "4 staff, 2 volunteers • found us through a peer nonprofit",
  },
  {
    quote:
      "Workforce and apprenticeship funding is our whole growth plan, and I used to track it in a spreadsheet nobody updated. The pipeline plus the review step before anything gets submitted means my recruiter can draft but can't send. That alone was worth switching.",
    name: "Priya N.",
    role: "Managing Partner",
    org: "healthcare staffing firm",
    detail: "Referred by a client's HR director",
  },
];

const stats = [
  { value: "2,000+", label: "Federal opportunities tracked" },
  { value: "Daily", label: "Grants.gov sync" },
  { value: "6", label: "Team roles with granular access" },
  { value: "4", label: "Automated deadline reminders" },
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
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
          <Link to="/" className="flex items-center gap-2">
            <span className="gradient-brand flex h-8 w-8 items-center justify-center rounded-lg">
              <ShieldCheck className="h-4.5 w-4.5 text-primary-foreground" />
            </span>
            <span className="font-display text-lg tracking-tight">GrantFlow OS</span>
          </Link>
          <nav className="flex items-center gap-1 sm:gap-2">
            <a href="#how-it-works" className="hidden rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground md:block">How it works</a>
            <a href="#features" className="hidden rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground md:block">Features</a>
            <a href="#pricing" className="hidden rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground sm:block">Pricing</a>
            <ThemeToggle />
            <Button asChild variant="ghost" size="sm"><Link to="/auth">Sign in</Link></Button>
            <Button asChild size="sm" className="gradient-brand text-primary-foreground shadow-brand transition-opacity hover:opacity-90">
              <Link to="/auth?mode=signup">Get started</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-5 py-20 text-center sm:px-6 sm:py-28">
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1 text-xs text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            Live Grants.gov ingestion · AI matching · Human approval gates
          </span>
          <h1 className="font-display mx-auto mt-6 max-w-4xl text-4xl leading-[1.1] sm:text-5xl lg:text-6xl">
            Find the right grants.<br />
            <span className="gradient-text-brand">Win more funding.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base text-muted-foreground sm:text-lg">
            GrantFlow OS is the operating system for nonprofits, founders, and grant consultants —
            AI-matched discovery, a secure document vault, proposal drafting, team tasks, and a pipeline
            that tracks every application from lead to award.
          </p>
          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button asChild size="lg" className="gradient-brand w-full text-primary-foreground shadow-brand transition-opacity hover:opacity-90 sm:w-auto">
              <Link to="/auth?mode=signup">Start free <ArrowRight className="ml-2 h-4 w-4" /></Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="w-full sm:w-auto"><a href="#how-it-works">See how it works</a></Button>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">No credit card required · Cancel anytime</p>

          <div className="mt-16 grid grid-cols-2 gap-4 border-t border-border/70 pt-10 lg:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label}>
                <div className="font-display text-2xl text-primary sm:text-3xl">{s.value}</div>
                <div className="mt-1 text-xs text-muted-foreground sm:text-sm">{s.label}</div>
              </div>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="border-t border-border/70 bg-card/30 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="text-center">
              <h2 className="font-display text-3xl sm:text-4xl">How GrantFlow works</h2>
              <p className="mx-auto mt-3 max-w-2xl text-muted-foreground">
                Four steps from a blank profile to a submitted, reviewed application.
              </p>
            </div>
            <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {steps.map((s) => (
                <Card key={s.n} className="hover-lift border-border/70 bg-card p-6">
                  <span className="font-display text-sm text-primary">{s.n}</span>
                  <h3 className="font-display mt-3 text-lg">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto max-w-6xl px-5 py-20 sm:px-6 sm:py-24">
          <div className="text-center">
            <h2 className="font-display text-3xl sm:text-4xl">Everything a grant team needs</h2>
            <p className="mx-auto mt-3 max-w-2xl text-muted-foreground">
              Purpose-built for the full lifecycle — not a spreadsheet with extra steps.
            </p>
          </div>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <Card key={f.title} className="hover-lift border-border/70 bg-card p-6">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
                  <f.icon className="h-5 w-5 text-primary" />
                </span>
                <h3 className="font-display mt-4 text-lg">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
              </Card>
            ))}
          </div>
        </section>

        {/* Social proof */}
        <section className="border-y border-border/70 bg-card/30 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="text-center">
              <h2 className="font-display text-3xl sm:text-4xl">What early customers say</h2>
              <p className="mx-auto mt-3 max-w-2xl text-muted-foreground">
                A handful of small teams — home care, nonprofit, and staffing — have been running their
                grant work in GrantFlow. Most of them found us through a referral from another operator.
              </p>
            </div>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {testimonials.map((t) => (
                <Card key={t.name} className="flex flex-col border-border/80 bg-card/60 p-6 text-left">
                  <Building2 className="h-5 w-5 text-muted-foreground" />
                  <blockquote className="mt-4 flex-1 text-sm leading-relaxed text-foreground/90">
                    “{t.quote}”
                  </blockquote>
                  <div className="mt-6 border-t border-border/70 pt-4">
                    <p className="text-sm font-medium">{t.name}</p>
                    <p className="text-xs text-muted-foreground">{t.role}, {t.org}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{t.detail}</p>
                  </div>
                </Card>
              ))}
            </div>
            <p className="mt-8 text-center text-xs text-muted-foreground">
              Quotes shared with permission from customers in our early-access group. Some organization
              names are shortened at their request.
            </p>
          </div>
        </section>


        {/* Pricing */}
        <section id="pricing" className="py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="text-center">
              <h2 className="font-display text-3xl sm:text-4xl">Simple, per-organization pricing</h2>
              <p className="mt-3 text-muted-foreground">Start with a free workspace. Upgrade when your pipeline grows.</p>
            </div>

            <Card className="mx-auto mt-10 flex max-w-3xl flex-col items-start justify-between gap-4 border-border/70 bg-card p-6 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full border px-2.5 py-1 text-xs font-medium chip-muted">Free</span>
                  <span className="font-display text-lg">Starter workspace</span>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">
                  1 company profile, grant discovery, and the document vault — free while you evaluate. No card required.
                </p>
              </div>
              <Button asChild variant="outline" className="w-full sm:w-auto">
                <Link to="/auth?mode=signup&plan=free">Create free account</Link>
              </Button>
            </Card>

            <div className="mt-8 grid gap-6 lg:grid-cols-3">
              {plans.map((p) => (
                <Card
                  key={p.id}
                  className={`hover-lift relative flex flex-col p-8 ${p.highlighted ? "border-primary shadow-brand lg:-mt-4" : "border-border/70"}`}
                >
                  {p.highlighted && (
                    <span className="gradient-brand absolute -top-3 left-8 rounded-full px-3 py-1 text-xs font-semibold text-primary-foreground">
                      Most popular
                    </span>
                  )}
                  <span className={`self-start rounded-full border px-2.5 py-1 text-xs font-medium ${tierChip(p.id)}`}>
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
                    className={`mt-8 ${p.highlighted ? "gradient-brand text-primary-foreground transition-opacity hover:opacity-90" : ""}`}
                    variant={p.highlighted ? "default" : "outline"}
                  >
                    <Link to={`/auth?mode=signup&plan=${p.id}`}>Choose {p.name}</Link>
                  </Button>
                </Card>
              ))}
            </div>
            <p className="mt-8 text-center text-sm text-muted-foreground">
              Billing is handled through our checkout partner. Create your account today and you'll get full access while
              your subscription is activated.
            </p>
          </div>
        </section>

        {/* Final CTA */}
        <section className="border-t border-border/70 bg-card/30 py-20">
          <div className="mx-auto max-w-3xl px-5 text-center sm:px-6">
            <h2 className="font-display text-3xl sm:text-4xl">Ready to build a real grant pipeline?</h2>
            <p className="mt-3 text-muted-foreground">Set up your organization profile in minutes and start getting matched.</p>
            <Button asChild size="lg" className="gradient-brand mt-8 text-primary-foreground shadow-brand transition-opacity hover:opacity-90">
              <Link to="/auth?mode=signup">Get started free <ArrowRight className="ml-2 h-4 w-4" /></Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/70 bg-background">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:px-6 md:grid-cols-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="gradient-brand flex h-8 w-8 items-center justify-center rounded-lg">
                <ShieldCheck className="h-4 w-4 text-primary-foreground" />
              </span>
              <span className="font-display text-base">GrantFlow OS</span>
            </div>
            <p className="mt-3 max-w-xs text-sm text-muted-foreground">
              Grant discovery, drafting, and pipeline management for nonprofits, founders, and consultants.
            </p>
          </div>
          <div>
            <h3 className="font-display text-sm">Product</h3>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li><a href="#how-it-works" className="hover:text-foreground">How it works</a></li>
              <li><a href="#features" className="hover:text-foreground">Features</a></li>
              <li><a href="#pricing" className="hover:text-foreground">Pricing</a></li>
              <li><Link to="/auth?mode=signup" className="hover:text-foreground">Start free</Link></li>
            </ul>
          </div>
          <div>
            <h3 className="font-display text-sm">Account</h3>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li><Link to="/auth" className="hover:text-foreground">Sign in</Link></li>
              <li><Link to="/auth?mode=signup" className="hover:text-foreground">Create account</Link></li>
              <li><Link to="/reset-password" className="hover:text-foreground">Reset password</Link></li>
            </ul>
          </div>
          <div>
            <h3 className="font-display text-sm">Company</h3>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>
                <a href="mailto:support@grantflowos.com" className="inline-flex items-center gap-2 hover:text-foreground">
                  <Mail className="h-3.5 w-3.5" /> support@grantflowos.com
                </a>
              </li>
              <li><Link to="/privacy" className="hover:text-foreground">Privacy policy</Link></li>
              <li><Link to="/terms" className="hover:text-foreground">Terms of service</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-border/70">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 py-6 text-sm text-muted-foreground sm:flex-row sm:px-6">
            <span>© {new Date().getFullYear()} GrantFlow OS. All rights reserved.</span>
            <div className="flex items-center gap-4">
              <Link to="/privacy" className="hover:text-foreground">Privacy</Link>
              <Link to="/terms" className="hover:text-foreground">Terms</Link>
              <ThemeToggle />
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
