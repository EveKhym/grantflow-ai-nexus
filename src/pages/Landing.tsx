import { Link, Navigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { useAuth } from "@/contexts/AuthContext";
import { PLANS, ENTERPRISE } from "@/lib/plans";
import { BRAND } from "@/lib/brand";
import { LANDING_MEDIA } from "@/lib/landingMedia";
import { CheckoutButton } from "@/components/PlanLink";
import { BrandLogo } from "@/components/BrandLogo";
import {
  Search, FileLock2, Sparkles, BellRing, Check, ArrowRight, ShieldCheck, Mail, Layers, FileDown,
  Building2, Calculator, ListChecks, Compass, UserRound, Store, HeartHandshake, Briefcase, Landmark, FileInput,
} from "lucide-react";

/** Benefits shown on the navy band: only what the product does today. */
const benefits = [
  { icon: Compass, title: "Personalized recommendations", body: "Opportunities ranked for each organization's profile, location and capabilities, with the reasons spelled out." },
  { icon: Search, title: "Grant and contract discovery", body: "Grants, government contracts and other funding in one search, each linked to the official listing." },
  { icon: ShieldCheck, title: "Eligibility assessment", body: "Applicant type, location, registrations and deadlines checked against the published requirements." },
  { icon: Sparkles, title: "AI-assisted application preparation", body: "Drafts built only from your confirmed profile and the documents you choose. Missing facts are flagged, never invented." },
  { icon: FileLock2, title: "Secure, reusable document vaults", body: "Registrations, financials and certificates stored per organization, with role-based access enforced on the server." },
  { icon: Building2, title: "Business profile intelligence", body: "Start a profile from your website, with suggested industry and NAICS codes for you to confirm." },
  { icon: Calculator, title: "Budget and compliance preparation", body: "Compliance checklists, budgets or pricing, and indirect costs at your own rate." },
  { icon: FileDown, title: "Professional exports and tracking", body: "Word, PDF and ZIP packages, daily briefings, and every application tracked to its outcome." },
];

const steps = [
  { n: "1", title: "Build your profile", body: "Add each organization once, or start from its website. You confirm every fact." },
  { n: "2", title: "Discover and evaluate", body: "See ranked opportunities, which requirements you meet and what is still outstanding." },
  { n: "3", title: "Prepare", body: "Work through the checklist, draft answers with AI and build the budget or pricing." },
  { n: "4", title: "Approve and pursue", body: "Approve the package, submit through the official channel and track the outcome." },
];

/** Funding types and the honest state of their source coverage (see the in-app coverage page for details). */
const coverage = [
  { icon: Landmark, title: "Federal grants", body: "Nationwide federal grant listings from Grants.gov, refreshed automatically.", status: "Available" },
  { icon: Briefcase, title: "State and local contracts", body: "Public solicitations from Washington State's procurement system and selected local agencies. More states are being added.", status: "Available, growing" },
  { icon: Store, title: "State grants", body: "State grant programs, starting with the California Grants Portal.", status: "Available, growing" },
  { icon: Building2, title: "Federal contracts", body: "Federal procurement opportunities through the official SAM.gov API.", status: "Activation pending" },
  { icon: HeartHandshake, title: "Corporate and foundation funding", body: "A curated set of verified corporate and foundation programs, each linked to the funder's own page.", status: "Available, growing" },
  { icon: UserRound, title: "Small business, nonprofit and individual funding", body: "Opportunities filtered by applicant type, so each organization sees what it may apply for.", status: "Available" },
  { icon: FileInput, title: "Your own opportunities", body: "Import any opportunity by link, document, pasted text or forwarded notice. It stays private to your organization.", status: "Available" },
];

const audiences = [
  { icon: UserRound, title: "Individuals and entrepreneurs", body: "Find grants and programs open to individuals and solo founders, and prepare applications without starting from scratch." },
  { icon: Store, title: "Small businesses", body: "Track grants and government contracts, the registrations they need, and the deadlines that matter." },
  { icon: HeartHandshake, title: "Nonprofits", body: "Keep your mission, programs and documents in one place and reuse them across applications." },
  { icon: Briefcase, title: "Grant writers, consultants and agencies", body: "Manage several client organizations, each with its own profile, vault, pipeline and team." },
];

const faqs = [
  { q: "Does SYNARA AI guarantee funding?", a: "No. Funders decide eligibility and awards. SYNARA AI helps you find opportunities, check published requirements and prepare a stronger application." },
  { q: "Where do the opportunities come from?", a: "From official sources such as Grants.gov, state and local procurement systems and funders' own pages, plus anything you import yourself. Each listing links to its official source. Coverage is shown in the app and grows over time; it is not yet nationwide for state and local opportunities, and federal contracts from SAM.gov are being activated." },
  { q: "How does the AI use my documents?", a: "AI drafting uses only your confirmed organization profile and the vault documents you choose for that task. Facts it can't find are marked as missing for you to fill in. Your documents stay private to your organization." },
  { q: "Do you submit applications for me?", a: "No. You review and approve every package, then submit through the funder's official channel. SYNARA AI shows you that channel and tracks the outcome." },
  { q: "Can I manage more than one organization?", a: "Yes. Team Plus includes up to 3 organizations and Agency up to 10, each with its own profile, vault, recommendations and pipeline. For more, contact us about Enterprise." },
  { q: "Can I change or cancel my plan?", a: "Yes. Upgrade, downgrade or cancel at any time from Settings → Subscription. Payments are processed securely by Stripe." },
];

const navLink = "hidden rounded-md px-3 py-2 text-sm font-medium text-navy/80 hover:text-royal md:block";

function Shot({ src, alt, className }: { src?: string; alt: string; className?: string }) {
  if (!src) return null;
  return (
    <figure className={className}>
      <div className="overflow-hidden rounded-xl border border-navy/10 bg-white shadow-[0_30px_60px_-30px_rgba(11,31,58,0.45)]">
        <div className="flex items-center gap-1.5 border-b border-navy/10 bg-sky-50 px-3 py-2">
          <span className="h-2.5 w-2.5 rounded-full bg-navy/15" /><span className="h-2.5 w-2.5 rounded-full bg-navy/15" /><span className="h-2.5 w-2.5 rounded-full bg-champagne/70" />
        </div>
        <img src={src} alt={alt} loading="lazy" decoding="async" className="block h-auto w-full" />
      </div>
      <figcaption className="mt-2 text-center text-xs text-navy/70">Product screen with sample data</figcaption>
    </figure>
  );
}

function Photo({ src, alt, className }: { src?: string; alt: string; className?: string }) {
  if (!src) return null;
  return (
    <img src={src} alt={alt} loading="lazy" decoding="async"
      className={`h-full w-full rounded-2xl object-cover shadow-[0_24px_48px_-28px_rgba(11,31,58,0.5)] ${className ?? ""}`} />
  );
}

export default function Landing() {
  const { user, loading } = useAuth();
  if (!loading && user) return <Navigate to="/dashboard" replace />;
  const m = LANDING_MEDIA;

  return (
    <div className="min-h-screen bg-white text-navy">
      {/* Navigation: white, official logo, navy text, blue call to action */}
      <header className="sticky top-0 z-40 border-b border-navy/10 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-3 sm:px-6">
          <Link to="/" className="shrink-0" aria-label={`${BRAND.product} home`}>
            <BrandLogo tone="light" variant="compact" className="sm:hidden" />
            <BrandLogo tone="light" variant="full" className="hidden sm:inline-flex" />
          </Link>
          <nav className="flex items-center gap-1 sm:gap-2">
            <a href="#how-it-works" className={navLink}>How it works</a>
            <a href="#opportunities" className={navLink}>Opportunities</a>
            <a href="#pricing" className={navLink}>Pricing</a>
            <Button asChild variant="ghost" size="sm" className="text-navy hover:bg-sky hover:text-royal"><Link to="/auth">Sign in</Link></Button>
            <Button asChild size="sm" className="bg-royal text-white shadow-brand hover:bg-azure">
              <a href="#pricing">Get started</a>
            </Button>
          </nav>
        </div>
      </header>

      <main>
        {/* Hero: white-to-sky gradient */}
        <section className="relative overflow-hidden bg-gradient-to-b from-white via-sky-50 to-sky">
          <div aria-hidden className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-azure/10 blur-3xl" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 py-16 sm:px-6 sm:py-24 lg:grid-cols-[1.05fr_1fr]">
            <div className="text-center lg:text-left">
              <span className="inline-flex items-center gap-2 rounded-full border border-champagne/60 bg-white px-3 py-1 text-xs font-medium text-navy/80">
                <Sparkles className="h-3.5 w-3.5 text-champagne-deep" /> Funding intelligence and application preparation
              </span>
              <h1 className="mt-6 font-display text-4xl leading-[1.08] text-navy sm:text-5xl lg:text-[3.6rem]">
                Intelligent Funding.<br />
                <span className="text-royal">Limitless Possibilities.</span>
              </h1>
              <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-navy/75 sm:text-lg lg:mx-0">{BRAND.description}</p>
              <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center lg:justify-start">
                <Button asChild size="lg" className="w-full bg-royal text-white shadow-brand hover:bg-azure sm:w-auto">
                  <a href="#opportunities">Explore opportunities <ArrowRight className="ml-2 h-4 w-4" /></a>
                </Button>
                <Button asChild size="lg" variant="outline" className="w-full border-royal/40 bg-white text-royal hover:bg-sky hover:text-royal sm:w-auto">
                  <a href="#pricing">Get started</a>
                </Button>
                <a href="#how-it-works" className="text-sm font-medium text-navy/70 underline-offset-4 hover:text-royal hover:underline">See how it works</a>
              </div>
              <p className="mt-5 text-xs text-navy/70">Plans from $33/month · Cancel anytime · Grants, contracts and more</p>
            </div>
            <Shot src={m.heroScreenshot} alt="The SYNARA AI application workspace: readiness, compliance checklist and approval for one opportunity" />
          </div>
          <p className="relative mx-auto max-w-3xl px-5 pb-10 text-center text-xs leading-relaxed text-navy/70">
            {BRAND.product} does not guarantee awards or contracts, and funders decide eligibility. Source coverage is listed in the app and grows over time;
            it is not yet nationwide for state and local opportunities.
          </p>
        </section>

        {/* Platform benefits: deep navy, white text, gold icons */}
        <section id="features" className="bg-navy py-20 text-white sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.3em] text-champagne">More than a grant search</p>
              <h2 className="mt-3 font-display text-3xl text-white sm:text-4xl">One platform for the whole funding lifecycle</h2>
              <p className="mx-auto mt-3 max-w-2xl text-white/75">
                From finding the right opportunity to an approved, ready-to-submit application, for every organization you manage.
              </p>
            </div>
            <div className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
              {benefits.map((f) => (
                <div key={f.title}>
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-champagne/40 bg-white/5">
                    <f.icon className="h-5 w-5 text-champagne" />
                  </span>
                  <h3 className="mt-4 text-base font-semibold text-white">{f.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/70">{f.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How it works: white, connected steps */}
        <section id="how-it-works" className="bg-white py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="text-center">
              <h2 className="font-display text-3xl text-navy sm:text-4xl">How {BRAND.product} works</h2>
              <p className="mx-auto mt-3 max-w-2xl text-navy/70">Four steps from a blank profile to a reviewed application.</p>
            </div>
            <ol className="relative mt-14 grid gap-10 md:grid-cols-4 md:gap-6">
              <span aria-hidden className="absolute left-[12.5%] right-[12.5%] top-6 hidden h-px bg-gradient-to-r from-royal/30 via-champagne to-royal/30 md:block" />
              {steps.map((s) => (
                <li key={s.n} className="relative text-center">
                  <span className="relative mx-auto flex h-12 w-12 items-center justify-center rounded-full border-2 border-champagne bg-white font-display text-lg text-royal">{s.n}</span>
                  <h3 className="mt-5 text-base font-semibold text-navy">{s.title}</h3>
                  <p className="mx-auto mt-2 max-w-[16rem] text-sm leading-relaxed text-navy/70">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Funding opportunities: soft sky */}
        <section id="opportunities" className="bg-sky py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="grid items-end gap-6 lg:grid-cols-[1.2fr_1fr]">
              <div>
                <h2 className="font-display text-3xl text-navy sm:text-4xl">Grants, contracts and more, in one place</h2>
                <p className="mt-3 max-w-2xl text-navy/70">
                  Every listing links to its official source, so you apply directly with the funder. Here is what is connected today.
                </p>
              </div>
              <p className="text-sm text-navy/70 lg:text-right">Awards of every size, from small grants to large contracts, where the source publishes them.</p>
            </div>
            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {coverage.map((c) => (
                <Card key={c.title} className="flex flex-col border-royal/10 bg-white p-6 shadow-card">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky"><c.icon className="h-5 w-5 text-royal" /></span>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${c.status === "Activation pending" ? "bg-champagne/20 text-[#6B5225]" : "bg-royal/10 text-royal"}`}>{c.status}</span>
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-navy">{c.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-navy/70">{c.body}</p>
                </Card>
              ))}
              <Card className="flex flex-col justify-center border-0 bg-royal p-6 text-white">
                <h3 className="font-display text-xl text-white">See what fits you</h3>
                <p className="mt-2 text-sm text-white/80">Create your organization profile and get ranked recommendations with eligibility checks.</p>
                <Button asChild className="mt-5 self-start bg-white text-royal hover:bg-sky"><a href="#pricing">Get started <ArrowRight className="ml-2 h-4 w-4" /></a></Button>
              </Card>
            </div>
          </div>
        </section>

        {/* AI-powered application preparation: white with product screens */}
        <section className="bg-white py-20 sm:py-24">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 sm:px-6 lg:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.3em] text-champagne-deep">Application preparation</p>
              <h2 className="mt-3 font-display text-3xl text-navy sm:text-4xl">Prepare stronger applications, faster</h2>
              <p className="mt-4 text-navy/70">
                {BRAND.product} reads the official requirements, builds your checklist and drafts answers from what you have confirmed. You stay in control of every word.
              </p>
              <ul className="mt-6 space-y-3 text-sm text-navy/80">
                {[
                  "Application questions found in the official documents, with word and character limits",
                  "AI drafts that use only your profile and the documents you select, with missing facts flagged",
                  "Compliance matrix, supporting-document checklist, budget and indirect costs",
                  "Your team approves before anything is marked submitted; any later edit withdraws approval",
                  "Word, PDF, Markdown, CSV and ZIP packages; unapproved drafts are clearly marked DRAFT",
                ].map((t) => (
                  <li key={t} className="flex gap-3"><ListChecks className="mt-0.5 h-4 w-4 shrink-0 text-royal" /><span>{t}</span></li>
                ))}
              </ul>
            </div>
            <Shot src={m.prepScreenshot} alt="Proposal questions with word limits and AI drafting in the SYNARA AI workspace" />
          </div>
        </section>

        {/* Who we serve: ivory */}
        <section className="bg-ivory py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="text-center">
              <h2 className="font-display text-3xl text-navy sm:text-4xl">Built for everyone who pursues funding</h2>
              <p className="mx-auto mt-3 max-w-2xl text-navy/70">Not only nonprofits and grant writers: individuals, businesses and the professionals who support them.</p>
            </div>
            {m.photos.length > 0 && (
              <div className="mt-10 grid gap-5 sm:grid-cols-3">
                {m.photos.slice(0, 3).map((p) => <div key={p.src} className="aspect-[4/3]"><Photo src={p.src} alt={p.alt} /></div>)}
              </div>
            )}
            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {audiences.map((a) => (
                <Card key={a.title} className="border-navy/10 bg-white p-6">
                  <a.icon className="h-6 w-6 text-champagne-deep" />
                  <h3 className="mt-4 text-base font-semibold text-navy">{a.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-navy/70">{a.body}</p>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Multi-organization management: royal blue */}
        <section className="bg-gradient-to-br from-royal to-navy py-20 text-white sm:py-24">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 sm:px-6 lg:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.3em] text-champagne">Multi-organization management</p>
              <h2 className="mt-3 font-display text-3xl text-white sm:text-4xl">Every organization, kept separate. All in one account.</h2>
              <p className="mt-4 text-white/80">
                Run your own businesses and nonprofit side by side, or manage clients as an agency. Each organization has its own profile,
                document vault, recommendations, pipeline, team and daily briefing.
              </p>
              <ul className="mt-6 space-y-2 text-sm text-white/85">
                <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 text-champagne" /> Team Plus: up to 3 organizations</li>
                <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 text-champagne" /> Agency: up to 10 organizations</li>
                <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 text-champagne" /> Roles and permissions per organization</li>
              </ul>
            </div>
            <div aria-hidden className="relative mx-auto w-full max-w-md">
              {["Your consulting firm", "Your nonprofit", "A client business"].map((name, i) => (
                <div key={name} className="relative rounded-xl border border-white/15 bg-white/10 p-5 backdrop-blur"
                  style={{ marginLeft: `${i * 8}%`, marginTop: i ? "-0.75rem" : 0, zIndex: 3 - i }}>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 font-semibold text-white"><Layers className="h-4 w-4 text-champagne" /> {name}</span>
                    <span className="rounded-full bg-champagne/20 px-2 py-0.5 text-[11px] text-champagne">Separate</span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-white/80">
                    {["Profile", "Vault", "Pipeline", "Team", "Briefing"].map((t) => <span key={t} className="rounded-md bg-white/10 px-2 py-1">{t}</span>)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="bg-gradient-to-b from-white to-sky-50 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-6">
            <div className="text-center">
              <h2 className="font-display text-3xl text-navy sm:text-4xl">Simple, transparent pricing</h2>
              <p className="mt-3 text-navy/70">Monthly or annual billing (two months free). Change or cancel any time.</p>
            </div>
            <div className="mt-12 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
              {PLANS.map((p, i) => (
                <Card key={p.id}
                  className={`relative flex flex-col p-7 ${p.highlighted ? "border-2 border-royal bg-white shadow-brand xl:-mt-4" : i % 2 ? "border-navy/10 bg-sky-50" : "border-navy/10 bg-white"}`}>
                  {p.highlighted && (
                    <span className="absolute -top-3 left-7 rounded-full bg-champagne px-3 py-1 text-xs font-semibold text-navy">Most popular</span>
                  )}
                  <h3 className="text-lg font-semibold text-navy">{p.name}</h3>
                  <p className="mt-1 text-sm text-navy/70">{p.tagline}</p>
                  <div className="mt-5 flex items-baseline gap-1">
                    <span className="font-display text-4xl text-navy">{p.monthly}</span>
                    <span className="text-sm text-navy/70">/month</span>
                  </div>
                  <p className="mt-1 text-xs text-navy/70">or {p.annual} billed annually</p>
                  <ul className="mt-6 flex-1 space-y-2.5 text-sm">
                    {p.features.map((f) => (
                      <li key={f} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-royal" /><span className="text-navy/75">{f}</span></li>
                    ))}
                  </ul>
                  <CheckoutButton plan={p} highlighted={p.highlighted} className="mt-7" />
                </Card>
              ))}
              <Card className="relative flex flex-col border-navy/10 bg-navy p-7 text-white">
                <h3 className="text-lg font-semibold text-white">{ENTERPRISE.name}</h3>
                <p className="mt-1 text-sm text-white/70">{ENTERPRISE.tagline}</p>
                <div className="mt-5"><span className="font-display text-2xl text-white">{ENTERPRISE.price}</span></div>
                <ul className="mt-6 flex-1 space-y-2.5 text-sm">
                  {ENTERPRISE.features.map((f) => (
                    <li key={f} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-champagne" /><span className="text-white/80">{f}</span></li>
                  ))}
                </ul>
                {BRAND.salesEmail ? (
                  <Button asChild className="mt-7 bg-champagne text-navy hover:bg-champagne-light">
                    <a href={`mailto:${BRAND.salesEmail}?subject=${encodeURIComponent("SYNARA AI Enterprise")}`}><Mail className="mr-2 h-4 w-4" /> Contact us</a>
                  </Button>
                ) : (
                  <p className="mt-7 text-sm text-white/70">Contact details are coming soon.</p>
                )}
              </Card>
            </div>
            <p className="mt-8 text-center text-sm text-navy/70">
              Payments are processed securely by Stripe. Manage your card, invoices and cancellation from Settings → Subscription.
            </p>
          </div>
        </section>

        {/* FAQ: soft blue */}
        <section id="faq" className="bg-sky py-20 sm:py-24">
          <div className="mx-auto max-w-3xl px-5 sm:px-6">
            <h2 className="text-center font-display text-3xl text-navy sm:text-4xl">Frequently asked questions</h2>
            <Accordion type="single" collapsible className="mt-10 rounded-2xl border border-royal/10 bg-white px-6">
              {faqs.map((f, i) => (
                <AccordionItem key={f.q} value={`q${i}`} className={i === faqs.length - 1 ? "border-b-0" : "border-navy/10"}>
                  <AccordionTrigger className="text-left text-navy hover:text-royal hover:no-underline">{f.q}</AccordionTrigger>
                  <AccordionContent className="text-navy/75">{f.a}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </section>

        {/* Final call to action: navy-to-blue with gold */}
        <section className="relative overflow-hidden bg-gradient-to-r from-navy via-navy to-royal py-20">
          <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-champagne to-transparent" />
          <div className="mx-auto max-w-3xl px-5 text-center sm:px-6">
            <h2 className="font-display text-3xl text-white sm:text-4xl">Ready to pursue your next opportunity?</h2>
            <p className="mt-3 text-white/80">Create your account, set up your organization profile and see which opportunities fit.</p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button asChild size="lg" className="bg-champagne text-navy hover:bg-champagne-light">
                <a href="#pricing">Get started <ArrowRight className="ml-2 h-4 w-4" /></a>
              </Button>
              <Button asChild size="lg" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white">
                <a href="#how-it-works">See how it works</a>
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer: deep navy */}
      <footer className="bg-navy-900 text-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:px-6 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
          <div>
            <BrandLogo tone="dark" variant="full" />
            <p className="mt-4 max-w-xs font-display text-sm italic text-white/80">{BRAND.tagline}</p>
            <p className="mt-2 text-xs uppercase tracking-[0.25em] text-champagne">{BRAND.endorsement}</p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">Product</h3>
            <ul className="mt-3 space-y-2 text-sm text-white/70">
              <li><a href="#how-it-works" className="hover:text-white">How it works</a></li>
              <li><a href="#opportunities" className="hover:text-white">Opportunities</a></li>
              <li><a href="#pricing" className="hover:text-white">Pricing</a></li>
              <li><a href="#faq" className="hover:text-white">FAQ</a></li>
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">Account</h3>
            <ul className="mt-3 space-y-2 text-sm text-white/70">
              <li><Link to="/auth" className="hover:text-white">Sign in</Link></li>
              <li><Link to="/auth?mode=signup" className="hover:text-white">Create account</Link></li>
              <li><Link to="/reset-password" className="hover:text-white">Reset password</Link></li>
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">Company</h3>
            <ul className="mt-3 space-y-2 text-sm text-white/70">
              {BRAND.supportEmail && (
                <li><a href={`mailto:${BRAND.supportEmail}`} className="inline-flex items-center gap-2 hover:text-white"><Mail className="h-3.5 w-3.5" /> {BRAND.supportEmail}</a></li>
              )}
              <li><Link to="/privacy" className="hover:text-white">Privacy policy</Link></li>
              <li><Link to="/terms" className="hover:text-white">Terms of service</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 py-6 text-xs text-white/60 sm:flex-row sm:px-6">
            <span>© {new Date().getFullYear()} {BRAND.product} · {BRAND.productLine} · {BRAND.endorsement}</span>
            <div className="flex items-center gap-4">
              <Link to="/privacy" className="hover:text-white">Privacy</Link>
              <Link to="/terms" className="hover:text-white">Terms</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
