import { useEffect, useState } from "react";
import { safeHttpUrl } from "@/lib/url";
import type { CompanyRow, GrantRow, GrantStage } from "@/lib/db";
import { useParams, Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ArrowLeft, Calendar, DollarSign, ExternalLink, Sparkles, Loader2, Pencil, Trash2, FileText } from "lucide-react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { GrantDialog } from "@/components/GrantDialog";
import { useCompanyRole } from "@/hooks/useCompanyRole";
import { fitChip, stageChip } from "@/lib/statusStyles";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";

const STAGES = [
  ["new","New"],["reviewing","Reviewing"],["preparing_documents","Preparing Docs"],
  ["drafting_application","Drafting Application"],["ready_for_review","Ready for Review"],
  ["submitted","Submitted"],["follow_up_needed","Follow-up Needed"],
  ["approved","Approved"],["rejected","Rejected"],["archived","Archived"],
] as const;

const SECTIONS = [
  ["executive_summary","Executive Summary"],
  ["statement_of_need","Statement of Need"],
  ["program_description","Program Description"],
  ["budget_narrative","Budget Narrative"],
  ["impact_statement","Impact Statement"],
  ["founder_bio","Founder Bio"],
  ["sustainability_plan","Sustainability Plan"],
] as const;

export default function GrantDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [grant, setGrant] = useState<GrantRow | null>(null);
  const [company, setCompany] = useState<CompanyRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [matching, setMatching] = useState(false);
  const [generating, setGenerating] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const { role, canSubmit } = useCompanyRole(grant?.company_id);

  const load = async () => {
    if (!id) return;
    setLoading(true);
    const { data: g } = await supabase.from("grants").select("*").eq("id", id).maybeSingle();
    if (g) {
      setGrant(g);
      setDraft((g.draft_content as Record<string, string> | null) ?? {});
      const { data: c } = await supabase.from("companies").select("*").eq("id", g.company_id).maybeSingle();
      setCompany(c);
    }
    setLoading(false);
  };
  useEffect(() => { load(); }, [id]);

  const applyStage = async (stage: string) => {
    const { error } = await supabase.from("grants").update({ stage: stage as GrantStage }).eq("id", id!);
    if (error) { toast.error(error.message); return; }
    toast.success(stage === "submitted" ? "Marked as submitted" : "Stage updated");
    load();
  };

  // Human-approval gate: submission requires an explicit confirmation from an
  // Owner, Admin or Grant Manager. AI drafting never advances the stage.
  const updateStage = async (stage: string) => {
    if (stage === "submitted") {
      if (!canSubmit) { toast.error("Only an Owner, Admin or Grant Manager can submit a grant."); return; }
      if (grant.stage !== "ready_for_review") { toast.error("Move the grant to Ready for Review first."); return; }
      setConfirmSubmit(true);
      return;
    }
    await applyStage(stage);
  };

  const runMatch = async () => {
    setMatching(true);
    const { data, error } = await supabase.functions.invoke("grant-match", { body: { grantId: id } });
    setMatching(false);
    if (error) { toast.error(error.message); return; }
    toast.success(`AI match: ${data?.label}`);
    load();
  };

  const generateSection = async (section: string) => {
    setGenerating(section);
    const { data, error } = await supabase.functions.invoke("proposal-generate", { body: { grantId: id, section } });
    setGenerating(null);
    if (error) { toast.error(error.message); return; }
    setDraft(prev => ({ ...prev, [section]: data?.content ?? "" }));
    toast.success("Draft generated");
  };

  const saveDraft = async () => {
    const { error } = await supabase.from("grants").update({ draft_content: draft }).eq("id", id!);
    if (error) { toast.error(error.message); return; }
    toast.success("Draft saved");
  };

  const handleDelete = async () => {
    const { error } = await supabase.from("grants").delete().eq("id", id!);
    if (error) { toast.error(error.message); return; }
    toast.success("Grant deleted");
    navigate("/grants");
  };

  if (loading) return <div className="h-64 animate-pulse bg-card rounded-lg" />;
  if (!grant) return <Card><CardContent className="p-8 text-center"><p>Grant not found.</p><Button asChild className="mt-3"><Link to="/grants">Back</Link></Button></CardContent></Card>;

  return (
    <div className="space-y-5 max-w-6xl">
      <Button asChild variant="ghost" size="sm"><Link to="/grants"><ArrowLeft className="h-4 w-4 mr-1.5" />All grants</Link></Button>

      <Card className="border-brand shadow-elegant overflow-hidden">
        <div className="h-1 gradient-brand" />
        <CardHeader>
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <CardTitle className="font-serif text-3xl">{grant.name}</CardTitle>
              <div className="text-sm text-muted-foreground mt-1">{grant.funder} · {company?.name}</div>
              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground mt-3">
                {grant.amount && <span className="flex items-center gap-1"><DollarSign className="h-3.5 w-3.5" />${Number(grant.amount).toLocaleString()}</span>}
                {grant.deadline && <span className="flex items-center gap-1"><Calendar className="h-3.5 w-3.5" />{format(parseISO(grant.deadline), "MMM d, yyyy")}</span>}
                {safeHttpUrl(grant.application_url) && <a href={safeHttpUrl(grant.application_url)!} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-primary hover:underline"><ExternalLink className="h-3.5 w-3.5" />Application</a>}
              </div>
            </div>
            <div className="flex flex-col gap-2 items-end">
              <Select value={grant.stage} onValueChange={updateStage}>
                <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STAGES.map(([v,l]) => (
                    <SelectItem key={v} value={v} disabled={v === "submitted" && (!canSubmit || (grant.stage !== "ready_for_review" && grant.stage !== "submitted"))}>
                      {l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!canSubmit && (
                <p className="text-xs text-muted-foreground text-right max-w-48">
                  Your role{role ? ` (${role.replace(/_/g, " ")})` : ""} can't submit. An Owner, Admin or Grant Manager must approve.
                </p>
              )}
              <div className="flex gap-1">
                <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}><Pencil className="h-4 w-4 mr-1.5" />Edit</Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild><Button size="sm" variant="outline" className="text-destructive"><Trash2 className="h-4 w-4" /></Button></AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader><AlertDialogTitle>Delete this grant?</AlertDialogTitle><AlertDialogDescription>This cannot be undone.</AlertDialogDescription></AlertDialogHeader>
                    <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={handleDelete} className="bg-destructive">Delete</AlertDialogAction></AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
          </div>
        </CardHeader>
      </Card>

      <Tabs defaultValue="overview">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="match">AI Match</TabsTrigger>
          <TabsTrigger value="draft">Draft Proposal</TabsTrigger>
          <TabsTrigger value="notes">Notes</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-3">
          <Card><CardContent className="p-6 space-y-3 text-sm">
            <div><div className="text-xs uppercase tracking-wider text-muted-foreground">Eligibility</div><div className="mt-1 whitespace-pre-wrap">{grant.eligibility || <span className="italic text-muted-foreground">Not set</span>}</div></div>
            <div><div className="text-xs uppercase tracking-wider text-muted-foreground">Focus area</div><div className="mt-1">{grant.focus_area || <span className="italic text-muted-foreground">Not set</span>}</div></div>
            <div><div className="text-xs uppercase tracking-wider text-muted-foreground">Description</div><div className="mt-1 whitespace-pre-wrap">{grant.description || <span className="italic text-muted-foreground">Not set</span>}</div></div>
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="match" className="space-y-3">
          <Card><CardContent className="p-6 space-y-4">
            <Button onClick={runMatch} disabled={matching} className="gradient-brand text-primary-foreground hover:opacity-90">
              {matching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}Run AI fit analysis
            </Button>
            {grant.fit_label && (
              <div className="space-y-2">
                <div className="flex items-center gap-2"><Badge variant="outline" className={fitChip(grant.fit_label)}>{grant.fit_label}</Badge>{grant.fit_score && <span className="text-sm text-muted-foreground">Score: {grant.fit_score}/100</span>}</div>
                <p className="text-sm whitespace-pre-wrap">{grant.fit_explanation}</p>
              </div>
            )}
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="draft" className="space-y-3">
          <div className="flex justify-end"><Button onClick={saveDraft} variant="outline">Save draft</Button></div>
          {SECTIONS.map(([key, label]) => (
            <Card key={key}>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-base font-serif flex items-center gap-2"><FileText className="h-4 w-4 text-primary" />{label}</CardTitle>
                <Button size="sm" variant="outline" onClick={() => generateSection(key)} disabled={generating === key}>
                  {generating === key ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1.5 h-3.5 w-3.5" />}Generate
                </Button>
              </CardHeader>
              <CardContent>
                <Textarea rows={6} value={draft[key] ?? ""} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} placeholder="AI-generated text will appear here. Edit freely before saving." />
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="notes">
          <Card><CardContent className="p-6">
            <Textarea rows={8} defaultValue={grant.notes ?? ""} placeholder="Internal notes..." onBlur={async (e) => {
              await supabase.from("grants").update({ notes: e.target.value }).eq("id", id!);
              toast.success("Notes saved");
            }} />
          </CardContent></Card>
        </TabsContent>
      </Tabs>

      <AlertDialog open={confirmSubmit} onOpenChange={setConfirmSubmit}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Submit this grant to the funder?</AlertDialogTitle>
            <AlertDialogDescription>
              Confirm that a human has reviewed the final application for {grant.name}. Marking it Submitted records you as the approver and can't be undone automatically.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => applyStage("submitted")} className="gradient-brand text-primary-foreground">Yes, mark as submitted</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <GrantDialog open={editOpen} onOpenChange={setEditOpen} grant={grant} onSaved={load} />
    </div>
  );
}
