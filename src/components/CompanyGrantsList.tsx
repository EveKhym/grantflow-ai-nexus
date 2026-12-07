import { useEffect, useState } from "react";
import type { GrantRow } from "@/lib/db";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Plus, ArrowRight, Calendar, DollarSign } from "lucide-react";
import { format, parseISO } from "date-fns";

const STAGE_LABELS: Record<string, string> = {
  new: "New", reviewing: "Reviewing", preparing_documents: "Preparing Docs", drafting_application: "Drafting",
  ready_for_review: "Ready for Review", submitted: "Submitted", follow_up_needed: "Follow-up",
  approved: "Approved", rejected: "Rejected", archived: "Archived",
};

export function CompanyGrantsList({ companyId }: { companyId: string }) {
  const [grants, setGrants] = useState<GrantRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.from("grants").select("*").eq("company_id", companyId).order("deadline", { ascending: true }).then(({ data }) => {
      setGrants(data ?? []); setLoading(false);
    });
  }, [companyId]);

  if (loading) return <div className="h-32 animate-pulse bg-card rounded-lg" />;

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button asChild className="gradient-brand text-primary-foreground hover:opacity-90">
          <Link to={`/grants?company=${companyId}`}><Plus className="h-4 w-4 mr-1.5" />Add grant</Link>
        </Button>
      </div>
      {grants.length === 0 ? (
        <Card className="border-dashed border-2"><CardContent className="p-12 text-center text-muted-foreground">No grants yet for this company.</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {grants.map((g) => (
            <Link key={g.id} to={`/grants/${g.id}`}>
              <Card className="border-hairline hover:border-primary/30 transition cursor-pointer">
                <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate">{g.name}</div>
                    <div className="text-xs text-muted-foreground flex gap-3 mt-0.5 flex-wrap">
                      {g.funder && <span>{g.funder}</span>}
                      {g.deadline && <span className="flex items-center gap-1"><Calendar className="h-3 w-3" />{format(parseISO(g.deadline), "MMM d, yyyy")}</span>}
                      {g.amount && <span className="flex items-center gap-1"><DollarSign className="h-3 w-3" />{Number(g.amount).toLocaleString()}</span>}
                    </div>
                  </div>
                  <Badge variant="outline">{STAGE_LABELS[g.stage]}</Badge>
                  <ArrowRight className="h-4 w-4 text-muted-foreground" />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
