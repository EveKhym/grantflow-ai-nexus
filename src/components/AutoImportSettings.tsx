import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { fitChip } from "@/lib/statusStyles";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sparkles, Loader2 } from "lucide-react";
import { toast } from "sonner";

type MatchRow = {
  id: string;
  fit_score: number | null;
  fit_label: string | null;
  match_reason: string | null;
  promoted: boolean;
  created_at: string;
  grant_opportunities_raw: { title: string } | null;
};

const THRESHOLDS = [
  { value: "85", label: "Strong Fit only (85+)" },
  { value: "70", label: "Strong or Good Fit (70+)" },
  { value: "40", label: "Possible Fit and above (40+)" },
];

export function AutoImportSettings({
  companyId,
  enabled,
  minScore,
  onSaved,
}: {
  companyId: string;
  enabled: boolean;
  minScore: number;
  onSaved: () => void;
}) {
  const [on, setOn] = useState(enabled);
  const [score, setScore] = useState(String(minScore));
  const [running, setRunning] = useState(false);
  const [matches, setMatches] = useState<MatchRow[]>([]);

  useEffect(() => { setOn(enabled); setScore(String(minScore)); }, [enabled, minScore]);

  const loadMatches = async () => {
    const { data } = await supabase
      .from("opportunity_matches")
      .select("id, fit_score, fit_label, match_reason, promoted, created_at, grant_opportunities_raw(title)")
      .eq("company_id", companyId)
      .order("fit_score", { ascending: false })
      .limit(8);
    setMatches((data as unknown as MatchRow[]) ?? []);
  };
  useEffect(() => { loadMatches(); }, [companyId]);

  const save = async (patch: { auto_import_enabled?: boolean; auto_import_min_score?: number }) => {
    const { error } = await supabase.from("companies").update(patch).eq("id", companyId);
    if (error) { toast.error(error.message); return; }
    onSaved();
  };

  const runNow = async () => {
    setRunning(true);
    const { data, error } = await supabase.functions.invoke("grants-automatch", { body: { companyId } });
    setRunning(false);
    if (error) { toast.error("Matching failed. Try again in a moment."); return; }
    const d = data as { scored?: number; promoted?: number; skipped?: boolean };
    if (d?.skipped) { toast.info("A matching run is already in progress."); return; }
    toast.success(`Scored ${d?.scored ?? 0} opportunities, added ${d?.promoted ?? 0} to your pipeline.`);
    loadMatches();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-serif text-xl flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />Automatic grant matching
        </CardTitle>
        <CardDescription>
          New opportunities are scored against this profile. Anything at or above your threshold is added to the pipeline at the New stage.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="auto-import" className="font-normal">Auto-add matching grants to the pipeline</Label>
          <Switch id="auto-import" checked={on} onCheckedChange={(v) => { setOn(v); save({ auto_import_enabled: v }); }} />
        </div>

        <div className="flex items-center justify-between gap-4">
          <Label className="font-normal">Fit threshold</Label>
          <Select value={score} onValueChange={(v) => { setScore(v); save({ auto_import_min_score: Number(v) }); }}>
            <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
            <SelectContent>
              {THRESHOLDS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <Button onClick={runNow} disabled={running} variant="outline" size="sm">
          {running ? <><Loader2 className="h-4 w-4 mr-1.5 animate-spin" />Matching…</> : "Run matching now"}
        </Button>

        <div className="space-y-2">
          <div className="text-xs uppercase tracking-wider text-muted-foreground">Recent matches</div>
          {matches.length === 0 ? (
            <p className="text-sm text-muted-foreground italic">No opportunities scored yet.</p>
          ) : matches.map((m) => (
            <div key={m.id} className="rounded-md border border-border p-3 space-y-1">
              <div className="flex items-start justify-between gap-3">
                <div className="text-sm font-medium">{m.grant_opportunities_raw?.title ?? "Opportunity"}</div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant="outline" className={fitChip(m.fit_label) }>{m.fit_score ?? 0} · {m.fit_label}</Badge>
                  {m.promoted && <Badge className="bg-primary/10 text-primary border-primary/20">In pipeline</Badge>}
                </div>
              </div>
              {m.match_reason && <p className="text-xs text-muted-foreground">{m.match_reason}</p>}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
