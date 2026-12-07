import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useCompanies } from "@/contexts/CompanyContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Building2, Search, FileCheck2, Clock, CheckCircle2, AlertCircle, ListChecks, TrendingUp, ArrowRight, Sparkles } from "lucide-react";
import { format, differenceInDays, parseISO } from "date-fns";
import { UpgradeCTA } from "@/components/UpgradeCTA";
import { useSubscription } from "@/hooks/useSubscription";
import { PLAN_COMPANY_LIMIT, PlanId } from "@/lib/plans";
import { BRAND } from "@/lib/brand";

type Stats = {
  companies: number;
  grantsFound: number;
  applied: number;
  approved: number;
  pending: number;
  upcoming: { id: string; name: string; deadline: string }[];
  tasksDue: number;
  activity: { id: string; action: string; entity_type: string | null; created_at: string }[];
};

export default function Dashboard() {
  const { companies, loading: companiesLoading } = useCompanies();
  const { planTier } = useSubscription();
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      const today = new Date().toISOString().slice(0, 10);
      const in30 = new Date(Date.now() + 30 * 86400e3).toISOString().slice(0, 10);

      const [grantsRes, tasksRes, upcomingRes, activityRes] = await Promise.all([
        supabase.from("grants").select("id, stage"),
        supabase.from("tasks").select("id, status, due_date").lte("due_date", in30).neq("status", "done"),
        supabase.from("grants").select("id, name, deadline").gte("deadline", today).lte("deadline", in30).order("deadline"),
        supabase.from("activity_log").select("id, action, entity_type, created_at").order("created_at", { ascending: false }).limit(8),
      ]);

      const grants = grantsRes.data ?? [];
      const applied = grants.filter(g => ["submitted","follow_up_needed","approved","rejected"].includes(g.stage as string)).length;
      const approved = grants.filter(g => g.stage === "approved").length;
      const pending = grants.filter(g => ["submitted","follow_up_needed"].includes(g.stage as string)).length;

      setStats({
        companies: companies.length,
        grantsFound: grants.length,
        applied,
        approved,
        pending,
        upcoming: (upcomingRes.data ?? []).filter((g): g is Stats["upcoming"][number] => Boolean(g.deadline)),
        tasksDue: tasksRes.data?.length ?? 0,
        activity: activityRes.data ?? [],
      });
      setLoading(false);
    };
    if (!companiesLoading) load();
  }, [companies, companiesLoading]);

  const cards = [
    { label: "Companies", value: stats?.companies ?? 0, icon: Building2, to: "/companies", accent: "text-sapphire" },
    { label: "Grants Found", value: stats?.grantsFound ?? 0, icon: Search, to: "/grants", accent: "text-primary" },
    { label: "Applied", value: stats?.applied ?? 0, icon: FileCheck2, to: "/pipeline", accent: "text-amethyst" },
    { label: "Approved", value: stats?.approved ?? 0, icon: CheckCircle2, to: "/pipeline", accent: "text-emerald" },
    { label: "Pending Review", value: stats?.pending ?? 0, icon: Clock, to: "/pipeline", accent: "text-primary" },
    { label: "Upcoming Deadlines", value: stats?.upcoming.length ?? 0, icon: AlertCircle, to: "/pipeline", accent: "text-primary" },
    { label: "Tasks Due Soon", value: stats?.tasksDue ?? 0, icon: ListChecks, to: "/tasks", accent: "text-ruby" },
    { label: "Win Rate", value: stats && stats.applied > 0 ? `${Math.round((stats.approved / stats.applied) * 100)}%` : "—", icon: TrendingUp, to: "/pipeline", accent: "text-emerald" },
  ];

  if (companiesLoading || loading) {
    return <div className="space-y-4">
      <div className="h-8 w-64 bg-muted/40 rounded animate-pulse" />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {Array.from({length:8}).map((_,i)=> <div key={i} className="h-28 bg-card rounded-lg animate-pulse" />)}
      </div>
    </div>;
  }

  if (companies.length === 0) {
    return (
      <Card className="max-w-2xl mx-auto mt-8 shadow-elegant border-brand">
        <CardHeader>
          <div className="h-12 w-12 rounded-lg gradient-brand flex items-center justify-center mb-3 shadow-brand">
            <Sparkles className="h-6 w-6 text-primary-foreground" />
          </div>
          <CardTitle className="font-serif text-2xl">Welcome to {BRAND.productLine}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground">
            Start by creating your first company or organization. You can add multiple entities and switch between them anytime.
          </p>
          <Button asChild size="lg" className="gradient-brand text-primary-foreground hover:opacity-90">
            <Link to="/companies">Create your first company <ArrowRight className="ml-2 h-4 w-4" /></Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl">
      <div>
        <h1 className="font-serif text-3xl font-semibold">Dashboard</h1>
        <p className="text-muted-foreground text-sm mt-1">Overview across all companies</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {cards.map((c) => (
          <Link key={c.label} to={c.to}>
            <Card className="border-hairline bg-gradient-to-br from-card to-card/40 hover:border-primary/40 transition-all hover:shadow-brand cursor-pointer h-full">
              <CardContent className="p-4">
                <div className="flex items-start justify-between">
                  <c.icon className={`h-5 w-5 ${c.accent}`} />
                </div>
                <div className="mt-3 font-serif text-3xl">{c.value}</div>
                <div className="text-xs text-muted-foreground mt-1">{c.label}</div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      {(() => {
        const limit = PLAN_COMPANY_LIMIT[planTier as PlanId] ?? Infinity;
        if (!Number.isFinite(limit) || companies.length < limit) return null;
        return (
          <UpgradeCTA
            title="You've reached your plan's company limit"
            body={`Your ${planTier} plan covers ${limit} company profile${limit === 1 ? "" : "s"}. Upgrade to track more organizations.`}
            suggestPlan={planTier === "individual" ? "team" : "agency"}
          />
        );
      })()}

      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="border-hairline">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="font-serif text-lg">Upcoming Deadlines (30d)</CardTitle>
            <Button asChild variant="ghost" size="sm"><Link to="/pipeline">View all</Link></Button>
          </CardHeader>
          <CardContent>
            {stats?.upcoming.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">No deadlines in the next 30 days.</p>
            ) : (
              <div className="space-y-2">
                {stats!.upcoming.slice(0, 6).map((g) => {
                  const days = differenceInDays(parseISO(g.deadline), new Date());
                  const tone: "destructive" | "default" | "secondary" = days <= 7 ? "destructive" : days <= 14 ? "default" : "secondary";
                  return (
                    <Link key={g.id} to={`/grants/${g.id}`} className="flex items-center justify-between p-3 rounded-md border border-hairline hover:border-primary/40 hover:bg-muted/30 transition">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{g.name}</div>
                        <div className="text-xs text-muted-foreground">{format(parseISO(g.deadline), "MMM d, yyyy")}</div>
                      </div>
                      <Badge variant={tone}>{days === 0 ? "Today" : days < 0 ? "Overdue" : `${days}d`}</Badge>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-hairline">
          <CardHeader>
            <CardTitle className="font-serif text-lg">Recent Activity</CardTitle>
          </CardHeader>
          <CardContent>
            {stats?.activity.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">Nothing yet. Start by adding a company or grant.</p>
            ) : (
              <div className="space-y-2">
                {stats!.activity.map((a) => (
                  <div key={a.id} className="flex items-center justify-between text-sm py-2 border-b border-hairline last:border-0">
                    <span>{a.action}</span>
                    <span className="text-xs text-muted-foreground">{format(parseISO(a.created_at), "MMM d, h:mm a")}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
