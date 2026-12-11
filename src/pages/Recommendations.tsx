// Recommendations and the daily briefing for the active organization or individual (§9.5, §9.6). Stored by the daily
// matching job; a profile can also refresh on demand. Every item links to the opportunity page and from there to the
// issuer's own destination. Suggestions only: funders decide eligibility and awards.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useCompanies } from "@/contexts/CompanyContext";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Bookmark, BookmarkCheck, CalendarClock, ExternalLink, EyeOff, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { deadlineText, formatAward, safeUrl, solicitationShort, todayIso, type SearchItem } from "@/lib/catalog";
import { type Briefing, type BriefingItem, isNew, isPursuable, type MatchRow, type MatchStatus, sortMatches, TIER_META } from "@/lib/matching";

// funding_opportunities is not in the generated types (it is read through RPCs elsewhere); RLS still applies.
type UntypedClient = { from: (t: string) => { select: (c: string) => { in: (col: string, v: string[]) => Promise<{ data: unknown[] | null }> } } };

type Opp = Pick<SearchItem, "id" | "title" | "provider_name" | "opportunity_kind" | "solicitation_type" | "close_date" | "is_rolling"
  | "verification_status" | "amount_min" | "amount_max" | "total_funding">;
type Tab = "all" | "grant" | "contract";

export default function Recommendations() {
  const { activeCompany, companies } = useCompanies();
  const companyId = activeCompany?.id ?? companies[0]?.id ?? null;
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("all");
  const [showHidden, setShowHidden] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const today = todayIso();

  const data = useQuery({
    queryKey: ["recommendations", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const [{ data: matches, error }, { data: briefings }] = await Promise.all([
        supabase.from("profile_matches").select("*").eq("company_id", companyId!).eq("is_current", true),
        supabase.from("daily_briefings").select("*").eq("company_id", companyId!).order("briefing_date", { ascending: false }).limit(1),
      ]);
      if (error) throw error;
      const ids = (matches ?? []).map((m) => m.opportunity_id);
      const { data: opps } = ids.length
        ? await (supabase as unknown as UntypedClient).from("funding_opportunities").select("id,title,provider_name,opportunity_kind,solicitation_type,close_date,is_rolling,verification_status,amount_min,amount_max,total_funding").in("id", ids)
        : { data: [] };
      const byId = new Map(((opps ?? []) as Opp[]).map((o) => [o.id, o]));
      return {
        rows: (matches ?? []).map((m) => ({ ...(m as unknown as MatchRow), opp: byId.get(m.opportunity_id) })).filter((r) => r.opp),
        briefing: (briefings?.[0]?.content ?? null) as Briefing | null,
      };
    },
  });

  const rows = useMemo(() => {
    const list = (data.data?.rows ?? []).filter((r) => (tab === "all" || r.opp!.opportunity_kind === tab) && (showHidden || r.status !== "dismissed"));
    return sortMatches(list, (r) => r.opp!.close_date);
  }, [data.data, tab, showHidden]);

  const refresh = async () => {
    if (!companyId) return;
    setRefreshing(true);
    const { data: res, error } = await supabase.rpc("refresh_my_matches", { _company_id: companyId });
    setRefreshing(false);
    if (error) { toast.error(error.message); return; }
    const r = res as { refreshed: boolean; reason?: string };
    if (!r.refreshed) toast.info(r.reason ?? "Already up to date"); else toast.success("Recommendations updated");
    qc.invalidateQueries({ queryKey: ["recommendations", companyId] });
  };

  const setStatus = async (opportunityId: string, status: MatchStatus) => {
    const { error } = await supabase.from("profile_matches").update({ status }).eq("company_id", companyId!).eq("opportunity_id", opportunityId);
    if (error) { toast.error(error.message); return; }
    qc.setQueryData(["recommendations", companyId], (old: typeof data.data) =>
      old ? { ...old, rows: old.rows.map((r) => (r.opportunity_id === opportunityId ? { ...r, status } : r)) } : old);
  };

  if (!companyId) {
    return (
      <Card className="max-w-lg mx-auto mt-12"><CardContent className="p-8 text-center space-y-3">
        <p>Add an organization or individual profile to get recommendations.</p>
        <Button asChild><Link to="/companies">Add a profile</Link></Button>
      </CardContent></Card>
    );
  }

  const b = data.data?.briefing;
  const counts = { all: data.data?.rows.length ?? 0, grant: 0, contract: 0 };
  for (const r of data.data?.rows ?? []) counts[r.opp!.opportunity_kind as "grant" | "contract"]++;

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-serif text-3xl font-semibold">Recommendations</h1>
          <p className="text-muted-foreground mt-1">For <span className="font-medium text-foreground">{activeCompany?.name ?? companies[0]?.name}</span>, from its funding profile and the verified catalog. Updated every morning.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild><Link to={`/companies/${companyId}`}>Edit funding profile</Link></Button>
          <Button onClick={refresh} disabled={refreshing}>{refreshing ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1.5" />}Refresh now</Button>
        </div>
      </div>

      {data.isLoading && <div className="h-40 animate-pulse bg-card rounded-lg" />}
      {data.isError && <p className="text-destructive">Couldn't load recommendations: {(data.error as Error).message}</p>}

      {b && <BriefingCard b={b} today={today} />}

      {data.data && data.data.rows.length === 0 && (
        <Card className="border-dashed border-2"><CardContent className="p-10 text-center text-muted-foreground space-y-2">
          <Sparkles className="h-6 w-6 mx-auto" />
          <p>No recommendations yet. Complete the funding profile (services, location, codes), then refresh.</p>
        </CardContent></Card>
      )}

      {data.data && data.data.rows.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
              <TabsList>
                <TabsTrigger value="all">All Opportunities ({counts.all})</TabsTrigger>
                <TabsTrigger value="grant">Grants ({counts.grant})</TabsTrigger>
                <TabsTrigger value="contract">Contracts &amp; Projects ({counts.contract})</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="flex items-center gap-2"><Switch id="show-hidden" checked={showHidden} onCheckedChange={setShowHidden} /><Label htmlFor="show-hidden">Show dismissed</Label></div>
          </div>
          <div className="space-y-3" data-testid="match-list">
            {rows.map((r) => <MatchCard key={r.opportunity_id} r={r} opp={r.opp!} today={today} onStatus={setStatus} />)}
          </div>
        </>
      )}
      <p className="text-xs text-muted-foreground">Recommendations are suggestions from your profile and each listing's published requirements. Funders decide eligibility and awards; confirm details on the official listing.</p>
    </div>
  );
}

function BriefingCard({ b, today }: { b: Briefing; today: string }) {
  const item = (i: BriefingItem) => (
    <li key={i.opportunity_id} className="flex items-baseline justify-between gap-3">
      <Link to={`/discover/${i.opportunity_id}`} className="hover:underline min-w-0 truncate" title={i.title}>{i.title}</Link>
      <span className="text-xs text-muted-foreground shrink-0">{i.close_date ? deadlineText({ close_date: i.close_date, is_rolling: false, verification_status: "verified_open" }, today) : "No deadline"}</span>
    </li>
  );
  return (
    <Card className="border-brand shadow-elegant" data-testid="briefing">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Today's briefing <span className="text-muted-foreground font-normal">· {new Date(b.date + "T12:00:00").toLocaleDateString(undefined, { month: "long", day: "numeric" })}</span></CardTitle>
        <CardDescription>
          {Object.entries(b.counts ?? {}).filter(([t]) => isPursuable(t as keyof typeof TIER_META)).sort(([a], [c]) => TIER_META[a as keyof typeof TIER_META].rank - TIER_META[c as keyof typeof TIER_META].rank)
            .map(([t, n]) => `${n} ${TIER_META[t as keyof typeof TIER_META].label.toLowerCase()}`).join(" · ") || "No current recommendations"}
          {b.new.length > 0 && ` · ${b.new.length} new`}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid md:grid-cols-3 gap-6 text-sm">
        <div data-testid="briefing-ready">
          <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2">Ready to apply</div>
          {b.ready_to_apply.length ? <ul className="space-y-1.5">{b.ready_to_apply.slice(0, 6).map(item)}</ul>
            : <p className="text-muted-foreground">Nothing is fully ready yet. Clear the registration and review items below to unlock your strongest matches.</p>}
        </div>
        <div data-testid="briefing-closing">
          <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2">Closing in the next 14 days</div>
          {b.closing_soon.length ? <ul className="space-y-1.5">{b.closing_soon.slice(0, 6).map(item)}</ul> : <p className="text-muted-foreground">No deadlines in the next two weeks.</p>}
        </div>
        <div data-testid="briefing-gaps">
          <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2">Registrations that would unlock the most</div>
          {b.registration_gaps.length ? (
            <ul className="space-y-1.5">{b.registration_gaps.slice(0, 5).map((g) => (
              <li key={g.label} className="flex items-baseline justify-between gap-3">
                {safeUrl(g.url) ? <a href={safeUrl(g.url)!} target="_blank" rel="noopener noreferrer" className="hover:underline inline-flex items-center gap-1">{g.label}<ExternalLink className="h-3 w-3" /></a> : <span>{g.label}</span>}
                <span className="text-xs text-muted-foreground shrink-0">{g.matches} match{g.matches === 1 ? "" : "es"}</span>
              </li>))}</ul>
          ) : <p className="text-muted-foreground">No registration gaps in your current matches.</p>}
        </div>
      </CardContent>
    </Card>
  );
}

function MatchCard({ r, opp, today, onStatus }: { r: MatchRow; opp: Opp; today: string; onStatus: (id: string, s: MatchStatus) => void }) {
  const t = TIER_META[r.tier];
  const award = formatAward(opp);
  return (
    <Card className={`border-hairline ${r.status === "dismissed" ? "opacity-60" : ""}`} data-testid="match" data-tier={r.tier}>
      <CardContent className="p-5 flex gap-4 items-start justify-between flex-wrap">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className={t.chip} title={t.help}>{t.label}</Badge>
            <span className="text-xs text-muted-foreground tabular-nums" title="Fit score from your profile (0–100)">Fit {r.score}</span>
            {opp.opportunity_kind === "contract" && <Badge variant="outline" className="chip-amethyst">{solicitationShort(opp.solicitation_type)}</Badge>}
            {isNew(r) && <Badge className="bg-primary/10 text-primary border-primary/20">New</Badge>}
            {r.status === "saved" && <Badge variant="secondary">Saved</Badge>}
          </div>
          <Link to={`/discover/${opp.id}`} className="block font-medium text-lg leading-snug hover:underline">{opp.title}</Link>
          <div className="text-sm text-muted-foreground flex gap-x-4 gap-y-1 flex-wrap">
            <span>{opp.provider_name ?? "Provider not published"}</span>
            <span className="inline-flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" />{deadlineText(opp, today)}</span>
            {award && <span>{award}</span>}
          </div>
          {r.reasons.length > 0 && <ul className="text-sm list-disc pl-5 space-y-0.5">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
          {r.ai_review && (
            <div className="rounded-md border border-dashed px-3 py-2 text-sm space-y-1" data-testid="ai-review">
              <div className="text-xs text-muted-foreground">
                AI review · {{ strong: "strong fit", moderate: "partial fit", weak: "weak fit", unclear: "fit unclear" }[r.ai_review.relevance]}
                {r.ai_adjust ? ` · ranking ${r.ai_adjust > 0 ? "+" : ""}${r.ai_adjust}` : ""} · eligibility is decided by the rules above, not by AI
              </div>
              <p>{r.ai_review.explanation}</p>
              {r.ai_review.concerns.length > 0 && <p className="text-xs text-warning">Check: {r.ai_review.concerns.join(" · ")}</p>}
              {r.ai_review.evidence.length > 0 && <p className="text-xs text-muted-foreground">Based on: {r.ai_review.evidence.map((q) => `“${q}”`).join(" · ")}</p>}
            </div>
          )}
          {r.actions.length > 0 && (
            <div className="text-xs flex flex-wrap gap-x-4 gap-y-1">
              {r.actions.map((a) => safeUrl(a.url ?? null)
                ? <a key={a.label} href={safeUrl(a.url ?? null)!} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1">{a.label}<ExternalLink className="h-3 w-3" /></a>
                : <span key={a.label} className="text-muted-foreground">{a.label}: {a.detail}</span>)}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-2 shrink-0">
          <Button size="sm" variant={r.status === "saved" ? "secondary" : "outline"} onClick={() => onStatus(opp.id, r.status === "saved" ? "seen" : "saved")}>
            {r.status === "saved" ? <BookmarkCheck className="h-4 w-4 mr-1.5" /> : <Bookmark className="h-4 w-4 mr-1.5" />}{r.status === "saved" ? "Saved" : "Save"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onStatus(opp.id, r.status === "dismissed" ? "seen" : "dismissed")}>
            <EyeOff className="h-4 w-4 mr-1.5" />{r.status === "dismissed" ? "Restore" : "Dismiss"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
