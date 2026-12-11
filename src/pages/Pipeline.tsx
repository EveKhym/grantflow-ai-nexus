import { useEffect, useState } from "react";
import type { GrantWithCompany } from "@/lib/db";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Calendar } from "lucide-react";
import { format, parseISO } from "date-fns";
import { stageChip, fitChip } from "@/lib/statusStyles";

const STAGES = [
  ["new","New"],["reviewing","Reviewing"],["preparing_documents","Preparing Docs"],
  ["drafting_application","Drafting"],["ready_for_review","Ready for Review"],
  ["submitted","Submitted"],["follow_up_needed","Follow-up"],
  ["approved","Approved"],["rejected","Rejected"],["archived","Archived"],
] as const;

export default function Pipeline() {
  const [grants, setGrants] = useState<GrantWithCompany[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.from("grants").select("*, companies(name)").order("deadline", { ascending: true }).then(({ data }) => {
      setGrants(data ?? []); setLoading(false);
    });
  }, []);

  return (
    <div className="space-y-6 max-w-[1400px]">
      <div>
        <h1 className="font-serif text-3xl font-semibold">Grant Pipeline</h1>
        <p className="text-muted-foreground text-sm mt-1">Track every grant from discovery to approval.</p>
      </div>

      {loading ? <div className="h-64 bg-card rounded-lg animate-pulse" /> : (
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 overflow-x-auto">
          {STAGES.map(([stage, label]) => {
            const items = grants.filter(g => g.stage === stage);
            return (
              <div key={stage} className="space-y-2 min-w-[220px]">
                <div className="flex items-center justify-between px-1">
                  <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</div>
                  <Badge variant="outline" className={`text-xs ${stageChip(stage)}`}>{items.length}</Badge>
                </div>
                <div className="space-y-2">
                  {items.length === 0 && <div className="text-xs text-muted-foreground italic px-1">Empty</div>}
                  {items.map(g => (
                    <Link key={g.id} to={`/grants/${g.id}`}>
                      <Card className="border-hairline hover:border-primary/40 transition cursor-pointer">
                        <CardContent className="p-3 space-y-1.5">
                          <div className="font-medium text-sm leading-tight line-clamp-2">{g.name}</div>
                          <div className="text-xs text-muted-foreground">{g.companies?.name}</div>
                          {g.fit_label && <Badge variant="outline" className={`text-[10px] ${fitChip(g.fit_label)}`}>{g.fit_label}</Badge>}
                          {g.deadline && <div className="text-xs text-primary flex items-center gap-1"><Calendar className="h-3 w-3" />{format(parseISO(g.deadline), "MMM d")}</div>}
                        </CardContent>
                      </Card>
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
