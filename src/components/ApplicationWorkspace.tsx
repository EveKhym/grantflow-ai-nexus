// Application workspace (§9.4–9.6): compliance matrix, budget, official submission route and human approval.
// Eligibility rows come from the deterministic check and can't be edited here; AI-found rows are marked for confirmation.
// Approval is recorded only by public.approve_application, and any later edit withdraws it (enforced in the database).
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { callFunction } from "@/lib/functions";
import type { GrantRow } from "@/lib/db";
import type { Json } from "@/integrations/supabase/types";
import {
  asBudget, asPlan, asRequirements, BUDGET_CATEGORIES, BUDGET_LABEL, type Budget, type BudgetCategory, type BudgetLine, CATEGORY_LABEL, ceilingWarning,
  complianceCsv, METHOD_LABEL, ORIGIN_LABEL, readiness, type ReqCategory, type RequirementItem, type ReqStatus, STATUS_LABEL, budgetTotal, usd,
  userRequirementId, asQuestions, indirectLine,
} from "@/lib/application";
import { safeHttpUrl } from "@/lib/url";
import { ApplicationQuestions } from "@/components/ApplicationQuestions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle, CheckCircle2, Download, ExternalLink, FileDown, Loader2, Mail, Plus, RefreshCw, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

const STATUS_TONE: Record<ReqStatus, string> = {
  met: "text-emerald-600 border-emerald-600/40", open: "text-amber-600 border-amber-600/40",
  blocked: "text-destructive border-destructive/40", not_applicable: "text-muted-foreground",
};

export function ApplicationWorkspace({ grant, canEdit, canApprove, onChanged }: {
  grant: GrantRow; canEdit: boolean; canApprove: boolean; onChanged: () => void;
}) {
  const items = useMemo(() => asRequirements(grant.requirements), [grant.requirements]);
  const plan = asPlan(grant.submission_plan);
  const [busy, setBusy] = useState<string | null>(null);

  const prepare = async () => {
    setBusy("prepare");
    const { error } = await supabase.rpc("prepare_application", { _grant_id: grant.id });
    setBusy(null);
    if (error) { toast.error(error.message); return; }
    toast.success("Checklist updated from the official requirements and your profile");
    onChanged();
  };
  const aiRequirements = async () => {
    setBusy("ai");
    let data: { added?: number; note?: string };
    try { data = await callFunction("application-requirements", { grantId: grant.id }); }
    catch (e) { setBusy(null); toast.error((e as Error).message); return; }
    setBusy(null);
    if (data?.note) toast.info(data.note);
    else toast.success(data?.added ? `Added ${data.added} requirement${data.added === 1 ? "" : "s"} quoted from the source. Confirm each one.` : "No additional requirements were found.");
    onChanged();
  };
  const saveItems = async (next: RequirementItem[]) => {
    const { error } = await supabase.from("grants").update({ requirements: next as unknown as Json }).eq("id", grant.id);
    if (error) { toast.error(error.message); return false; }
    onChanged();
    return true;
  };

  if (!grant.prepared_at) {
    return (
      <Card data-testid="workspace-empty">
        <CardContent className="p-6 space-y-3 text-sm">
          <p>Build the application checklist from the official listing and this organization's profile: eligibility checks, required documents, the deadline and the official way to submit.</p>
          {!grant.opportunity_id && !grant.private_opportunity_id && (
            <p className="text-muted-foreground">This application isn't linked to a listing, so only typical items will be added. <Link to="/imports" className="text-primary hover:underline">Import the solicitation</Link> to get its actual requirements.</p>
          )}
          <Button onClick={prepare} disabled={!canEdit || busy !== null} data-testid="prepare-application">
            {busy === "prepare" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}Prepare application
          </Button>
          {!canEdit && <p className="text-xs text-muted-foreground">Your role can view but not prepare applications.</p>}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4" data-testid="workspace">
      <ApprovalCard grant={grant} items={items} canApprove={canApprove} onChanged={onChanged} />
      <ComplianceMatrix items={items} canEdit={canEdit} busy={busy} onPrepare={prepare} onAi={aiRequirements} onSave={saveItems} grantName={grant.name} />
      <ApplicationQuestions grant={grant} canEdit={canEdit} onChanged={onChanged} />
      <BudgetEditor grant={grant} canEdit={canEdit} onChanged={onChanged} />
      <SubmissionRoute plan={plan} grantId={grant.id} />
    </div>
  );
}

function ApprovalCard({ grant, items, canApprove, onChanged }: { grant: GrantRow; items: RequirementItem[]; canApprove: boolean; onChanged: () => void }) {
  const r = readiness(items);
  const openQuestions = asQuestions(grant.questions).filter((q) => q.status !== "final");
  const [ack, setAck] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const approve = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("approve_application", { _grant_id: grant.id, _acknowledged: ack });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Package approved. You can now mark it Submitted after you submit it through the official channel.");
    setAck([]);
    onChanged();
  };
  const revoke = async () => {
    const { error } = await supabase.rpc("revoke_application_approval", { _grant_id: grant.id });
    if (error) { toast.error(error.message); return; }
    toast.success("Approval withdrawn");
    onChanged();
  };
  return (
    <Card className="border-brand" data-testid="approval">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" />Readiness and approval</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex items-center gap-3">
          <Progress value={r.percent} className="h-2 flex-1" />
          <span className="text-muted-foreground whitespace-nowrap" data-testid="readiness">{r.done} of {r.mandatory} required items done</span>
        </div>
        {r.blocked.length > 0 && (
          <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-destructive">
            <div className="font-medium flex items-center gap-1.5"><AlertTriangle className="h-4 w-4" />Blocked</div>
            <ul className="list-disc ml-5 mt-1">{r.blocked.map((i) => <li key={i.id}>{i.text}</li>)}</ul>
            <p className="text-xs mt-1">A blocked item (for example an eligibility requirement that isn't met, or a passed deadline) prevents approval.</p>
          </div>
        )}
        {grant.approved_at ? (
          <div className="flex items-center justify-between gap-3 flex-wrap rounded-md bg-emerald-500/10 p-3">
            <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400" data-testid="approved"><CheckCircle2 className="h-4 w-4" />Approved {grant.approved_at.slice(0, 10)}. Any edit withdraws the approval.</span>
            {canApprove && <Button size="sm" variant="outline" onClick={revoke}>Withdraw approval</Button>}
          </div>
        ) : (
          <>
            {r.open.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-muted-foreground">These required items are still open. To approve anyway, confirm each one has been handled outside Synara:</p>
                {r.open.map((i) => (
                  <label key={i.id} className="flex gap-2 items-start">
                    <Checkbox checked={ack.includes(i.id)} onCheckedChange={(v) => setAck((a) => v ? [...a, i.id] : a.filter((x) => x !== i.id))} disabled={!canApprove} />
                    <span>{i.text}</span>
                  </label>
                ))}
              </div>
            )}
            {openQuestions.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-muted-foreground">These questions don't have a final answer yet. To approve anyway, confirm each one:</p>
                {openQuestions.map((q) => (
                  <label key={q.id} className="flex gap-2 items-start">
                    <Checkbox checked={ack.includes(q.id)} onCheckedChange={(v) => setAck((a) => v ? [...a, q.id] : a.filter((x) => x !== q.id))} disabled={!canApprove} />
                    <span>{q.question}</span>
                  </label>
                ))}
              </div>
            )}
            <div className="flex items-center gap-3 flex-wrap">
              <Button onClick={approve} disabled={!canApprove || busy || r.blocked.length > 0} data-testid="approve">
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}Approve final package
              </Button>
              {!canApprove && <span className="text-xs text-muted-foreground">An Owner, Admin or Grant Manager approves.</span>}
            </div>
            <p className="text-xs text-muted-foreground">Approval records that a person reviewed the package. Synara never submits for you: submit through the official route below, then mark the application Submitted.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ComplianceMatrix({ items, canEdit, busy, onPrepare, onAi, onSave, grantName }: {
  items: RequirementItem[]; canEdit: boolean; busy: string | null; onPrepare: () => void; onAi: () => void;
  onSave: (next: RequirementItem[]) => Promise<boolean>; grantName: string;
}) {
  const [newText, setNewText] = useState("");
  const [newCat, setNewCat] = useState<ReqCategory>("document");
  const setStatus = (id: string, status: ReqStatus) => onSave(items.map((i) => i.id === id ? { ...i, status } : i));
  const remove = (id: string) => onSave(items.filter((i) => i.id !== id));
  const add = async () => {
    const text = newText.trim();
    if (text.length < 3) return;
    if (await onSave([...items, { id: userRequirementId(text, items), text: text.slice(0, 1000), category: newCat, mandatory: true, status: "open", origin: "user" }])) setNewText("");
  };
  const order: ReqCategory[] = ["eligibility", "registration", "certification", "document", "form", "narrative", "budget", "format", "submission", "other"];
  const sorted = [...items].sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));

  return (
    <Card data-testid="compliance-matrix">
      <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2 flex-wrap">
        <CardTitle className="text-base">Compliance checklist</CardTitle>
        <div className="flex gap-2 flex-wrap">
          <Button size="sm" variant="outline" onClick={onPrepare} disabled={!canEdit || busy !== null}>
            {busy === "prepare" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}Refresh
          </Button>
          <Button size="sm" variant="outline" onClick={onAi} disabled={!canEdit || busy !== null}>
            {busy === "ai" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1.5 h-3.5 w-3.5" />}Find more in the solicitation
          </Button>
          <Button size="sm" variant="outline" onClick={() => download(`${grantName.slice(0, 60).replace(/[^\w-]+/g, "_")}-compliance.csv`, complianceCsv(items), "text/csv")}>
            <Download className="mr-1.5 h-3.5 w-3.5" />CSV
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <ul className="divide-y divide-border">
          {sorted.map((i) => {
            const locked = i.origin === "eligibility" || i.id === "sub:deadline" && i.status === "blocked";
            const url = safeHttpUrl(i.action_url ?? null);
            return (
              <li key={i.id} className="py-2.5 flex gap-3 items-start" data-testid={`req-${i.id}`} data-status={i.status}>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className="text-[10px]">{CATEGORY_LABEL[i.category]}</Badge>
                    {i.mandatory ? <Badge variant="outline" className="text-[10px]">Required</Badge> : <Badge variant="outline" className="text-[10px] text-muted-foreground">Optional</Badge>}
                    <span className="text-[11px] text-muted-foreground">{ORIGIN_LABEL[i.origin]}</span>
                  </div>
                  <div>{i.text}</div>
                  {i.quote && <blockquote className="border-l-2 border-primary/40 pl-2 text-xs text-muted-foreground italic">“{i.quote}”</blockquote>}
                  {i.note && <div className="text-xs text-muted-foreground">{i.note}</div>}
                  {i.document_id && <Link to="/vault" className="text-xs text-primary hover:underline">Matching vault document on file</Link>}
                  {url && <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline inline-flex items-center gap-1">Official page<ExternalLink className="h-3 w-3" /></a>}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {locked || !canEdit ? (
                    <Badge variant="outline" className={STATUS_TONE[i.status]}>{STATUS_LABEL[i.status]}</Badge>
                  ) : (
                    <Select value={i.status} onValueChange={(v) => setStatus(i.id, v as ReqStatus)}>
                      <SelectTrigger className={`h-8 w-36 ${STATUS_TONE[i.status]}`} aria-label="Status"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(["open", "met", "not_applicable"] as ReqStatus[]).map((s) => <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                  {canEdit && (i.origin === "user" || i.origin === "ai") && (
                    <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => remove(i.id)} aria-label="Remove"><Trash2 className="h-3.5 w-3.5" /></Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {canEdit && (
          <div className="flex gap-2 pt-2 flex-wrap">
            <Input value={newText} onChange={(e) => setNewText(e.target.value)} placeholder="Add a requirement from the instructions" className="flex-1 min-w-48" maxLength={1000} />
            <Select value={newCat} onValueChange={(v) => setNewCat(v as ReqCategory)}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(CATEGORY_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>
            <Button variant="outline" onClick={add} disabled={newText.trim().length < 3}><Plus className="h-4 w-4 mr-1" />Add</Button>
          </div>
        )}
        <p className="text-xs text-muted-foreground">Eligibility rows come from the published requirements and your confirmed profile; update the profile to change them. Rows found by AI quote the source; confirm each one against the official document.</p>
      </CardContent>
    </Card>
  );
}

function BudgetEditor({ grant, canEdit, onChanged }: { grant: GrantRow; canEdit: boolean; onChanged: () => void }) {
  const initial = asBudget(grant.budget);
  const [b, setB] = useState<Budget>(initial);
  const [dirty, setDirty] = useState(false);
  const lines = b.lines ?? [];
  const contract = grant.application_kind === "contract";
  const update = (next: Budget) => { setB(next); setDirty(true); };
  const setLine = (idx: number, patch: Partial<BudgetLine>) =>
    update({ ...b, lines: lines.map((l, i) => i === idx ? { ...l, ...patch } : l) });
  const save = async () => {
    const clean: Budget = { ...b, lines: lines.filter((l) => l.description.trim() || l.amount).map((l) => ({ ...l, description: l.description.trim().slice(0, 500), amount: Math.max(0, Math.round((Number(l.amount) || 0) * 100) / 100) })) };
    const { error } = await supabase.from("grants").update({ budget: clean as unknown as Json }).eq("id", grant.id);
    if (error) { toast.error(error.message); return; }
    setDirty(false);
    toast.success("Budget saved");
    onChanged();
  };
  const warning = ceilingWarning(b, grant.amount);
  const [rate, setRate] = useState("");
  const addIndirect = () => {
    const line = indirectLine(b, Number(rate));
    if (!line) { toast.error("Enter your indirect cost rate as a percentage between 0 and 100."); return; }
    update({ ...b, lines: [...lines.filter((l) => l.category !== "indirect"), line] });
  };
  return (
    <Card data-testid="budget">
      <CardHeader className="pb-2 flex flex-row items-center justify-between">
        <CardTitle className="text-base">{contract ? "Pricing" : "Budget"}</CardTitle>
        {canEdit && <Button size="sm" onClick={save} disabled={!dirty}>Save {contract ? "pricing" : "budget"}</Button>}
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {lines.length === 0 && <p className="text-muted-foreground">No lines yet. Enter your own figures; Synara doesn't estimate costs. The budget justification draft uses only these lines.</p>}
        {lines.map((l, idx) => (
          <div key={idx} className="grid grid-cols-12 gap-2 items-center">
            <Select value={l.category} onValueChange={(v) => setLine(idx, { category: v as BudgetCategory })} disabled={!canEdit}>
              <SelectTrigger className="col-span-3 h-9"><SelectValue /></SelectTrigger>
              <SelectContent>{BUDGET_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{BUDGET_LABEL[c]}</SelectItem>)}</SelectContent>
            </Select>
            <Input className="col-span-4 h-9" value={l.description} onChange={(e) => setLine(idx, { description: e.target.value })} placeholder="Description" disabled={!canEdit} maxLength={500} />
            <Input className="col-span-2 h-9" type="number" min={0} step="0.01" value={Number.isFinite(l.amount) ? l.amount : ""} onChange={(e) => setLine(idx, { amount: Number(e.target.value) })} aria-label="Amount" disabled={!canEdit} />
            <Input className="col-span-2 h-9" value={l.basis ?? ""} onChange={(e) => setLine(idx, { basis: e.target.value.slice(0, 1000) })} placeholder="Basis (e.g. 0.5 FTE × 12 mo)" disabled={!canEdit} />
            {canEdit && <Button size="icon" variant="ghost" className="col-span-1 h-9 w-9" onClick={() => update({ ...b, lines: lines.filter((_, i) => i !== idx) })} aria-label="Remove line"><Trash2 className="h-3.5 w-3.5" /></Button>}
          </div>
        ))}
        {canEdit && lines.length < 100 && (
          <Button size="sm" variant="outline" onClick={() => update({ ...b, lines: [...lines, { category: contract ? "price" : "personnel", description: "", amount: 0 }] })}><Plus className="h-4 w-4 mr-1" />Add line</Button>
        )}
        {canEdit && !contract && lines.some((l) => l.category !== "indirect") && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Indirect costs:</span>
            <Input className="h-8 w-20" type="number" min={0} max={100} step="0.1" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="%" aria-label="Indirect rate" />
            <Button size="sm" variant="outline" onClick={addIndirect} disabled={!rate}>Calculate on direct costs</Button>
            <span>Use your negotiated or de minimis rate; Synara doesn't assume one.</span>
          </div>
        )}
        <div className="flex justify-between border-t pt-2 font-medium"><span>Total</span><span data-testid="budget-total">{usd(budgetTotal(b))}</span></div>
        {warning && <p className="text-amber-700 dark:text-amber-400 text-xs flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5" />{warning}</p>}
      </CardContent>
    </Card>
  );
}

function SubmissionRoute({ plan, grantId }: { plan: ReturnType<typeof asPlan>; grantId: string }) {
  const url = safeHttpUrl(plan.url ?? null);
  const official = safeHttpUrl(plan.official_source_url ?? null);
  return (
    <Card data-testid="submission-route">
      <CardHeader className="pb-2 flex flex-row items-center justify-between">
        <CardTitle className="text-base">How to submit</CardTitle>
        <Button asChild size="sm" variant="outline"><Link to={`/grants/${grantId}/package`}><FileDown className="mr-1.5 h-3.5 w-3.5" />Application package</Link></Button>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <div><span className="text-muted-foreground">Method: </span>{METHOD_LABEL[plan.method ?? "unknown"]}</div>
        {plan.deadline && <div><span className="text-muted-foreground">Deadline: </span>{plan.deadline}{plan.deadline_time ? ` ${plan.deadline_time.slice(0, 5)}` : ""}{plan.deadline_timezone ? ` (${plan.deadline_timezone})` : ""}</div>}
        {url ? (
          <div className="flex items-center gap-2 flex-wrap">
            <Button asChild size="sm"><a href={url} target="_blank" rel="noopener noreferrer">Open the official application<ExternalLink className="h-3.5 w-3.5 ml-1.5" /></a></Button>
            {plan.link_checked === false && <span className="text-xs text-amber-700 dark:text-amber-400">This link hasn't been confirmed working yet; check it opens the issuer's site.</span>}
          </div>
        ) : <p className="text-muted-foreground">No application link is stated in the source. Use the issuer's instructions{official ? "" : " from the original document"}.</p>}
        {official && official !== url && <a href={official} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline inline-flex items-center gap-1">Official listing<ExternalLink className="h-3 w-3" /></a>}
        {plan.email && (
          <div className="rounded-md bg-muted/50 p-3 space-y-1">
            <div className="flex items-center gap-1.5"><Mail className="h-4 w-4 text-primary" /><span className="font-medium">{plan.email}</span></div>
            {plan.email_source_quote && <blockquote className="text-xs text-muted-foreground italic">Stated in the official source: “{plan.email_source_quote}”</blockquote>}
          </div>
        )}
        {plan.instructions && <p className="whitespace-pre-wrap text-muted-foreground">{plan.instructions}</p>}
        <p className="text-xs text-muted-foreground">Synara only shows links and addresses that appear in the official source. Submit yourself through that route, then mark the application Submitted.</p>
      </CardContent>
    </Card>
  );
}
