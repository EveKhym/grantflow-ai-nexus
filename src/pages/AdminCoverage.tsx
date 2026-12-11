// Source coverage dashboard (platform admins): what the catalog covers today, state by state, and how each source category
// is doing. A state is "covered" only when a state or local source for it is switched on and succeeded in the last 48 hours;
// nationwide coverage is shown as demonstrated only when every state is covered.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { usePlatformAdmin } from "@/hooks/usePlatformAdmin";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type StateRow = { state: string; sources: number; enabled: number; healthy: number; open_grants: number; open_contracts: number; covered: boolean };
type CatRow = { category: string; sources: number; enabled: number; healthy: number; failing: number; needs_key: number; needs_permission: number; open_listings: number };
type Job = { job: string; status: string; started_at: string; finished_at: string | null; error: string | null };
type Report = {
  generated_at: string; states_total: number; states_covered: number; nationwide_demonstrated: boolean; open_total: number;
  national_open: { grants: number; contracts: number }; by_state: StateRow[]; by_category: CatRow[]; jobs: Job[];
};

const CAT: Record<string, string> = { federal: "Federal", state: "State", local: "Local government", foundation: "Foundations", corporate: "Corporate",
  individual: "Individual", user_submitted: "Submitted by users", commercial_database: "Commercial databases" };

export default function AdminCoverage() {
  const { isAdmin, loading: adminLoading } = usePlatformAdmin();
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = async () => {
    const { data, error } = await supabase.rpc("coverage_report");
    if (error) setErr(error.message); else setR(data as unknown as Report);
  };
  useEffect(() => { if (isAdmin) load(); }, [isAdmin]);

  if (adminLoading) return <div className="h-40 animate-pulse bg-card rounded-lg" />;
  if (!isAdmin) return <Card><CardContent className="p-8 text-center text-muted-foreground">Platform admins only.</CardContent></Card>;
  if (err) return <Card><CardContent className="p-8 text-center text-destructive">{err}</CardContent></Card>;
  if (!r) return <div className="h-40 animate-pulse bg-card rounded-lg" />;

  const covered = r.by_state.filter((s) => s.covered);
  return (
    <div className="space-y-6 max-w-6xl" data-testid="admin-coverage">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-serif text-3xl font-semibold">Source coverage</h1>
          <p className="text-sm text-muted-foreground mt-1">Generated {new Date(r.generated_at).toLocaleString()}. Manage sources in the <Link to="/admin/sources" className="text-primary">Source registry</Link>.</p>
        </div>
        <Button variant="outline" size="sm" onClick={load}>Refresh</Button>
      </div>

      <div className="grid sm:grid-cols-4 gap-3">
        <Card><CardContent className="p-4"><div className="text-3xl font-serif" data-testid="states-covered">{r.states_covered}/{r.states_total}</div><div className="text-xs text-muted-foreground">states with a healthy state or local source</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-3xl font-serif">{r.open_total.toLocaleString()}</div><div className="text-xs text-muted-foreground">open listings in the catalog</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-3xl font-serif">{(r.national_open.grants + r.national_open.contracts).toLocaleString()}</div><div className="text-xs text-muted-foreground">open nationwide listings ({r.national_open.grants} grants, {r.national_open.contracts} contracts)</div></CardContent></Card>
        <Card className={r.nationwide_demonstrated ? "border-emerald-500/50" : "border-amber-500/50"}>
          <CardContent className="p-4">
            <div className="font-medium" data-testid="nationwide">{r.nationwide_demonstrated ? "Nationwide coverage demonstrated" : "Not nationwide yet"}</div>
            <div className="text-xs text-muted-foreground">{r.nationwide_demonstrated ? "Every state has a healthy source." : "Don't advertise nationwide coverage until every state is covered."}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-lg">By state</CardTitle><CardDescription>Green: covered. Amber: a source exists but isn't on or hasn't succeeded in 48 hours. Grey: no state or local source yet. Federal listings apply everywhere and are counted above.</CardDescription></CardHeader>
        <CardContent>
          <div className="grid gap-1.5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(64px, 1fr))" }}>
            {r.by_state.map((s) => (
              <div key={s.state} data-testid={`state-${s.state}`} data-covered={s.covered}
                title={`${s.state}: ${s.sources} sources, ${s.enabled} on, ${s.healthy} healthy; ${s.open_grants} open grants, ${s.open_contracts} open contracts`}
                className={`rounded-md border p-1.5 text-center text-xs ${s.covered ? "bg-emerald-500/15 border-emerald-500/40" : s.sources > 0 ? "bg-amber-500/10 border-amber-500/40" : "bg-muted/40 text-muted-foreground"}`}>
                <div className="font-semibold">{s.state}</div>
                <div>{s.open_grants + s.open_contracts}</div>
              </div>
            ))}
          </div>
          {covered.length > 0 && <p className="text-xs text-muted-foreground mt-3">Covered: {covered.map((s) => s.state).join(", ")}.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-lg">By source type</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted-foreground"><th className="py-1.5">Type</th><th>Sources</th><th>On</th><th>Healthy</th><th>Failing</th><th>Waiting for key</th><th>Needs permission</th><th>Open listings</th></tr></thead>
            <tbody>
              {r.by_category.map((c) => (
                <tr key={c.category} className="border-t">
                  <td className="py-1.5">{CAT[c.category] ?? c.category}</td><td>{c.sources}</td><td>{c.enabled}</td><td>{c.healthy}</td>
                  <td className={c.failing ? "text-destructive" : ""}>{c.failing}</td><td>{c.needs_key}</td><td>{c.needs_permission}</td><td>{c.open_listings.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-lg">Scheduled jobs</CardTitle><CardDescription>Latest run of each job (they run inside the database, independent of anyone being online).</CardDescription></CardHeader>
        <CardContent className="text-sm">
          <ul className="divide-y">
            {r.jobs.map((j) => (
              <li key={j.job} className="py-1.5 flex items-center justify-between gap-2">
                <span>{j.job}</span>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  {new Date(j.started_at).toLocaleString()}
                  <Badge variant="outline" className={j.status === "ok" ? "text-emerald-700" : j.status === "failed" ? "text-destructive" : ""}>{j.status}</Badge>
                </span>
              </li>
            ))}
            {r.jobs.length === 0 && <li className="py-2 text-muted-foreground">No job has run yet.</li>}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
