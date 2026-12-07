// One private import: what was extracted (each fact with the sentence it came from), eligibility for the organization,
// the requirements found in the text, and a button to start the application. Missing facts are shown as missing.
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyRole } from "@/hooks/useCompanyRole";
import type { Tables } from "@/integrations/supabase/types";
import type { Eligibility } from "@/lib/profile";
import { safeHttpUrl } from "@/lib/url";
import { EligibilityChecklist } from "@/components/EligibilityPanel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { ArrowLeft, ExternalLink, FilePlus2, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

type P = Tables<"private_opportunities">;
type Req = { text: string; category?: string; mandatory?: boolean; quote?: string };

const FIELDS: [keyof P, string][] = [
  ["provider_name", "Issued by"], ["opportunity_number", "Number"], ["solicitation_type", "Type"], ["close_date", "Deadline"],
  ["close_time", "Time"], ["close_timezone", "Time zone"], ["questions_due_date", "Questions due"], ["amount_max", "Maximum amount"],
  ["submission_method", "Submission method"], ["submission_email", "Submission email"], ["application_url", "Application link"],
];

export default function ImportDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [p, setP] = useState<P | null>(null);
  const [elig, setElig] = useState<Eligibility | null>(null);
  const [grantId, setGrantId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const { role } = useCompanyRole(p?.company_id);
  const canWrite = !!role && ["owner", "admin", "grant_manager", "grant_writer"].includes(role);
  const canDelete = !!role && ["owner", "admin", "grant_manager"].includes(role);

  const load = useCallback(async () => {
    if (!id) return;
    const { data } = await supabase.from("private_opportunities").select("*").eq("id", id).maybeSingle();
    setP(data);
    if (data) {
      const [{ data: e }, { data: g }] = await Promise.all([
        supabase.rpc("assess_private_opportunity", { _id: data.id }),
        supabase.from("grants").select("id").eq("company_id", data.company_id).eq("private_opportunity_id", data.id).maybeSingle(),
      ]);
      setElig((e as unknown as Eligibility | null) ?? null);
      setGrantId(g?.id ?? null);
    }
    setLoading(false);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const startApplication = async () => {
    if (!p || !user) return;
    setBusy(true);
    const { data, error } = await supabase.from("grants").insert({
      company_id: p.company_id, created_by: user.id, name: p.title.slice(0, 300), funder: p.provider_name, amount: p.amount_max ?? p.amount_min,
      deadline: p.close_date, description: p.summary, eligibility: p.eligibility_text,
      application_url: safeHttpUrl(p.application_url) ?? safeHttpUrl(p.official_source_url),
      required_documents: p.required_documents.length ? p.required_documents : null, source: "private_import",
      private_opportunity_id: p.id, application_kind: p.opportunity_kind === "contract" ? "contract" : "grant", stage: "drafting_application",
    }).select("id").maybeSingle();
    if (error) { setBusy(false); toast.error(error.code === "23505" ? "An application for this opportunity already exists." : error.message); return; }
    const { error: prepErr } = await supabase.rpc("prepare_application", { _grant_id: data!.id });
    setBusy(false);
    if (prepErr) toast.warning(`Application created; the checklist couldn't be prepared: ${prepErr.message}`);
    else toast.success("Application started with its checklist");
    navigate(`/grants/${data!.id}`);
  };

  const remove = async () => {
    if (!p) return;
    const { error } = await supabase.from("private_opportunities").delete().eq("id", p.id);
    if (error) { toast.error(error.message); return; }
    toast.success("Import deleted");
    navigate("/imports");
  };

  if (loading) return <div className="h-64 animate-pulse bg-card rounded-lg" />;
  if (!p) return <Card><CardContent className="p-8 text-center">Not found. <Link to="/imports" className="text-primary">Back to imports</Link></CardContent></Card>;

  const evidence = (p.evidence ?? {}) as Record<string, string>;
  const notes = (p.field_notes ?? {}) as Record<string, string>;
  const reqs = (Array.isArray(p.requirements) ? p.requirements : []) as Req[];
  const extraction = (p.extraction ?? {}) as { method?: string; warnings?: string[]; dropped?: string[] };
  const link = safeHttpUrl(p.application_url) ?? safeHttpUrl(p.official_source_url) ?? safeHttpUrl(p.origin_url);

  return (
    <div className="space-y-4 max-w-5xl" data-testid="import-detail">
      <Button asChild variant="ghost" size="sm"><Link to="/imports"><ArrowLeft className="h-4 w-4 mr-1.5" />Imports</Link></Button>
      <Card className="border-brand">
        <CardHeader>
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <div className="flex gap-1.5 mb-1"><Badge variant="outline">Private import</Badge>{p.close_date && p.close_date < new Date().toISOString().slice(0, 10) && <Badge variant="outline" className="text-destructive">Deadline passed</Badge>}</div>
              <CardTitle className="font-serif text-2xl">{p.title}</CardTitle>
              {p.summary && <p className="text-sm text-muted-foreground mt-2">{p.summary}</p>}
            </div>
            <div className="flex flex-col gap-2 items-end">
              {grantId ? <Button asChild><Link to={`/grants/${grantId}`}>Open application</Link></Button> : (
                <Button onClick={startApplication} disabled={!canWrite || busy} data-testid="start-application">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <FilePlus2 className="h-4 w-4 mr-1.5" />}Start application
                </Button>
              )}
              {link && <a href={link} target="_blank" rel="noopener noreferrer" className="text-sm text-primary hover:underline inline-flex items-center gap-1">Official source<ExternalLink className="h-3.5 w-3.5" /></a>}
              {p.catalog_opportunity_id && <Link to={`/discover/${p.catalog_opportunity_id}`} className="text-xs text-primary hover:underline">Also listed in Discover</Link>}
            </div>
          </div>
        </CardHeader>
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">What the document says</CardTitle></CardHeader>
          <CardContent className="text-sm space-y-2">
            {FIELDS.map(([k, label]) => {
              const v = p[k];
              const shown = v === null || v === undefined || v === "" ? null : k === "amount_max" ? `$${Number(v).toLocaleString()}` : String(v);
              return (
                <div key={k} className="grid grid-cols-3 gap-2">
                  <div className="text-muted-foreground">{label}</div>
                  <div className="col-span-2">
                    {shown ? <span className="break-words">{shown}</span> : <span className="italic text-muted-foreground">{notes[k] ? notes[k] : "Not stated"}</span>}
                    {shown && evidence[k] && <div className="text-xs text-muted-foreground italic border-l-2 border-primary/30 pl-2 mt-0.5">“{evidence[k]}”</div>}
                  </div>
                </div>
              );
            })}
            {p.registrations_required.length > 0 && <div className="grid grid-cols-3 gap-2"><div className="text-muted-foreground">Registrations</div><div className="col-span-2">{p.registrations_required.join(", ")}</div></div>}
            {p.required_documents.length > 0 && <div className="grid grid-cols-3 gap-2"><div className="text-muted-foreground">Documents</div><ul className="col-span-2 list-disc ml-4">{p.required_documents.map((d) => <li key={d}>{d}</li>)}</ul></div>}
            <p className="text-xs text-muted-foreground pt-2">
              Read {extraction.method === "rules+ai" ? "by rules, with AI filling gaps from quoted sentences" : "by rules only"}. Check every detail against the official document.
              {p.link_status === "ok" ? " The link opened when imported." : ""}
            </p>
            {(extraction.warnings ?? []).map((w) => <p key={w} className="text-xs text-amber-700 dark:text-amber-400">{w}</p>)}
          </CardContent>
        </Card>
        <Card data-testid="eligibility">
          <CardHeader className="pb-2"><CardTitle className="text-base">Can you apply?</CardTitle></CardHeader>
          <CardContent className="text-sm">
            {elig ? <EligibilityChecklist r={elig} companyId={p.company_id} /> : <p className="text-muted-foreground">Eligibility couldn't be checked.</p>}
          </CardContent>
        </Card>
      </div>

      {reqs.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Requirements found in the document</CardTitle></CardHeader>
          <CardContent className="text-sm">
            <ul className="divide-y divide-border">
              {reqs.map((r, i) => (
                <li key={i} className="py-2">
                  <div>{r.text} {r.mandatory !== false && <Badge variant="outline" className="text-[10px] ml-1">Required</Badge>}</div>
                  {r.quote && r.quote !== r.text && <div className="text-xs text-muted-foreground italic">“{r.quote}”</div>}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {canDelete && (
        <AlertDialog>
          <AlertDialogTrigger asChild><Button variant="outline" size="sm" className="text-destructive"><Trash2 className="h-4 w-4 mr-1.5" />Delete import</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>Delete this import?</AlertDialogTitle><AlertDialogDescription>Applications already started keep their content.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={remove} className="bg-destructive">Delete</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
