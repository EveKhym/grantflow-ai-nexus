import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanies } from "@/contexts/CompanyContext";
import { EligibilityPanel } from "@/components/EligibilityPanel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ArrowLeft, ExternalLink, Flag, Info, Loader2, Plus, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  PROVIDER_TYPE_LABEL, REGISTRATION_LABEL, REPORT_REASONS, SET_ASIDE_LABEL, SOLICITATION_LABEL, STATUS_META,
  applicantLabel, categoryLabel, completenessFieldLabel, deadlineText, fieldNoteText, formatAward, formatUsd, geographyText,
  isConfirmed, safeUrl, todayIso,
  type FieldNote, type Opportunity, type OpportunityDetail as Detail,
} from "@/lib/catalog";

const FLAG_TEXT: Record<string, string> = {
  suspicious_provider: "The provider couldn't be verified.",
  government_impersonation: "Claims to be a government agency but isn't hosted on an official government website.",
  guaranteed_award: "Promises a guaranteed award. Legitimate funders don't guarantee awards.",
  banking_credentials_request: "Asks for bank login details. Never share banking credentials to apply for funding.",
  suspicious_fee: "Charges a fee where none is expected (federal grants never charge application fees).",
  unverified_payment_request: "Asks for payment that couldn't be verified.",
  broken_link: "The official link didn't work at the last check.",
  inconsistent_deadline: "Dates in this listing don't agree with each other.",
  recycled_expired_listing: "Looks like an expired listing re-posted with new dates.",
  disclosed_application_fee: "The provider discloses an application fee.",
};

const fmtDate = (d: string | null) =>
  d ? new Date(d.length === 10 ? `${d}T00:00:00Z` : d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: d.length === 10 ? "UTC" : undefined }) : null;

function Field({ label, value, note }: { label: string; value: ReactNode; note?: FieldNote }) {
  const empty = value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 py-2 border-b border-border/50 last:border-0">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="sm:col-span-2 text-sm whitespace-pre-line break-words">
        {empty ? <span className="text-muted-foreground italic">{fieldNoteText(note)}</span> : value}
      </dd>
    </div>
  );
}

function List({ items }: { items: string[] }) {
  return <ul className="list-disc pl-5 space-y-0.5">{items.map((i) => <li key={i}>{i}</li>)}</ul>;
}

export default function OpportunityDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { companies, activeCompany } = useCompanies();
  const [reportOpen, setReportOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);

  const q = useQuery({
    queryKey: ["get_funding_opportunity", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_funding_opportunity", { _id: id! });
      if (error) throw error;
      return (data as unknown as Detail | null) ?? null;
    },
  });

  if (q.isLoading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  if (q.isError) return <Alert variant="destructive" className="max-w-2xl"><AlertDescription>Couldn't load this opportunity: {(q.error as Error).message}</AlertDescription></Alert>;
  if (!q.data) {
    return (
      <Card className="max-w-lg mx-auto mt-12"><CardContent className="p-8 text-center space-y-3">
        <p>This opportunity isn't in the catalog.</p>
        <Button asChild variant="outline"><Link to="/discover">Back to Discover</Link></Button>
      </CardContent></Card>
    );
  }

  const { opportunity: o, flags, sources, checks, my_open_reports } = q.data;
  const notes = o.field_notes ?? {};
  const status = STATUS_META[o.verification_status];
  const today = todayIso();
  const officialUrl = safeUrl(o.official_source_url);
  const applyUrl = safeUrl(o.application_url);
  const warnings = flags.filter((f) => f.severity !== "info");
  const infoFlags = flags.filter((f) => f.severity === "info");
  const confirmed = isConfirmed(o.verification_status);
  const award = formatAward(o);

  return (
    <div className="space-y-6 max-w-5xl">
      <Button variant="ghost" size="sm" onClick={() => navigate(-1)} className="-ml-2"><ArrowLeft className="h-4 w-4 mr-1" />Back</Button>

      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-serif text-3xl font-semibold leading-tight">{o.title}</h1>
            <p className="text-muted-foreground mt-1">
              {o.provider_name ?? "Provider not published"}
              {o.provider_type !== "unknown" && ` · ${PROVIDER_TYPE_LABEL[o.provider_type] ?? o.provider_type}`}
              {o.opportunity_number && ` · ${o.opportunity_number}`}
            </p>
          </div>
          <Badge variant="outline" className={`${status.chip} text-sm`}>{status.label}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">{o.status_reason ?? status.help}</p>
        <div className="flex flex-wrap gap-2">
          {officialUrl && (
            <Button asChild className="gradient-brand text-primary-foreground hover:opacity-90">
              <a href={officialUrl} target="_blank" rel="noopener noreferrer">{o.opportunity_kind === "contract" ? "Go to the issuer's solicitation" : "View official listing"}<ExternalLink className="h-4 w-4 ml-1.5" /></a>
            </Button>
          )}
          {applyUrl && applyUrl !== officialUrl && (
            <Button asChild variant="outline">
              <a href={applyUrl} target="_blank" rel="noopener noreferrer">Application page<ExternalLink className="h-4 w-4 ml-1.5" /></a>
            </Button>
          )}
          <Button variant="outline" onClick={() => setSaveOpen(true)} disabled={companies.length === 0}
            title={companies.length === 0 ? "Add a company profile first" : undefined}>
            <Plus className="h-4 w-4 mr-1.5" />Save to pipeline
          </Button>
          <Button variant="ghost" onClick={() => setReportOpen(true)}>
            <Flag className="h-4 w-4 mr-1.5" />Report incorrect information
          </Button>
        </div>
        {my_open_reports > 0 && <p className="text-xs text-muted-foreground">Thanks, your report is with our review team.</p>}
      </div>

      {warnings.length > 0 && (
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" />
          <AlertTitle>Review these warnings before you apply</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-5 mt-1 space-y-1 text-sm">
              {warnings.map((f) => <li key={f.flag}>{FLAG_TEXT[f.flag] ?? f.flag}{f.details ? ` ${f.details}` : ""}</li>)}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      {!confirmed && warnings.length === 0 && (
        <Alert>
          <Info className="h-4 w-4" />
          <AlertDescription className="text-sm">
            This listing hasn't been confirmed with the provider. Check every detail on the official page before relying on it.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border-hairline"><CardContent className="p-4">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">Award</div>
          <div className="font-serif text-xl mt-1">{award ?? <span className="text-base text-muted-foreground italic">{fieldNoteText(notes.amount)}</span>}</div>
          {o.expected_awards != null && <div className="text-xs text-muted-foreground mt-1">About {o.expected_awards.toLocaleString()} awards expected</div>}
        </CardContent></Card>
        <Card className="border-hairline"><CardContent className="p-4">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">Deadline</div>
          <div className="font-serif text-xl mt-1">{deadlineText(o, today)}</div>
          {o.close_date && (o.close_time || o.close_timezone) && (
            <div className="text-xs text-muted-foreground mt-1">{[o.close_time?.slice(0, 5), o.close_timezone].filter(Boolean).join(" ")}</div>
          )}
          {o.previous_close_date && o.deadline_changed_at && (
            <div className="text-xs text-primary mt-1">Changed from {fmtDate(o.previous_close_date)} on {fmtDate(o.deadline_changed_at)}</div>
          )}
        </CardContent></Card>
        <Card className="border-hairline"><CardContent className="p-4 space-y-2">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">Details published</div>
          <div className="flex items-center gap-3"><Progress value={o.completeness_score} className="h-2" /><span className="text-sm font-medium">{o.completeness_score}%</span></div>
          {o.completeness_missing.length > 0 && (
            <div className="text-xs text-muted-foreground">Not yet confirmed: {o.completeness_missing.map(completenessFieldLabel).join(", ")}</div>
          )}
        </CardContent></Card>
      </div>

      <EligibilityPanel opportunityId={o.id} companies={companies} defaultCompanyId={activeCompany?.id} />

      {o.summary && (
        <Card className="border-hairline">
          <CardHeader className="pb-2"><CardTitle className="text-base">About this opportunity</CardTitle></CardHeader>
          <CardContent><p className="text-sm whitespace-pre-line">{o.summary}</p></CardContent>
        </Card>
      )}

      {o.opportunity_kind === "contract" && (
        <Card className="border-hairline">
          <CardHeader className="pb-2"><CardTitle className="text-base">Solicitation</CardTitle></CardHeader>
          <CardContent><dl>
            <Field label="Type" value={o.solicitation_type ? SOLICITATION_LABEL[o.solicitation_type] ?? o.solicitation_type : null} />
            <Field label="Reference number" value={o.opportunity_number} />
            <Field label="Issuing organization" value={[o.provider_name, o.issuing_office].filter(Boolean).join(" · ") || null} />
            <Field label="Responses due" value={o.close_date ? `${fmtDate(o.close_date)}${o.close_time ? ` ${o.close_time.slice(0, 5)}` : ""}${o.close_timezone ? ` (${o.close_timezone})` : ""}` : null} />
            {o.questions_due_date && <Field label="Questions due" value={fmtDate(o.questions_due_date)} />}
            {o.prebid_conference && <Field label="Pre-bid conference" value={o.prebid_conference} />}
            {o.set_asides.length > 0 && <Field label="Set-asides and plans" value={<List items={o.set_asides.map((a) => SET_ASIDE_LABEL[a] ?? a)} />} />}
            {o.place_of_performance && <Field label="Place of performance" value={o.place_of_performance} />}
            {o.psc_codes.length > 0 && <Field label="Product/service codes" value={o.psc_codes.join(", ")} />}
            <Field label="Estimated value" note={notes.amount} value={award} />
          </dl>
          <p className="text-xs text-muted-foreground mt-3">
            Responses go directly to the issuing organization through its own system. Synara helps you prepare; you review and submit.
          </p>
          </CardContent>
        </Card>
      )}

      <Card className="border-hairline">
        <CardHeader className="pb-2"><CardTitle className="text-base">Eligibility</CardTitle></CardHeader>
        <CardContent><dl>
          <Field label="Who can apply" note={notes.applicant_types}
            value={o.applicant_types.length ? <List items={o.applicant_types.map(applicantLabel)} /> : null} />
          <Field label="Where" note={notes.geography} value={o.geo_scope === "unknown" && !o.geo_states.length ? null : geographyText(o)} />
          {o.geo_notes && <Field label="Location notes" value={o.geo_notes} />}
          <Field label="Eligibility details" note={notes.eligibility} value={o.eligibility_text} />
          {o.industries.length > 0 && <Field label="Industries" value={o.industries.join(", ")} />}
          {o.naics_codes.length > 0 && <Field label="NAICS codes" value={o.naics_codes.join(", ")} />}
          {o.business_age_requirement && <Field label="Business age" value={o.business_age_requirement} />}
          {o.revenue_requirement && <Field label="Revenue" value={o.revenue_requirement} />}
          {o.employee_requirement && <Field label="Employees" value={o.employee_requirement} />}
          {o.ownership_requirements.length > 0 && <Field label="Ownership" value={o.ownership_requirements.join(", ").replace(/_/g, " ")} />}
          {o.certifications_required.length > 0 && <Field label="Certifications" value={<List items={o.certifications_required} />} />}
          <Field label="Registrations needed" note={notes.registrations}
            value={o.registrations_required.length ? <List items={o.registrations_required.map((r) => REGISTRATION_LABEL[r] ?? r)} /> : null} />
          {(o.membership_required != null || notes.membership_required) && (
            <Field label="Membership" note={notes.membership_required}
              value={o.membership_required == null ? null : o.membership_required ? (o.membership_details ?? "Required") : "Not required"} />
          )}
        </dl></CardContent>
      </Card>

      <Card className="border-hairline">
        <CardHeader className="pb-2"><CardTitle className="text-base">How to apply</CardTitle></CardHeader>
        <CardContent><dl>
          <Field label="Opens" note={notes.open_date} value={fmtDate(o.open_date)} />
          <Field label="Instructions" note={notes.application_instructions} value={o.application_instructions} />
          {o.submission_method && <Field label="Submission" value={o.submission_method} />}
          <Field label="Required documents" note={notes.required_documents}
            value={o.required_documents.length ? <List items={o.required_documents} /> : null} />
          <Field label="Application fee" note={notes.application_fee}
            value={o.application_fee == null ? null : o.application_fee === 0 ? "No fee" : `${formatUsd(o.application_fee)}${o.application_fee_notes ? ` · ${o.application_fee_notes}` : ""}`} />
          <Field label="Matching funds" note={notes.matching}
            value={o.matching_required == null ? null : o.matching_required ? (o.matching_details ?? "Required") : "Not required"} />
          {o.eligible_expenses && <Field label="Allowed uses" value={o.eligible_expenses} />}
          {o.ineligible_expenses && <Field label="Not allowed" value={o.ineligible_expenses} />}
          {o.award_restrictions && <Field label="Award restrictions" value={o.award_restrictions} />}
          {o.reporting_requirements && <Field label="Reporting" value={o.reporting_requirements} />}
          {o.notification_timeline && <Field label="Decision timeline" value={o.notification_timeline} />}
          {o.official_documents.length > 0 && (
            <Field label="Official documents" value={
              <ul className="space-y-1">{o.official_documents.map((d, i) => {
                const u = safeUrl(d.url);
                return <li key={i}>{u ? <a className="text-primary underline" href={u} target="_blank" rel="noopener noreferrer">{d.title ?? u}</a> : d.title}</li>;
              })}</ul>
            } />
          )}
          {safeUrl(o.faq_url) && <Field label="FAQ" value={<a className="text-primary underline" href={safeUrl(o.faq_url)!} target="_blank" rel="noopener noreferrer">Provider FAQ</a>} />}
          <Field label="Contact" note={notes.contact} value={[o.contact_name, o.contact_email, o.contact_phone].filter(Boolean).join("\n") || null} />
        </dl></CardContent>
      </Card>

      {infoFlags.length > 0 && (
        <Card className="border-hairline"><CardContent className="p-4 text-sm space-y-1">
          {infoFlags.map((f) => <p key={f.flag}><Info className="inline h-4 w-4 mr-1.5 text-muted-foreground" />{f.details ?? FLAG_TEXT[f.flag] ?? f.flag}</p>)}
        </CardContent></Card>
      )}

      <Card className="border-hairline">
        <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><ShieldCheck className="h-4 w-4" />Source and verification</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <dl>
            <Field label="Last confirmed" value={o.last_verified_at ? `${fmtDate(o.last_verified_at)}${o.verified_by ? ` (${verifierText(o)})` : ""}` : "Not yet confirmed with the provider"} />
            <Field label="Link last checked" value={o.last_link_check_at ? `${fmtDate(o.last_link_check_at)} · ${o.link_ok === false ? "not working" : o.link_ok ? "working" : "inconclusive"}` : "Not checked yet"} />
            <Field label="Found via" value={
              <ul className="space-y-1">{sources.map((s) => {
                const u = safeUrl(s.source_url);
                return (
                  <li key={`${s.name}-${s.first_seen_at}`}>
                    {u ? <a className="text-primary underline" href={u} target="_blank" rel="noopener noreferrer">{s.name}</a> : s.name}
                    <span className="text-muted-foreground"> · {s.trust_level === "official" ? "official source" : "lead, confirmed separately"} · first seen {fmtDate(s.first_seen_at)}</span>
                  </li>
                );
              })}</ul>
            } />
            {o.cfda_numbers.length > 0 && <Field label="Assistance listings" value={o.cfda_numbers.join(", ")} />}
            <Field label="Funding type" value={categoryLabel(o.category)} />
          </dl>
          {checks.length > 0 && (
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">Verification history</summary>
              <ul className="mt-2 space-y-0.5">
                {checks.map((c, i) => <li key={i}>{fmtDate(c.checked_at)} · {c.check_type.replace(/_/g, " ")} · {c.result}{c.http_status ? ` (HTTP ${c.http_status})` : ""}</li>)}
              </ul>
            </details>
          )}
          <p className="text-xs text-muted-foreground">
            Synara summarizes information published by the provider and links to the original. Awards are decided by the provider; nothing here guarantees funding.
          </p>
        </CardContent>
      </Card>

      <ReportDialog open={reportOpen} onOpenChange={setReportOpen} opportunityId={o.id}
        onDone={() => qc.invalidateQueries({ queryKey: ["get_funding_opportunity", id] })} />
      {user && (
        <SaveDialog open={saveOpen} onOpenChange={setSaveOpen} opportunity={o} userId={user.id}
          companies={companies} defaultCompanyId={activeCompany?.id} />
      )}
    </div>
  );
}

function verifierText(o: Opportunity) {
  if (o.verified_by === "automated:official-page") return "checked against the provider's official page";
  if (o.verified_by?.startsWith("automated:")) return "from the official source";
  return "reviewed by our team";
}

function ReportDialog({ open, onOpenChange, opportunityId, onDone }: {
  open: boolean; onOpenChange: (v: boolean) => void; opportunityId: string; onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!reason) return;
    setBusy(true);
    const { error } = await supabase.rpc("submit_opportunity_report", {
      _opportunity_id: opportunityId, _reason: reason, _details: details.trim() || undefined,
    });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Thanks. Our team will review your report.");
    setReason(""); setDetails("");
    onOpenChange(false);
    onDone();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Report incorrect information</DialogTitle>
          <DialogDescription>Tell us what's wrong. We check reports against the provider's official information.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="text-xs">What's wrong?</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger aria-label="Reason"><SelectValue placeholder="Choose a reason" /></SelectTrigger>
              <SelectContent>{REPORT_REASONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="report-details" className="text-xs">Details (optional)</Label>
            <Textarea id="report-details" maxLength={2000} rows={4} value={details} onChange={(e) => setDetails(e.target.value)}
              placeholder="e.g. The provider's page says the deadline is March 15." />
            <p className="text-[11px] text-muted-foreground mt-1">Don't include personal or financial information.</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={!reason || busy}>{busy && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}Send report</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SaveDialog({ open, onOpenChange, opportunity: o, userId, companies, defaultCompanyId }: {
  open: boolean; onOpenChange: (v: boolean) => void; opportunity: Opportunity; userId: string;
  companies: { id: string; name: string }[]; defaultCompanyId?: string;
}) {
  const [companyId, setCompanyId] = useState(defaultCompanyId ?? companies[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const save = async () => {
    if (!companyId) return;
    setBusy(true);
    const { data, error } = await supabase.from("grants").insert({
      company_id: companyId,
      created_by: userId,
      name: o.title.slice(0, 300),
      funder: o.provider_name,
      amount: o.amount_max ?? o.amount_min,
      deadline: o.close_date,
      description: o.summary,
      eligibility: o.eligibility_text,
      application_url: safeUrl(o.application_url) ?? safeUrl(o.official_source_url),
      required_documents: o.required_documents.length ? o.required_documents : null,
      source: "synara_catalog",
      source_opportunity_id: o.id,
      opportunity_id: o.id,
      application_kind: o.opportunity_kind === "contract" ? "contract" : "grant",
    }).select("id").maybeSingle();
    setBusy(false);
    if (error) {
      if (error.code === "23505") toast.info("Already in this company's pipeline.");
      else if (error.code === "42501" || /row-level security/i.test(error.message)) toast.error("You don't have permission to add grants for this company.");
      else toast.error(error.message);
      return;
    }
    onOpenChange(false);
    toast.success("Saved to pipeline");
    if (data?.id) navigate(`/grants/${data.id}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save to pipeline</DialogTitle>
          <DialogDescription>Track this opportunity for one of your companies. You can update the details later.</DialogDescription>
        </DialogHeader>
        <div>
          <Label className="text-xs">Company</Label>
          <Select value={companyId} onValueChange={setCompanyId}>
            <SelectTrigger aria-label="Company"><SelectValue placeholder="Choose a company" /></SelectTrigger>
            <SelectContent>{companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={!companyId || busy}>{busy && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
