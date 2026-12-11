// Exportable application package (§9.6): printable view (Save as PDF from the browser), editable Word (.docx), Markdown,
// compliance CSV, and a ZIP with all of them plus the supporting vault documents the checklist matched. Marked DRAFT until a
// person approves it. Attachments go into the ZIP only after approval, and only those the user ticks; the vault's own
// access rules apply to every file. Shows only the official submission route; nothing is submitted for the user.
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import type { GrantRow } from "@/lib/db";
import { answerLength, asBudget, asPlan, asQuestions, asRequirements, BUDGET_LABEL, budgetTotal, complianceCsv, fileBase, limitText, METHOD_LABEL, ORIGIN_LABEL,
  packageDocBlocks, packageMarkdown, sectionsFor, STATUS_LABEL, usd } from "@/lib/application";
import { makeDocx } from "@/lib/docx";
import { makeZip, type ZipEntry } from "@/lib/zip";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { safeHttpUrl } from "@/lib/url";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Download, FileArchive, FileText, Loader2, Printer } from "lucide-react";

const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
type Attachment = { id: string; file_name: string; storage_path: string; requirement: string };

function download(name: string, text: string | Uint8Array, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

export default function ApplicationPackage() {
  const { id } = useParams();
  const [g, setG] = useState<GrantRow | null>(null);
  const [org, setOrg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [include, setInclude] = useState<string[]>([]);
  const [zipping, setZipping] = useState(false);

  useEffect(() => {
    (async () => {
      if (!id) return;
      const { data } = await supabase.from("grants").select("*").eq("id", id).maybeSingle();
      setG(data);
      if (data) {
        const { data: c } = await supabase.from("companies").select("name").eq("id", data.company_id).maybeSingle();
        setOrg(c?.name ?? null);
        // Supporting documents the checklist matched to a vault file (RLS returns only files this member may open).
        const reqs = asRequirements(data.requirements).filter((r) => r.document_id && r.status === "met");
        const ids = [...new Set(reqs.map((r) => r.document_id as string))];
        if (ids.length) {
          const { data: docs } = await supabase.from("documents").select("id, file_name, storage_path").in("id", ids);
          const list = (docs ?? []).map((d) => ({ ...d, requirement: reqs.find((r) => r.document_id === d.id)?.text ?? "" }));
          setAttachments(list);
          setInclude(list.map((d) => d.id));
        }
      }
      setLoading(false);
    })();
  }, [id]);

  if (loading) return <div className="h-64 animate-pulse bg-card rounded-lg" />;
  if (!g) return <p>Application not found.</p>;

  const draft = (g.draft_content as Record<string, string> | null) ?? {};
  const items = asRequirements(g.requirements);
  const budget = asBudget(g.budget);
  const plan = asPlan(g.submission_plan);
  const base = fileBase(g.name);
  const questions = asQuestions(g.questions);
  const input = { name: g.name, funder: g.funder, organization: org, kind: g.application_kind, deadline: g.deadline,
    draft, requirements: items, budget, plan, approvedAt: g.approved_at, questions };
  const md = () => packageMarkdown(input);
  const docx = () => makeDocx(packageDocBlocks(input), g.name);
  const zip = async () => {
    setZipping(true);
    try {
      const entries: ZipEntry[] = [
        { name: `${base}.docx`, data: docx() },
        { name: `${base}.md`, data: md() },
        { name: `${base}-compliance.csv`, data: complianceCsv(items) },
      ];
      const chosen = g.approved_at ? attachments.filter((a) => include.includes(a.id)) : [];
      const failed: string[] = [];
      for (const a of chosen) {
        const { data: blob, error } = await supabase.storage.from("vault").download(a.storage_path);
        if (error || !blob) { failed.push(a.file_name); continue; }
        entries.push({ name: `attachments/${a.file_name}`, data: new Uint8Array(await blob.arrayBuffer()) });
      }
      const readme = [
        `${g.name} — application package`, "",
        g.approved_at ? `Approved by your team on ${g.approved_at.slice(0, 10)}.` : "DRAFT: not yet approved by your team. Supporting documents are added after approval.",
        "", "Contents:", `- ${base}.docx: editable application (Word, Google Docs, LibreOffice)`, `- ${base}.md: the same content as Markdown`,
        `- ${base}-compliance.csv: compliance checklist`,
        ...chosen.filter((a) => !failed.includes(a.file_name)).map((a) => `- attachments/${a.file_name}: for "${a.requirement}"`),
        ...(failed.length ? ["", `Could not be read from the vault: ${failed.join(", ")}`] : []),
        "", "Check every file against the official instructions before submitting through the official route. Text in [brackets] needs your information.",
        "Prepared with SYNARA AI. Funders decide eligibility and awards; no outcome is guaranteed.", "",
      ].join("\r\n");
      entries.unshift({ name: "README.txt", data: readme });
      download(`${base}-package.zip`, makeZip(entries), "application/zip");
      if (failed.length) toast.error(`Some attachments couldn't be read: ${failed.join(", ")}`);
    } catch (e) { toast.error((e as Error).message); }
    setZipping(false);
  };
  const url = safeHttpUrl(plan.url ?? null);

  return (
    <div className="max-w-4xl space-y-4" data-testid="package">
      <div className="flex items-center justify-between gap-2 flex-wrap print:hidden">
        <Button asChild variant="ghost" size="sm"><Link to={`/grants/${g.id}`}><ArrowLeft className="h-4 w-4 mr-1.5" />Back to application</Link></Button>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4 mr-1.5" />Print / Save as PDF</Button>
          <Button size="sm" variant="outline" onClick={() => download(`${base}.docx`, docx(), DOCX_TYPE)} data-testid="export-docx"><FileText className="h-4 w-4 mr-1.5" />Word (.docx)</Button>
          <Button size="sm" variant="outline" onClick={zip} disabled={zipping} data-testid="export-zip">{zipping ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <FileArchive className="h-4 w-4 mr-1.5" />}ZIP package</Button>
          <Button size="sm" variant="outline" onClick={() => download(`${base}.md`, md(), "text/markdown")}><Download className="h-4 w-4 mr-1.5" />Markdown</Button>
          <Button size="sm" variant="outline" onClick={() => download(`${base}-compliance.csv`, complianceCsv(items), "text/csv")}><Download className="h-4 w-4 mr-1.5" />Compliance CSV</Button>
        </div>
      </div>

      {attachments.length > 0 && (
        <div className="rounded-lg border bg-card p-4 text-sm space-y-2 print:hidden" data-testid="attachments">
          <div className="font-medium">Supporting documents for the ZIP</div>
          {g.approved_at ? (
            <>
              <p className="text-xs text-muted-foreground">These vault documents were matched to checklist items. Untick any you don't want in the package.</p>
              {attachments.map((a) => (
                <label key={a.id} className="flex items-center gap-2">
                  <Checkbox checked={include.includes(a.id)} onCheckedChange={(v) => setInclude((x) => (v ? [...x, a.id] : x.filter((y) => y !== a.id)))} />
                  <span>{a.file_name}</span><span className="text-xs text-muted-foreground">for “{a.requirement}”</span>
                </label>
              ))}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">{attachments.length} matched document{attachments.length === 1 ? "" : "s"} will be added to the ZIP once an Owner, Admin or Grant Manager approves the package. Until then the ZIP holds the documents Synara prepared.</p>
          )}
        </div>
      )}

      <article className="bg-card rounded-lg border p-8 space-y-6 print:border-0 print:p-0 text-sm leading-relaxed">
        <header className="space-y-1">
          {!g.approved_at && <div className="text-xs font-semibold tracking-widest text-amber-700" data-testid="draft-mark">DRAFT — NOT YET APPROVED BY YOUR TEAM</div>}
          <h1 className="font-serif text-2xl">{g.name}</h1>
          <div className="text-muted-foreground">{[g.funder, org].filter(Boolean).join(" · ")}</div>
          {g.deadline && <div>Deadline: {g.deadline}{plan.deadline_time ? ` ${plan.deadline_time.slice(0, 5)}` : ""}{plan.deadline_timezone ? ` (${plan.deadline_timezone})` : ""}</div>}
          {g.approved_at && <div className="text-emerald-700">Approved {g.approved_at.slice(0, 10)}</div>}
        </header>

        {sectionsFor(g.application_kind).filter((s) => (draft[s.key] ?? "").trim()).map((s) => (
          <section key={s.key}>
            <h2 className="font-serif text-lg mb-1">{s.label}</h2>
            <div className="whitespace-pre-wrap">{draft[s.key]}</div>
          </section>
        ))}

        {questions.length > 0 && (
          <section data-testid="package-questions">
            <h2 className="font-serif text-lg mb-1">{g.application_kind === "contract" ? "Proposal questions" : "Application questions"}</h2>
            {questions.map((q, i) => (
              <div key={q.id} className="mb-3">
                <div className="font-medium">{i + 1}. {q.question}</div>
                {q.limit && <div className="text-xs text-muted-foreground">Limit: {limitText(q.limit)} · this answer: {answerLength(q.answer, q.limit.type)} {q.limit.type}</div>}
                <div className="whitespace-pre-wrap mt-0.5">{(q.answer ?? "").trim() || <span className="italic text-muted-foreground">[Not answered yet]</span>}</div>
              </div>
            ))}
          </section>
        )}

        {(budget.lines ?? []).length > 0 && (
          <section>
            <h2 className="font-serif text-lg mb-1">{g.application_kind === "contract" ? "Pricing" : "Budget"}</h2>
            <div className="overflow-x-auto print:overflow-visible"><table className="w-full min-w-[28rem] text-left">
              <thead><tr className="border-b"><th className="py-1">Category</th><th>Description</th><th className="text-right">Amount</th><th className="pl-3">Basis</th></tr></thead>
              <tbody>
                {budget.lines!.map((l, i) => <tr key={i} className="border-b border-border/50"><td className="py-1">{BUDGET_LABEL[l.category]}</td><td>{l.description}</td><td className="text-right">{usd(l.amount)}</td><td className="pl-3">{l.basis}</td></tr>)}
                <tr className="font-semibold"><td className="py-1">Total</td><td /><td className="text-right">{usd(budgetTotal(budget))}</td><td /></tr>
              </tbody>
            </table></div>
          </section>
        )}

        {items.length > 0 && (
          <section>
            <h2 className="font-serif text-lg mb-1">Compliance checklist</h2>
            <div className="overflow-x-auto print:overflow-visible"><table className="w-full min-w-[28rem] text-left">
              <thead><tr className="border-b"><th className="py-1">Requirement</th><th>Required</th><th>Status</th><th>Source</th></tr></thead>
              <tbody>{items.map((i) => <tr key={i.id} className="border-b border-border/50 align-top"><td className="py-1 pr-2">{i.text}</td><td>{i.mandatory ? "Yes" : "No"}</td><td>{STATUS_LABEL[i.status]}</td><td>{ORIGIN_LABEL[i.origin]}</td></tr>)}</tbody>
            </table></div>
          </section>
        )}

        <section>
          <h2 className="font-serif text-lg mb-1">How to submit</h2>
          <div>Method: {METHOD_LABEL[plan.method ?? "unknown"]}</div>
          {url && <div>Official link: <a href={url} className="text-primary underline break-all" target="_blank" rel="noopener noreferrer">{url}</a></div>}
          {plan.email && <div>Submission email (stated in the official source): {plan.email}</div>}
          {plan.instructions && <p className="whitespace-pre-wrap mt-1">{plan.instructions}</p>}
        </section>
        <footer className="text-xs text-muted-foreground border-t pt-3"><img src="/brand/synara-logo-light.png" alt="SYNARA AI" className="mb-2 h-6 w-auto" />Prepared with SYNARA AI. Review every section against the official instructions before submitting. Text in [brackets] needs your information. Funders decide eligibility and awards; no outcome is guaranteed.</footer>
      </article>
    </div>
  );
}
