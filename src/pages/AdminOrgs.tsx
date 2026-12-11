import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { usePlatformAdmin } from "@/hooks/usePlatformAdmin";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { STAGE_LABELS, stageChip, tierChip } from "@/lib/statusStyles";
import { format, parseISO } from "date-fns";
import { ShieldAlert } from "lucide-react";
import { BRAND } from "@/lib/brand";
import { JobHealthCard } from "@/components/JobHealthCard";

type Row = {
  id: string;
  name: string;
  created_at: string;
  niche: string | null;
  focus_categories: string[] | null;
  owner_id: string;
  plan_tier: string;
  subscription_status: string;
  matched: number;
  submitted: number;
  stages: Record<string, number>;
  lastActivity: string | null;
};

export default function AdminOrgs() {
  const { isAdmin, loading: adminLoading } = usePlatformAdmin();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");

  useEffect(() => {
    if (!isAdmin) { setLoading(false); return; }
    const load = async () => {
      setLoading(true);
      const [companiesRes, grantsRes, profilesRes, matchesRes] = await Promise.all([
        supabase.from("companies").select("id, name, created_at, niche, focus_categories, owner_id, updated_at"),
        supabase.from("grants").select("id, company_id, stage, created_at, updated_at"),
        supabase.from("profiles").select("id, email, plan_tier, subscription_status"),
        supabase.from("opportunity_matches").select("id, company_id, created_at"),
      ]);

      const grants = grantsRes.data ?? [];
      const matches = matchesRes.data ?? [];
      const profiles = profilesRes.data ?? [];

      const out: Row[] = (companiesRes.data ?? []).map((c) => {
        const cg = grants.filter((g) => g.company_id === c.id);
        const stages: Record<string, number> = {};
        cg.forEach((g) => { stages[g.stage] = (stages[g.stage] ?? 0) + 1; });
        const cm = matches.filter((m) => m.company_id === c.id);
        const profile = profiles.find((p) => p.id === c.owner_id);
        const times = [c.updated_at, ...cg.map((g) => g.updated_at), ...cm.map((m) => m.created_at)]
          .filter(Boolean)
          .sort();
        return {
          id: c.id,
          name: c.name,
          created_at: c.created_at,
          niche: c.niche,
          focus_categories: c.focus_categories,
          owner_id: c.owner_id,
          plan_tier: profile?.plan_tier ?? "none",
          subscription_status: profile?.subscription_status ?? "inactive",
          matched: cm.length || cg.length,
          submitted: cg.filter((g) => ["submitted", "follow_up_needed", "approved", "rejected"].includes(g.stage)).length,
          stages,
          lastActivity: times.length ? times[times.length - 1] : null,
        };
      });
      out.sort((a, b) => (b.lastActivity ?? "").localeCompare(a.lastActivity ?? ""));
      setRows(out);
      setLoading(false);
    };
    load();
  }, [isAdmin]);

  const filtered = useMemo(
    () => rows.filter(r => !q || r.name.toLowerCase().includes(q.toLowerCase()) || (r.niche ?? "").toLowerCase().includes(q.toLowerCase())),
    [rows, q],
  );

  if (adminLoading) return <div className="h-40 animate-pulse rounded-lg bg-card" />;

  if (!isAdmin) {
    return (
      <Card className="mx-auto mt-10 max-w-lg">
        <CardContent className="space-y-2 p-10 text-center">
          <ShieldAlert className="mx-auto h-8 w-8 text-muted-foreground" />
          <h1 className="font-serif text-xl">Internal access only</h1>
          <p className="text-sm text-muted-foreground">This dashboard is restricted to the {BRAND.product} team.</p>
        </CardContent>
      </Card>
    );
  }

  const totals = filtered.reduce(
    (a, r) => ({ matched: a.matched + r.matched, submitted: a.submitted + r.submitted }),
    { matched: 0, submitted: 0 },
  );

  return (
    <div className="max-w-7xl space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-semibold">Org accountability</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Internal view: matched vs. actually submitted, per organization.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "Organizations", value: filtered.length },
          { label: "Grants matched", value: totals.matched },
          { label: "Reached Submitted", value: totals.submitted },
          { label: "Submit rate", value: totals.matched ? `${Math.round((totals.submitted / totals.matched) * 100)}%` : "—" },
        ].map(k => (
          <Card key={k.label} className="border-hairline">
            <CardContent className="p-4">
              <div className="font-serif text-3xl">{k.value}</div>
              <div className="mt-1 text-xs text-muted-foreground">{k.label}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <JobHealthCard />

      <Card className="border-hairline">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="font-serif text-lg">All organizations</CardTitle>
          <Input className="max-w-xs" placeholder="Search org or niche..." value={q} onChange={e => setQ(e.target.value)} />
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {loading ? (
            <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-10 animate-pulse rounded bg-muted/40" />)}</div>
          ) : filtered.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No organizations yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Organization</TableHead>
                  <TableHead>Signed up</TableHead>
                  <TableHead>Niche / focus</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead className="text-right">Matched</TableHead>
                  <TableHead className="text-right">Submitted</TableHead>
                  <TableHead>Pipeline</TableHead>
                  <TableHead>Last activity</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map(r => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{r.name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{format(parseISO(r.created_at), "MMM d, yyyy")}</TableCell>
                    <TableCell className="max-w-[200px] text-sm">
                      {r.niche ?? (r.focus_categories?.length ? r.focus_categories.join(", ") : <span className="text-muted-foreground">Not set</span>)}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <Badge variant="outline" className={tierChip(r.plan_tier)}>{r.plan_tier}</Badge>
                        <span className="text-[11px] text-muted-foreground">{r.subscription_status}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-medium">{r.matched}</TableCell>
                    <TableCell className="text-right font-medium">{r.submitted}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {Object.entries(r.stages).map(([s, n]) => (
                          <Badge key={s} variant="outline" className={`${stageChip(s)} text-[10px]`}>
                            {STAGE_LABELS[s] ?? s} {n}
                          </Badge>
                        ))}
                        {Object.keys(r.stages).length === 0 && <span className="text-xs text-muted-foreground">—</span>}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {r.lastActivity ? format(parseISO(r.lastActivity), "MMM d, yyyy") : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
