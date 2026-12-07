import { useEffect, useState } from "react";
import type { GrantWithCompany } from "@/lib/db";
import { UpgradeCTA } from "@/components/UpgradeCTA";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useCompanies } from "@/contexts/CompanyContext";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Search, Calendar, DollarSign, Sparkles, Upload } from "lucide-react";
import { format, parseISO } from "date-fns";
import { GrantDialog } from "@/components/GrantDialog";
import { BulkImportDialog } from "@/components/BulkImportDialog";
import { STAGE_LABELS, stageChip, fitChip } from "@/lib/statusStyles";


export default function Grants() {
  const { companies, activeCompany } = useCompanies();
  const [params] = useSearchParams();
  const [grants, setGrants] = useState<GrantWithCompany[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [filter, setFilter] = useState({ search: "", company: params.get("company") ?? "all", stage: "all" });

  const load = async () => {
    setLoading(true);
    let q = supabase.from("grants").select("*, companies(name)").order("deadline", { ascending: true });
    if (filter.company !== "all") q = q.eq("company_id", filter.company);
    const { data } = await q;
    setGrants(data ?? []);
    setLoading(false);
  };
  useEffect(() => { load(); }, [filter.company]);

  const filtered = grants.filter(g =>
    (filter.stage === "all" || g.stage === filter.stage) &&
    (!filter.search || g.name.toLowerCase().includes(filter.search.toLowerCase()) || g.funder?.toLowerCase().includes(filter.search.toLowerCase()))
  );

  if (companies.length === 0) {
    return (
      <Card className="max-w-lg mx-auto mt-12"><CardContent className="p-8 text-center space-y-3">
        <p>Add a company first before tracking grants.</p>
        <Button asChild><Link to="/companies">Add company</Link></Button>
      </CardContent></Card>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-serif text-3xl font-semibold">My Grants</h1>
          <p className="text-muted-foreground text-sm mt-1">Opportunities your companies are tracking. Find new ones in <Link to="/discover" className="text-primary underline">Discover Funding</Link>.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <Upload className="h-4 w-4 mr-1.5" />Bulk import
          </Button>
          <Button onClick={() => setOpen(true)} className="gradient-brand text-primary-foreground hover:opacity-90">
            <Plus className="h-4 w-4 mr-1.5" />Add grant
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search grants..." value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} />
        </div>
        <Select value={filter.company} onValueChange={(v) => setFilter({ ...filter, company: v })}>
          <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All companies</SelectItem>
            {companies.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filter.stage} onValueChange={(v) => setFilter({ ...filter, stage: v })}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All stages</SelectItem>
            {Object.entries(STAGE_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {loading ? <div className="grid md:grid-cols-2 gap-3">{Array.from({length:4}).map((_,i)=><div key={i} className="h-32 bg-card rounded-lg animate-pulse" />)}</div> :
       filtered.length === 0 ? (
        <Card className="border-dashed border-2"><CardContent className="p-12 text-center text-muted-foreground">
          {grants.length === 0 ? "No grants yet. Add your first opportunity." : "No grants match those filters."}
        </CardContent></Card>
      ) : (
        <div className="grid md:grid-cols-2 gap-3">
          {filtered.map((g) => (
            <Link key={g.id} to={`/grants/${g.id}`}>
              <Card className="border-hairline hover:border-primary/40 hover:shadow-brand transition cursor-pointer h-full">
                <CardContent className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-serif text-lg leading-tight">{g.name}</h3>
                      {g.funder && <p className="text-sm text-muted-foreground mt-0.5">{g.funder}</p>}
                    </div>
                    <Badge variant="outline" className={stageChip(g.stage)}>{STAGE_LABELS[g.stage]}</Badge>
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                    {g.amount && <span className="flex items-center gap-1"><DollarSign className="h-3 w-3" />{Number(g.amount).toLocaleString()}</span>}
                    {g.deadline && <span className="flex items-center gap-1"><Calendar className="h-3 w-3" />{format(parseISO(g.deadline), "MMM d, yyyy")}</span>}
                    <span>{g.companies?.name}</span>
                  </div>
                  {g.fit_label && (
                    <Badge variant="outline" className={fitChip(g.fit_label)}><Sparkles className="h-3 w-3 mr-1" />{g.fit_label}{g.fit_score ? ` · ${g.fit_score}` : ""}</Badge>
                  )}
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <UpgradeCTA
        title="Getting more matches than your team can work?"
        body="Upgrade for more company profiles, team seats, and priority AI matching throughput."
        className="mt-2"
      />

      <GrantDialog open={open} onOpenChange={setOpen} defaultCompanyId={filter.company !== "all" ? filter.company : activeCompany?.id} onSaved={load} />
      <BulkImportDialog open={importOpen} onOpenChange={setImportOpen} onImported={load} />
    </div>
  );
}
