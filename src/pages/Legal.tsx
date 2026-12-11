import { Link } from "react-router-dom";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ThemeToggle";
import { BRAND } from "@/lib/brand";

function LegalShell({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border/70 bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-5 py-3.5 sm:px-6">
          <Link to="/" className="flex items-center gap-2">
            <span className="gradient-brand flex h-8 w-8 items-center justify-center rounded-lg">
              <ShieldCheck className="h-4 w-4 text-primary-foreground" />
            </span>
            <span className="font-display text-lg">{BRAND.product}</span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button asChild variant="outline" size="sm">
              <Link to="/"><ArrowLeft className="mr-2 h-4 w-4" /> Back</Link>
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-14 sm:px-6">
        <h1 className="font-display text-3xl sm:text-4xl">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated {updated}</p>
        <div className="mt-8 space-y-6 text-sm leading-relaxed text-muted-foreground [&_h2]:text-foreground [&_h2]:text-lg">
          {children}
        </div>
        {BRAND.supportEmail && (
          <p className="mt-12 text-sm text-muted-foreground">
            Questions? Email <a className="text-primary hover:underline" href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a>.
          </p>
        )}
      </main>
    </div>
  );
}

export function Privacy() {
  return (
    <LegalShell title="Privacy Policy" updated="August 2026">
      <section><h2>What we collect</h2><p>We collect the account details you provide (name, email), the organization profiles, documents, grants, and tasks you create in the app, and standard technical logs needed to operate the service.</p></section>
      <section><h2>How we use it</h2><p>Your data is used to operate {BRAND.product}: matching grant opportunities to your organization profile, generating proposal drafts, sending deadline reminders, and providing team collaboration features. We do not sell your data.</p></section>
      <section><h2>AI processing</h2><p>Grant text and the organization profile fields you choose to store are sent to our AI provider solely to produce fit scores, summaries, and draft text. Uploaded vault documents are not used to train third-party models.</p></section>
      <section><h2>Storage and access</h2><p>Data is stored on managed cloud infrastructure with row-level security, so records are only accessible to members of the organization they belong to, according to their assigned role.</p></section>
      <section><h2>Your choices</h2><p>You can edit or delete your organizations, documents, and account data at any time from within the app, or request deletion by email.</p></section>
    </LegalShell>
  );
}

export function Terms() {
  return (
    <LegalShell title="Terms of Service" updated="August 2026">
      <section><h2>Using the service</h2><p>{BRAND.product} provides discovery of grants, contracts and other funding opportunities, document storage, AI-assisted application preparation, and application tracking. You are responsible for the accuracy of the information you submit to funders and for complying with each funder's rules.</p></section>
      <section><h2>AI-generated content</h2><p>Drafts and fit scores are assistive only. Every application must be reviewed and approved by an authorized person in your organization before submission. We make no guarantee of funding outcomes.</p></section>
      <section><h2>Accounts and roles</h2><p>You are responsible for the members you invite and the roles you assign. Owners and Admins can manage access and remove members at any time.</p></section>
      <section><h2>Subscriptions</h2><p>Paid plans are billed monthly per organization through our checkout partner. Plans can be cancelled at any time and remain active through the end of the paid period.</p></section>
      <section><h2>Acceptable use</h2><p>Do not upload unlawful content, attempt to bypass access controls, or use the service to submit fraudulent grant applications.</p></section>
    </LegalShell>
  );
}
