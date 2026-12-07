// Billing administration (platform admins): plan limits, complimentary access, recent Stripe events and the audit log.
// Every change here is written to billing_audit_log by the database.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { usePlatformAdmin } from "@/hooks/usePlatformAdmin";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

type Limit = Tables<"plan_limits">;
type Audit = Tables<"billing_audit_log">;
type Grant = { user_id: string; email: string | null; plan_tier: string; reason: string; expires_at: string | null; granted_at: string };
const FIELDS: [keyof Limit, string][] = [
  ["max_organizations", "Organizations"], ["max_members_per_org", "Members / org (incl. owner)"],
  ["ai_units_per_org_daily", "AI actions / org / day"], ["storage_mb_per_org", "Storage MB / org"],
];
const num = (v: string) => (v.trim() === "" ? null : Math.max(0, Math.floor(Number(v))));

export default function AdminBilling() {
  const { isAdmin, loading: adminLoading } = usePlatformAdmin();
  const [limits, setLimits] = useState<Limit[]>([]);
  const [edits, setEdits] = useState<Record<string, Record<string, string>>>({});
  const [grants, setGrants] = useState<Grant[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [g, setG] = useState({ email: "", plan: "team", reason: "", until: "" });

  const load = useCallback(async () => {
    const [{ data: l }, { data: gr }, { data: a }] = await Promise.all([
      supabase.from("plan_limits").select("*").order("plan_tier"),
      supabase.rpc("admin_entitlements"),
      supabase.from("billing_audit_log").select("*").order("at", { ascending: false }).limit(100),
    ]);
    setLimits(l ?? []); setGrants((gr as Grant[]) ?? []); setAudit(a ?? []); setEdits({});
  }, []);
  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);

  if (adminLoading) return <div className="h-40 animate-pulse bg-card rounded-lg" />;
  if (!isAdmin) return <Card><CardContent className="p-8 text-center text-muted-foreground">Platform admins only.</CardContent></Card>;

  const saveLimit = async (plan: string) => {
    const e = edits[plan] ?? {};
    const patch: Partial<Pick<Limit, "max_organizations" | "max_members_per_org" | "ai_units_per_org_daily" | "storage_mb_per_org">> = {};
    for (const [k] of FIELDS) if (k in e) (patch as Record<string, number | null>)[k] = num(e[k]);
    const { error } = await supabase.from("plan_limits").update(patch).eq("plan_tier", plan);
    if (error) toast.error(error.message); else { toast.success(`${plan} limits saved`); load(); }
  };
  const grant = async () => {
    const { data, error } = await supabase.rpc("grant_entitlement", { _email: g.email, _plan_tier: g.plan, _reason: g.reason,
      _expires_at: g.until ? new Date(`${g.until}T23:59:59`).toISOString() : null });
    if (error) toast.error(error.message);
    else if (data === "not_found") toast.error("No verified account with that email.");
    else { toast.success("Access granted"); setG({ email: "", plan: "team", reason: "", until: "" }); load(); }
  };
  const revoke = async (id: string) => {
    const { error } = await supabase.rpc("revoke_entitlement", { _user_id: id });
    if (error) toast.error(error.message); else { toast.success("Access revoked"); load(); }
  };

  return (
    <div className="space-y-6 max-w-5xl" data-testid="admin-billing">
      <div>
        <h1 className="font-serif text-3xl font-semibold">Billing administration</h1>
        <p className="text-sm text-muted-foreground mt-1">Limits apply immediately and are enforced by the database. Empty = unlimited. Every change is audited.</p>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-lg">Plan limits</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted-foreground"><th className="py-2">Plan</th>{FIELDS.map(([, l]) => <th key={l} className="py-2 px-2">{l}</th>)}<th /></tr></thead>
            <tbody>
              {limits.map((l) => (
                <tr key={l.plan_tier} className="border-t" data-testid={`limits-${l.plan_tier}`}>
                  <td className="py-2 font-medium capitalize">{l.plan_tier}</td>
                  {FIELDS.map(([k, label]) => (
                    <td key={k} className="py-2 px-2">
                      <Input aria-label={`${l.plan_tier} ${label}`} className="h-8 w-28" inputMode="numeric"
                        value={edits[l.plan_tier]?.[k] ?? (l[k] === null ? "" : String(l[k]))}
                        onChange={(e) => setEdits((s) => ({ ...s, [l.plan_tier]: { ...s[l.plan_tier], [k]: e.target.value } }))} />
                    </td>
                  ))}
                  <td className="py-2"><Button size="sm" variant="outline" disabled={!edits[l.plan_tier]} onClick={() => saveLimit(l.plan_tier)}>Save</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Complimentary access</CardTitle>
          <CardDescription>For pilots and partners. Platform admins (the founder) already have unlimited access and are never billed.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="grid sm:grid-cols-5 gap-2">
            <Input placeholder="Verified account email" value={g.email} onChange={(e) => setG({ ...g, email: e.target.value })} className="sm:col-span-2" />
            <Select value={g.plan} onValueChange={(v) => setG({ ...g, plan: v })}>
              <SelectTrigger aria-label="Plan"><SelectValue /></SelectTrigger>
              <SelectContent>{["individual", "team", "agency"].map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent>
            </Select>
            <Input type="date" aria-label="Until (optional)" value={g.until} onChange={(e) => setG({ ...g, until: e.target.value })} />
            <Input placeholder="Reason" value={g.reason} onChange={(e) => setG({ ...g, reason: e.target.value })} />
          </div>
          <Button size="sm" onClick={grant} disabled={!g.email || g.reason.trim().length < 3}>Grant access</Button>
          <ul className="divide-y">
            {grants.map((x) => (
              <li key={x.user_id} className="py-2 flex items-center justify-between gap-2">
                <span>{x.email ?? x.user_id} · <Badge variant="outline">{x.plan_tier}</Badge> · {x.reason}{x.expires_at ? ` · until ${new Date(x.expires_at).toLocaleDateString()}` : ""}</span>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => revoke(x.user_id)}>Revoke</Button>
              </li>
            ))}
            {grants.length === 0 && <li className="py-2 text-muted-foreground">None.</li>}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-lg">Audit log</CardTitle><CardDescription>Latest 100 billing and entitlement events.</CardDescription></CardHeader>
        <CardContent className="text-xs">
          <ul className="divide-y">
            {audit.map((a) => (
              <li key={a.id} className="py-1.5 grid grid-cols-[150px_200px_1fr] gap-2">
                <span className="text-muted-foreground">{new Date(a.at).toLocaleString()}</span>
                <span className="font-medium">{a.action}</span>
                <span className="font-mono truncate" title={JSON.stringify(a.detail)}>{a.actor === "stripe" ? "Stripe" : a.actor.slice(0, 8)} · {JSON.stringify(a.detail)}</span>
              </li>
            ))}
            {audit.length === 0 && <li className="py-2 text-muted-foreground">No billing events yet.</li>}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
