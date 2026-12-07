import { ExternalLink, Globe, CheckCircle2, AlertTriangle, Code2, Target, ClipboardCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { founderChecklist, parseBusinessProfile, type ClassificationCode } from "@/lib/businessProfile";

const serviceLabels = {
  website_verified: "Website verified",
  founder_provided: "Founder provided",
  planned_unverified: "Planned / unverified",
};

function CodeList({ codes }: { codes: ClassificationCode[] }) {
  return (
    <div className="space-y-3">
      {codes.map((item) => (
        <div key={item.code} className="rounded-md border border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold">{item.code}</span>
            <span className="text-sm font-medium">{item.title}</span>
            {item.conditional && <Badge variant="outline">Conditional</Badge>}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.rationale}</p>
        </div>
      ))}
    </div>
  );
}

export function BusinessProfileReview({ value }: { value: unknown }) {
  const profile = parseBusinessProfile(value);
  if (!profile) return null;

  const checklist = founderChecklist(profile);

  return (
    <Card className="border-hairline">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 font-serif text-xl">
              <ClipboardCheck className="h-5 w-5 text-primary" />Business profile assistant review
            </CardTitle>
            <CardDescription className="mt-1">
              Source-backed draft for matching and founder review. Recommendations are not registrations, certifications, or proof of eligibility.
            </CardDescription>
          </div>
          <Badge variant={profile.review_status === "founder_reviewed" ? "secondary" : "outline"} className="shrink-0">
            {profile.review_status === "founder_reviewed" ? "Founder reviewed" : "Founder confirmation required"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <section className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold"><Globe className="h-4 w-4 text-primary" />Reference sources</h3>
          <div className="grid gap-2 md:grid-cols-2">
            {profile.sources.map((source) => (
              <a key={source.url} href={source.url} target="_blank" rel="noreferrer" className="rounded-md border border-border p-3 transition-colors hover:border-primary/40">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">{source.label}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                  {source.status === "verified" ? <CheckCircle2 className="h-3.5 w-3.5 text-primary" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                  {source.status === "verified" ? "Website content verified" : "Website unavailable at review"}
                </div>
                {source.note && <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{source.note}</p>}
              </a>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Services and verification</h3>
          <div className="grid gap-2 md:grid-cols-2">
            {profile.services.map((service) => (
              <div key={service.name} className="rounded-md bg-muted/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium">{service.name}</span>
                  <Badge variant={service.status === "website_verified" ? "secondary" : "outline"}>{serviceLabels[service.status]}</Badge>
                </div>
                {service.note && <p className="mt-1 text-xs text-muted-foreground">{service.note}</p>}
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold"><Target className="h-4 w-4 text-primary" />Opportunity targets</h3>
          <div className="flex flex-wrap gap-2">
            {profile.opportunity_targets.map((target) => <Badge key={target} variant="secondary">{target}</Badge>)}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Live matching currently covers imported grant opportunities. Procurement codes and keywords are saved for contract sourcing; they are not presented as live contract matches.
          </p>
        </section>

        <Accordion type="single" collapsible className="rounded-md border border-border px-4">
          <AccordionItem value="classifications" className="border-b-0">
            <AccordionTrigger>
              <span className="flex items-center gap-2 text-left"><Code2 className="h-4 w-4 text-primary" />Recommended NAICS and PSC classifications ({profile.naics.length + profile.psc.length})</span>
            </AccordionTrigger>
            <AccordionContent className="space-y-5">
              <div>
                <h4 className="mb-3 text-sm font-semibold"><a href="https://www.census.gov/naics/?year=2022" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-primary">2022 NAICS — U.S. Census Bureau<ExternalLink className="h-3.5 w-3.5" /></a></h4>
                <CodeList codes={profile.naics} />
              </div>
              <div>
                <h4 className="mb-3 text-sm font-semibold"><a href="https://www.acquisition.gov/psc-manual" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-primary">April 2025 PSC — Acquisition.gov / GSA<ExternalLink className="h-3.5 w-3.5" /></a></h4>
                <CodeList codes={profile.psc} />
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">The founder must select one primary NAICS based on actual business activity. Conditional codes apply only if the stated service and delivery model are confirmed.</p>
            </AccordionContent>
          </AccordionItem>
        </Accordion>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Founder confirmation checklist</h3>
          <div className="grid gap-2 md:grid-cols-2">
            {checklist.map((item) => (
              <div key={item} className="flex items-start gap-2 rounded-md border border-dashed border-border p-3 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </section>

        {profile.notes.length > 0 && (
          <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
            {profile.notes.map((note) => <p key={note}>{note}</p>)}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
