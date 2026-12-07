import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Activity } from "lucide-react";
import { formatDistanceToNow, parseISO } from "date-fns";

type JobRow = { job: string; status: string; last_started_at: string; last_finished_at: string | null; overdue: boolean; stats: Record<string, unknown> | null; failures: unknown[] | null };
type SourceRow = { slug: string; name: string; enabled: boolean; schedule: string | null; last_success_at: string | null; last_error: string | null; consecutive_failures: number; attention: boolean };
type Health = { jobs: JobRow[]; sources: SourceRow[]; ai_usage_24h: Record<string, number> };

const ago = (iso: string | null) => (iso ? formatDistanceToNow(parseISO(iso), { addSuffix: true }) : "never");
const statusTone = (s: string) =>
  s === "ok" ? "bg-success/15 text-success" : s === "partial" || s === "running" ? "bg-warning/15 text-warning" : "bg-destructive/15 text-destructive";

/** Platform-admin view of the autonomous jobs (§9.5): last run of each scheduled job, sources needing attention, AI spend. */
export function JobHealthCard() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc("job_health").then(({ data, error: e }) => {
      if (e) setError(e.message);
      else setHealth(data as unknown as Health);
    });
  }, []);

  const attention = health?.sources.filter((s) => s.attention) ?? [];
  const ai = Object.entries(health?.ai_usage_24h ?? {});

  return (
    <Card className="border-hairline" data-testid="job-health">
      <CardHeader className="flex flex-row items-center gap-2">
        <Activity className="h-4 w-4 text-muted-foreground" />
        <CardTitle className="font-serif text-lg">Automation health</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {error && <p className="text-destructive">Couldn't load job health: {error}</p>}
        {!health && !error && <p className="text-muted-foreground">Loading…</p>}
        {health && (
          <>
            <div>
              <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Scheduled jobs</div>
              {health.jobs.length === 0 && <p className="text-muted-foreground">No job has run yet.</p>}
              <ul className="space-y-1">
                {health.jobs.map((j) => (
                  <li key={j.job} className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{j.job}</span>
                    <Badge variant="outline" className={statusTone(j.status)}>{j.status}</Badge>
                    {j.overdue && <Badge variant="outline" className="bg-destructive/15 text-destructive">overdue</Badge>}
                    <span className="text-muted-foreground">started {ago(j.last_started_at)}</span>
                    {j.stats && <span className="text-xs text-muted-foreground">{Object.entries(j.stats).map(([k, v]) => `${k}: ${v}`).join(" · ")}</span>}
                    {Array.isArray(j.failures) && j.failures.length > 0 && <span className="text-xs text-destructive">{j.failures.length} failure(s)</span>}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Sources needing attention ({attention.length} of {health.sources.length})
              </div>
              {attention.length === 0 ? (
                <p className="text-muted-foreground">All enabled sources are refreshing on schedule.</p>
              ) : (
                <ul className="space-y-1">
                  {attention.map((s) => (
                    <li key={s.slug}>
                      <span className="font-medium">{s.name}</span>{" "}
                      <span className="text-muted-foreground">— last success {ago(s.last_success_at)}{s.consecutive_failures > 0 ? `, ${s.consecutive_failures} failed run(s) in a row` : ""}</span>
                      {s.last_error && <div className="truncate text-xs text-destructive" title={s.last_error}>{s.last_error}</div>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">AI usage, last 24 hours (budget units)</div>
              {ai.length === 0 ? <p className="text-muted-foreground">None.</p> : (
                <p>{ai.map(([f, u]) => `${f}: ${u}`).join(" · ")}</p>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
