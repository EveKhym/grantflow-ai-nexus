import { useEffect, useState } from "react";
import { ExternalLink, Globe, CheckCircle2, AlertTriangle, Code2, Target, ClipboardCheck, Loader2, ShieldCheck, Pencil } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { founderChecklist, parseBusinessProfile, setFounderConfirmation, type BusinessProfile, type ClassificationCode } from "@/lib/businessProfile";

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

export function BusinessProfileReview({
  companyId,
  value,
  niche,
  ein,
  canEdit,
  onEdit,
  onSaved,
}: {
  companyId: string;
  value: unknown;
  niche: string | null;
  ein: string | null;
  canEdit: boolean;
  onEdit: () => void;
  onSaved: () => void;
}) {
  const parsed = parseBusinessProfile(value);
  const [profile, setProfile] = useState<BusinessProfile | null>(parsed);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => { setProfile(parseBusinessProfile(value)); }, [value]);

  if (!profile) return null;

  const checklist = founderChecklist(profile);
  const confirmedCount = checklist.filter((item) => profile.founder_confirmed_items.includes(item)).length;

  const saveConfirmation = async (item: string, confirmed: boolean) => {
    if (!canEdit || saving) return;
    const previous = profile;
    const next = setFounderConfirmation(profile, item, confirmed);
    if (next === previous) return;

    setSaving(item);
    setProfile(next);
    const raw = value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
    const { error } = await supabase
      .from("companies")
      .update({ profile_data: { ...raw, ...next } })
      .eq("id", companyId);

    setSaving(null);
    if (error) {
      setProfile(previous);
      toast.error(error.message);
      return;
    }
    if (next.review_status === "founder_reviewed") toast.success("Business profile marked founder reviewed");
    onSaved();
  };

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
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold">Business profile and registration details</h3>
            {canEdit && <Button type="button" variant="outline" size="sm" onClick={onEdit}><Pencil className="mr-1.5 h-3.5 w-3.5" />Edit details</Button>}
          </div>
          <div className="grid gap-3 rounded-md border border-border p-4 text-sm md:grid-cols-3">
            {[
              ["Legal business name", profile.registration.legal_name],
              ["EIN", ein ?? ""],
              ["State registration", profile.registration.state_registration],
              ["UBI", profile.registration.ubi],
              ["UEI", profile.registration.uei],
              ["CAGE code", profile.registration.cage_code],
              ["SAM.gov status", profile.registration.sam_status],
            ].map(([label, fieldValue]) => (
              <div key={label}>
                <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
                <div className={fieldValue ? "mt-1" : "mt-1 italic text-muted-foreground"}>{fieldValue || "Not provided"}</div>
              </div>
            ))}
          </div>
        </section>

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
          <h3 className="flex items-center gap-2 text-sm font-semibold"><Target className="h-4 w-4 text-primary" />Personalized grant, contract and project recommendations</h3>
          <div className="rounded-md bg-muted/40 p-3 text-sm">
            <span className="font-medium">Grant recommendations:</span> Real imported opportunities are scored against this organization’s profile{niche ? <> and <strong>{niche}</strong> focus</> : ""}. Use automatic matching below to review scores and reasons.
          </div>
          <div className="flex flex-wrap gap-2">
            {profile.opportunity_targets.map((target) => <Badge key={target} variant="secondary">{target}</Badge>)}
          </div>
          {profile.procurement_keywords.length > 0 && (
            <div>
              <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Recommended contract and project searches</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {profile.procurement_keywords.map((keyword) => <Badge key={keyword} variant="outline">{keyword}</Badge>)}
              </div>
            </div>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            Live matching currently covers imported grant opportunities. These procurement codes and search terms are personalized recommendations for future contract sourcing, not live contract matches.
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
          <h3 className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4 text-primary" />Organization eligibility checklist</h3>
          <p className="text-xs leading-relaxed text-muted-foreground">General readiness items personalized to this organization. Every actual grant, contract, or project still requires its own eligibility review.</p>
          <div className="grid gap-2 md:grid-cols-2">
            {profile.eligibility_checklist.map((item) => (
              <div key={item} className="flex items-start gap-2 rounded-md bg-muted/40 p-3 text-sm">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Founder confirmation checklist</h3>
            <span className="text-xs text-muted-foreground">{confirmedCount} of {checklist.length} confirmed</span>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {canEdit
              ? "Check an item only after verifying it. Completing every item marks the profile founder reviewed; unchecking one reopens review."
              : "Only an organization owner or admin can record founder confirmations."}
          </p>
          <div className="grid gap-2 md:grid-cols-2">
            {checklist.map((item) => {
              const checked = profile.founder_confirmed_items.includes(item);
              return (
                <label key={item} className="flex items-start gap-3 rounded-md border border-dashed border-border p-3 text-sm">
                  <Checkbox
                    checked={checked}
                    disabled={!canEdit || saving !== null}
                    onCheckedChange={(state) => void saveConfirmation(item, state === true)}
                    aria-label={`Confirm: ${item}`}
                    className="mt-0.5"
                  />
                  <span className="flex-1">{item}</span>
                  {saving === item && <Loader2 className="mt-0.5 h-4 w-4 animate-spin text-muted-foreground" />}
                </label>
              );
            })}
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
