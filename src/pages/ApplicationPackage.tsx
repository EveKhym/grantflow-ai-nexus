// Exportable application package (§9.6): printable view (Save as PDF from the browser), Markdown and compliance CSV.
// Marked DRAFT until a person approves it; shows only the official submission route.
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import type { GrantRow } from "@/lib/db";
import { asBudget, asPlan, asRequirements, BUDGET_LABEL, budgetTotal, complianceCsv, METHOD_LABEL, ORIGIN_LABEL, packageMarkdown, sectionsFor, STATUS_LABEL, usd } from "@/lib/application";
import { safeHttpUrl } from "@/lib/url";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Download, Printer } from "lucide-react";

function download(name: string, text: string, type: string) {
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

  useEffect(() => {
    (async () => {
      if (!id) return;
      const { data } = await supabase.from("grants").select("*").eq("id", id).maybeSingle();
      setG(data);
      if (data) {
        const { data: c } = await supabase.from("companies").select("name").eq("id", data.company_id).maybeSingle();
        setOrg(c?.name ?? null);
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
  const base = g.name.slice(0, 60).replace(/[^\w-]+/g, "_");
  const md = () => packageMarkdown({ name: g.name, funder: g.funder, organization: org, kind: g.application_kind, deadline: g.deadline,
    draft, requirements: items, budget, plan, approvedAt: g.approved_at });
  const url = safeHttpUrl(plan.url ?? null);

  return (
    <div className="max-w-4xl space-y-4" data-testid="package">
      <div className="flex items-center justify-between gap-2 flex-wrap print:hidden">
        <Button asChild variant="ghost" size="sm"><Link to={`/grants/${g.id}`}><ArrowLeft className="h-4 w-4 mr-1.5" />Back to application</Link></Button>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4 mr-1.5" />Print / Save as PDF</Button>
          <Button size="sm" variant="outline" onClick={() => download(`${base}.md`, md(), "text/markdown")}><Download className="h-4 w-4 mr-1.5" />Markdown</Button>
          <Button size="sm" variant="outline" onClick={() => download(`${base}-compliance.csv`, complianceCsv(items), "text/csv")}><Download className="h-4 w-4 mr-1.5" />Compliance CSV</Button>
        </div>
      </div>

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

        {(budget.lines ?? []).length > 0 && (
          <section>
            <h2 className="font-serif text-lg mb-1">{g.application_kind === "contract" ? "Pricing" : "Budget"}</h2>
            <table className="w-full text-left">
              <thead><tr className="border-b"><th className="py-1">Category</th><th>Description</th><th className="text-right">Amount</th><th className="pl-3">Basis</th></tr></thead>
              <tbody>
                {budget.lines!.map((l, i) => <tr key={i} className="border-b border-border/50"><td className="py-1">{BUDGET_LABEL[l.category]}</td><td>{l.description}</td><td className="text-right">{usd(l.amount)}</td><td className="pl-3">{l.basis}</td></tr>)}
                <tr className="font-semibold"><td className="py-1">Total</td><td /><td className="text-right">{usd(budgetTotal(budget))}</td><td /></tr>
              </tbody>
            </table>
          </section>
        )}

        {items.length > 0 && (
          <section>
            <h2 className="font-serif text-lg mb-1">Compliance checklist</h2>
            <table className="w-full text-left">
              <thead><tr className="border-b"><th className="py-1">Requirement</th><th>Required</th><th>Status</th><th>Source</th></tr></thead>
              <tbody>{items.map((i) => <tr key={i.id} className="border-b border-border/50 align-top"><td className="py-1 pr-2">{i.text}</td><td>{i.mandatory ? "Yes" : "No"}</td><td>{STATUS_LABEL[i.status]}</td><td>{ORIGIN_LABEL[i.origin]}</td></tr>)}</tbody>
            </table>
          </section>
        )}

        <section>
          <h2 className="font-serif text-lg mb-1">How to submit</h2>
          <div>Method: {METHOD_LABEL[plan.method ?? "unknown"]}</div>
          {url && <div>Official link: <a href={url} className="text-primary underline break-all" target="_blank" rel="noopener noreferrer">{url}</a></div>}
          {plan.email && <div>Submission email (stated in the official source): {plan.email}</div>}
          {plan.instructions && <p className="whitespace-pre-wrap mt-1">{plan.instructions}</p>}
        </section>
        <footer className="text-xs text-muted-foreground border-t pt-3">Prepared with SYNARA AI. Review every section against the official instructions before submitting. Text in [brackets] needs your information. Funders decide eligibility and awards; no outcome is guaranteed.</footer>
      </article>
    </div>
  );
}
