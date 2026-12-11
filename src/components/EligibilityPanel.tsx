// Personalized eligibility checklist for one opportunity (§8.10, §9.4). Deterministic: computed by assess_eligibility from
// published requirements and the selected profile's confirmed facts. Never a guarantee of an award.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Company } from "@/contexts/CompanyContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertCircle, CheckCircle2, CircleDashed, ExternalLink, HelpCircle, Info, Loader2, XCircle } from "lucide-react";
import { safeUrl } from "@/lib/catalog";
import { CHECK_META, type CheckStatus, type Eligibility, OVERALL_META } from "@/lib/profile";

const ICON: Record<CheckStatus, typeof CheckCircle2> = {
  pass: CheckCircle2, fail: XCircle, action_needed: AlertCircle, needs_confirmation: HelpCircle, info: Info, not_applicable: CircleDashed,
};

export function EligibilityPanel({ opportunityId, companies, defaultCompanyId }: { opportunityId: string; companies: Company[]; defaultCompanyId?: string | null }) {
  const [companyId, setCompanyId] = useState<string | null>(defaultCompanyId ?? companies[0]?.id ?? null);
  useEffect(() => { if (!companyId && companies[0]) setCompanyId(defaultCompanyId ?? companies[0].id); }, [companies, companyId, defaultCompanyId]);

  const q = useQuery({
    queryKey: ["assess_eligibility", companyId, opportunityId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("assess_eligibility", { _company_id: companyId!, _opportunity_id: opportunityId });
      if (error) throw error;
      return (data as unknown as Eligibility | null) ?? null;
    },
  });

  if (companies.length === 0) {
    return (
      <Card className="border-hairline" data-testid="eligibility">
        <CardHeader className="pb-2"><CardTitle className="text-base">Can you apply?</CardTitle></CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          <Link to="/companies" className="text-primary hover:underline">Add an organization or individual profile</Link> to get a personal eligibility checklist.
        </CardContent>
      </Card>
    );
  }

  const r = q.data;

  return (
    <Card className="border-hairline" data-testid="eligibility">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <CardTitle className="text-base">Can you apply?</CardTitle>
          {companies.length > 1 && (
            <Select value={companyId ?? ""} onValueChange={setCompanyId}>
              <SelectTrigger className="w-64 h-8" aria-label="Check eligibility for"><SelectValue /></SelectTrigger>
              <SelectContent>{companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {q.isLoading && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
        {q.isError && <p className="text-destructive">Couldn't check eligibility: {(q.error as Error).message}</p>}
        {r && <EligibilityChecklist r={r} companyId={companyId} />}
        {!q.isLoading && !q.isError && !r && <p className="text-muted-foreground">You don't have access to that profile.</p>}
      </CardContent>
    </Card>
  );
}

/** The checklist body for one eligibility result (catalog listing or private import). */
export function EligibilityChecklist({ r, companyId }: { r: Eligibility; companyId: string | null }) {
  const meta = OVERALL_META[r.overall];
  const order: CheckStatus[] = ["fail", "action_needed", "needs_confirmation", "pass", "info", "not_applicable"];
  const checks = [...r.checks].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 flex-wrap">
        <Badge variant="outline" className={meta.chip} data-testid="eligibility-overall" data-overall={r.overall}>{meta.label}</Badge>
        <span className="text-muted-foreground">{meta.help}</span>
      </div>
      {!r.profile_complete && (
        <p className="text-xs rounded-md bg-muted/50 p-2">
          The funding profile is incomplete, so some checks can't be decided.{" "}
          <Link to={`/companies/${companyId}`} className="text-primary hover:underline">Complete the profile</Link>.
        </p>
      )}
      <ul className="divide-y divide-border">
        {checks.map((c) => {
          const Icon = ICON[c.status];
          const url = safeUrl(c.action_url ?? null);
          return (
            <li key={c.key} className="py-2 flex gap-3" data-testid={`check-${c.key}`} data-status={c.status}>
              <Icon className={`h-4 w-4 mt-0.5 shrink-0 ${CHECK_META[c.status].tone}`} aria-label={CHECK_META[c.status].label} />
              <div className="min-w-0">
                <div className="font-medium">{c.label} <span className={`text-xs font-normal ${CHECK_META[c.status].tone}`}>· {CHECK_META[c.status].label}</span></div>
                <div className="text-muted-foreground">{c.detail}</div>
                {url && <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline inline-flex items-center gap-1">Official registration page<ExternalLink className="h-3 w-3" /></a>}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">{r.note} The funder decides eligibility and awards; confirm on the official listing.</p>
    </div>
  );
}
