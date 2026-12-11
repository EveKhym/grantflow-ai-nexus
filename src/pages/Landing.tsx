import { Link, Navigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { ThemeToggle } from "@/components/ThemeToggle";
import { tierChip } from "@/lib/statusStyles";
import { PLANS } from "@/lib/plans";
import { BRAND } from "@/lib/brand";
import { CheckoutButton } from "@/components/PlanLink";
import {
  Search, FileLock2, Sparkles, BellRing, Check, ArrowRight,
  ShieldCheck, Mail, Layers, FileInput, FileDown,
} from "lucide-react";

const features = [
  { icon: Search, title: "Grants and contracts in one place", body: "Federal grants from Grants.gov and public contracts from official procurement sources, each linked to the official listing. Coverage is growing source by source." },
  { icon: ShieldCheck, title: "Eligibility you can check", body: "Every opportunity is checked against your organization profile: applicant type, location, registrations and deadlines, with the sentence each rule comes from." },
  { icon: FileInput, title: "Bring your own opportunities", body: "Found a bid or grant elsewhere? Import it by link, document or pasted text. It stays private to your organization." },
  { icon: Sparkles, title: "AI-assisted application answers", body: "Answers are drafted only from your profile and the documents you choose. Missing facts are flagged for you to fill in, never invented." },
  { icon: FileLock2, title: "Secure document vault", body: "Store registrations, financials and certificates with per-role access, enforced on the server." },
  { icon: FileDown, title: "Ready-to-submit packages", body: "Compliance checklist, budget or pricing, Word, PDF and ZIP exports, and the official way to submit. You review and approve before anything is marked submitted." },
  { icon: Layers, title: "Several organizations, one account", body: "Manage your own organizations, or an agency's clients, each with its own profile, team and vault." },
  { icon: BellRing, title: "Daily briefings and deadline alerts", body: "A morning summary of new matches and closing deadlines, at the time you choose." },
];

const steps = [
  { n: "01", title: "Discover", body: "Build your organization profile once. Synara finds grants, contracts and other funding that may fit." },
  { n: "02", title: "Evaluate", body: "See which requirements you meet, which need attention, and the official source for each." },
  { n: "03", title: "Prepare", body: "Work through the checklist, answer the application questions, and build the budget or pricing with AI assistance." },
  { n: "04", title: "Pursue", body: "Approve the package, submit through the official channel, and track every application to its outcome." },
];

export default function Landing() {
  const { user, loading } = useAuth();
  if (!loading && user) return <Navigate to="/dashboard" replace />;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
          <Link to="/" className="flex shrink-0 items-center gap-2">
            <span className="gradient-brand flex h-8 w-8 items-center justify-center rounded-lg">
              <ShieldCheck className="h-4.5 w-4.5 text-primary-foreground" />
            </span>
            <span className="flex flex-col leading-tight">
              <span className="whitespace-nowrap font-display text-lg tracking-tight">{BRAND.product}</span>
              <span className="hidden sm:block text-[10px] uppercase tracking-widest text-muted-foreground">{BRAND.productLine}</span>
            </span>
          </Link>
          <nav className="flex items-center gap-1 sm:gap-2">
            <a href="#how-it-works" className="hidden rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground md:block">How it works</a>
            <a href="#features" className="hidden rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground md:block">Features</a>
            <a href="#pricing" className="hidden rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground sm:block">Pricing</a>
            <ThemeToggle />
            <Button asChild variant="ghost" size="sm"><Link to="/auth">Sign in</Link></Button>
            <Button asChild size="sm" className="gradient-brand text-primary-foreground shadow-brand transition-opacity hover:opacity-90">
              <a href="#pricing">See plans</a>
            </Button>
          </nav>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-5 py-20 text-center sm:px-6 sm:py-28">
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1 text-xs text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            {BRAND.product} · {BRAND.productLine}
          </span>
          <h1 className="font-display mx-auto mt-6 max-w-4xl text-4xl leading-[1.1] sm:text-5xl lg:text-6xl">
            Intelligent Funding.<br />
            <span className="gradient-text-brand">Limitless Possibilities.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base text-muted-foreground sm:text-lg">
            {BRAND.description} One workspace for discovery, eligibility checks, application preparation,
            team review and tracking.
          </p>
          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button asChild size="lg" className="gradient-brand w-full text-primary-foreground shadow-brand transition-opacity hover:opacity-90 sm:w-auto">
              <a href="#pricing">See plans &amp; get started <ArrowRight className="ml-2 h-4 w-4" /></a>
            </Button>
            <Button asChild size="lg" variant="outline" className="w-full sm:w-auto"><a href="#how-it-works">See how it works</a></Button>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">Paid plans from $33/month · Cancel anytime · No free tier</p>

          <p className="mx-auto mt-14 max-w-2xl border-t border-border/70 pt-8 text-xs leading-relaxed text-muted-foreground">
            Synara does not guarantee awards or contracts, and funders decide eligibility. Source coverage is listed in the
            app and grows over time; it is not yet nationwide for state and local opportunities.
          </p>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="border-t border-border/70 bg-card/30 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="text-center">
              <h2 className="font-display text-3xl sm:text-4xl">How {BRAND.shortName} works</h2>
              <p className="mx-auto mt-3 max-w-2xl text-muted-foreground">
                Discover, evaluate, prepare and pursue: four steps from a blank profile to a reviewed application.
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
            <h2 className="font-display text-3xl sm:text-4xl">Built for the whole funding lifecycle</h2>
            <p className="mx-auto mt-3 max-w-2xl text-muted-foreground">
              For individuals, businesses and nonprofit organizations pursuing grants, contracts and other funding.
            </p>
          </div>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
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



        {/* Pricing */}
        <section id="pricing" className="py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="text-center">
              <h2 className="font-display text-3xl sm:text-4xl">Simple, per-organization pricing</h2>
              <p className="mt-3 text-muted-foreground">
                Monthly or annual billing. Your workspace activates as soon as checkout completes, and you can change or cancel your plan any time.
              </p>
            </div>

            <div className="mt-12 grid gap-6 lg:grid-cols-3">
              {PLANS.map((p) => (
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
                    <span className="font-display text-4xl">{p.monthly}</span>
                    <span className="text-sm text-muted-foreground">/month</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">or {p.annual} billed annually</p>
                  <p className="mt-2 text-sm text-muted-foreground">{p.tagline}</p>
                  <ul className="mt-6 flex-1 space-y-3 text-sm">
                    {p.features.map((f) => (
                      <li key={f} className="flex gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                        <span className="text-muted-foreground">{f}</span>
                      </li>
                    ))}
                  </ul>
                  <CheckoutButton plan={p} highlighted={p.highlighted} className="mt-8" />
                </Card>
              ))}
            </div>
            <p className="mt-8 text-center text-sm text-muted-foreground">
              Payments are processed securely by Stripe. Manage your card, invoices and cancellation from Settings → Subscription.
            </p>
          </div>
        </section>

        {/* Final CTA */}
        <section className="border-t border-border/70 bg-card/30 py-20">
          <div className="mx-auto max-w-3xl px-5 text-center sm:px-6">
            <h2 className="font-display text-3xl sm:text-4xl">Ready to pursue your next opportunity?</h2>
            <p className="mt-3 text-muted-foreground">Create your account, set up your organization profile and see which opportunities fit.</p>
            <Button asChild size="lg" className="gradient-brand mt-8 text-primary-foreground shadow-brand transition-opacity hover:opacity-90">
              <a href="#pricing">Choose your plan <ArrowRight className="ml-2 h-4 w-4" /></a>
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
              <span className="font-display text-base">{BRAND.product}</span>
            </div>
            <p className="mt-3 max-w-xs text-sm text-muted-foreground">
              {BRAND.productLine}. {BRAND.tagline} {BRAND.endorsement}.
            </p>
          </div>
          <div>
            <h3 className="font-display text-sm">Product</h3>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li><a href="#how-it-works" className="hover:text-foreground">How it works</a></li>
              <li><a href="#features" className="hover:text-foreground">Features</a></li>
              <li><a href="#pricing" className="hover:text-foreground">Pricing</a></li>
              <li><Link to="/auth?mode=signup" className="hover:text-foreground">Get started</Link></li>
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
              {BRAND.supportEmail && (
                <li>
                  <a href={`mailto:${BRAND.supportEmail}`} className="inline-flex items-center gap-2 hover:text-foreground">
                    <Mail className="h-3.5 w-3.5" /> {BRAND.supportEmail}
                  </a>
                </li>
              )}
              <li><Link to="/privacy" className="hover:text-foreground">Privacy policy</Link></li>
              <li><Link to="/terms" className="hover:text-foreground">Terms of service</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-border/70">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 py-6 text-sm text-muted-foreground sm:flex-row sm:px-6">
            <span>© {new Date().getFullYear()} {BRAND.product} · {BRAND.productLine} · {BRAND.endorsement}</span>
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
