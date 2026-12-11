// Source partnership registry (platform admins). One row per funding source: how its data may be used, whether there is
// an API or feed, vendor registration, email notices, redistribution terms and integration status. Draft requests for a
// data feed or written permission are created here; Synara never sends them. An admin approves a draft, sends it from
// their own mailbox, then records the answer.
import { Fragment, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { usePlatformAdmin } from "@/hooks/usePlatformAdmin";
import { safeHttpUrl } from "@/lib/url";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Copy, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";

type Outreach = { id: string; kind: string; status: string; subject: string; body: string; recipient_hint: string | null; updated_at: string };
type Source = {
  slug: string; name: string; category: string; states: string[] | null; homepage_url: string | null; procurement_portal_url: string | null;
  public_data: string; api_available: string; api_docs_url: string | null; vendor_registration: string | null; vendor_registration_url: string | null;
  email_notifications: string; email_notification_url: string | null; licensing_status: string; licensing_notes: string | null;
  redistribution: string; authorization_basis: string; partnership_contact: string | null; partnership_contact_url: string | null;
  integration_status: string; technical_status: string; technical_notes: string | null; ingestion_enabled: boolean; last_verified_at: string | null;
  last_success_at: string | null; last_error: string | null; consecutive_failures: number; required_secret: string | null; listings: number; outreach: Outreach[];
};

const label = (s: string | null | undefined) => (s ?? "").replace(/_/g, " ");
const INTEGRATION_TONE: Record<string, string> = {
  integrated: "text-emerald-600 border-emerald-600/40", partner: "text-emerald-600 border-emerald-600/40", ready_needs_key: "text-amber-600 border-amber-600/40",
  awaiting_review: "text-amber-600 border-amber-600/40", permission_drafted: "text-sky-600 border-sky-600/40", permission_requested: "text-sky-600 border-sky-600/40",
  blocked: "text-destructive border-destructive/40",
};
const NEXT: Record<string, { status: string; label: string }[]> = {
  draft: [{ status: "approved", label: "Approve" }, { status: "withdrawn", label: "Withdraw" }],
  approved: [{ status: "sent_manually", label: "I sent it" }, { status: "withdrawn", label: "Withdraw" }],
  sent_manually: [{ status: "answered_yes", label: "They agreed" }, { status: "answered_no", label: "They declined" }, { status: "no_reply", label: "No reply" }],
};

export default function AdminSources() {
  const { isAdmin, loading: adminLoading } = usePlatformAdmin();
  const [rows, setRows] = useState<Source[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [open, setOpen] = useState<string | null>(null);

  const load = async () => {
    const { data, error } = await supabase.rpc("source_registry");
    if (error) toast.error(error.message);
    setRows(((data as unknown) as Source[] | null) ?? []);
    setLoading(false);
  };
  useEffect(() => { if (isAdmin) load(); else if (!adminLoading) setLoading(false); }, [isAdmin, adminLoading]);

  const shown = useMemo(() => rows.filter((r) => (status === "all" || r.integration_status === status)
    && (!q || `${r.name} ${r.slug} ${(r.states ?? []).join(" ")}`.toLowerCase().includes(q.toLowerCase()))), [rows, q, status]);
  const counts = useMemo(() => rows.reduce<Record<string, number>>((m, r) => ({ ...m, [r.integration_status]: (m[r.integration_status] ?? 0) + 1 }), {}), [rows]);

  if (adminLoading || loading) return <Loader2 className="h-5 w-5 animate-spin text-primary" />;
  if (!isAdmin) return <p className="text-sm text-muted-foreground">Platform admins only.</p>;

  return (
    <div className="space-y-4 max-w-6xl" data-testid="source-registry">
      <div>
        <h1 className="font-serif text-3xl">Source registry</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Every source Synara reads or could read, with the basis for using it. A source is collected only when its terms allow it (robots.txt alone is not
          permission). Requests for data feeds or written permission are drafted here and sent by you, from your own mailbox, after approval.
        </p>
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, slug or state" className="w-64" />
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses ({rows.length})</SelectItem>
            {Object.entries(counts).sort().map(([k, n]) => <SelectItem key={k} value={k}>{label(k)} ({n})</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted-foreground border-b">
                <tr><th className="text-left p-3">Source</th><th className="text-left p-3">Data</th><th className="text-left p-3">Use basis</th><th className="text-left p-3">Integration</th><th className="text-left p-3">Health</th><th className="p-3" /></tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <Fragment key={r.slug}>
                    <tr className="border-b align-top">
                      <td className="p-3"><div className="font-medium">{r.name}</div><div className="text-xs text-muted-foreground">{label(r.category)}{r.states?.length ? ` · ${r.states.join(", ")}` : ""}</div></td>
                      <td className="p-3 text-xs">{label(r.public_data)}<br />API: {label(r.api_available)}<br />Email notices: {label(r.email_notifications)}</td>
                      <td className="p-3 text-xs">{label(r.authorization_basis)}<br />Redistribution: {label(r.redistribution)}</td>
                      <td className="p-3"><Badge variant="outline" className={INTEGRATION_TONE[r.integration_status] ?? ""}>{label(r.integration_status)}</Badge>{r.ingestion_enabled && <div className="text-xs text-muted-foreground mt-1">collecting · {r.listings} listings</div>}</td>
                      <td className="p-3 text-xs">{r.last_success_at ? `ok ${r.last_success_at.slice(0, 10)}` : "never run"}{r.consecutive_failures > 0 && <div className="text-destructive">{r.consecutive_failures} failures</div>}{r.last_verified_at && <div className="text-muted-foreground">verified {r.last_verified_at.slice(0, 10)}</div>}</td>
                      <td className="p-3"><Button size="sm" variant="ghost" onClick={() => setOpen(open === r.slug ? null : r.slug)}>{open === r.slug ? "Close" : "Details"}</Button></td>
                    </tr>
                    {open === r.slug && <tr className="border-b bg-muted/20"><td colSpan={6} className="p-4"><SourceDetail s={r} onChanged={load} /></td></tr>}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function L({ href, children }: { href: string | null; children: React.ReactNode }) {
  const u = safeHttpUrl(href);
  return u ? <a href={u} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1">{children}<ExternalLink className="h-3 w-3" /></a> : null;
}

function SourceDetail({ s, onChanged }: { s: Source; onChanged: () => void }) {
  const [kind, setKind] = useState("written_permission");
  const [busy, setBusy] = useState(false);
  const draft = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("draft_source_outreach", { _slug: s.slug, _kind: kind });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Draft created. Review and edit it, then approve.");
    onChanged();
  };
  return (
    <div className="grid md:grid-cols-2 gap-4 text-sm">
      <div className="space-y-1.5">
        <div className="flex flex-wrap gap-3"><L href={s.homepage_url}>Website</L><L href={s.procurement_portal_url}>Procurement portal</L><L href={s.api_docs_url}>API docs</L><L href={s.vendor_registration_url}>Vendor registration</L><L href={s.email_notification_url}>Email notices</L><L href={s.partnership_contact_url}>Contact page</L></div>
        {s.vendor_registration && <div><span className="text-muted-foreground">Vendor registration: </span>{s.vendor_registration}</div>}
        <div><span className="text-muted-foreground">Licensing: </span>{label(s.licensing_status)}{s.licensing_notes ? ` — ${s.licensing_notes}` : ""}</div>
        {s.partnership_contact && <div><span className="text-muted-foreground">Contact: </span>{s.partnership_contact}</div>}
        <div><span className="text-muted-foreground">Technical: </span>{label(s.technical_status)}{s.technical_notes ? ` — ${s.technical_notes}` : ""}</div>
        {s.required_secret && <div><span className="text-muted-foreground">Needs secret: </span><code>{s.required_secret}</code></div>}
        {s.last_error && <div className="text-destructive text-xs">Last error: {s.last_error}</div>}
        <div className="pt-2">
          <Button size="sm" variant={s.ingestion_enabled ? "outline" : "default"} data-testid={`toggle-${s.slug}`} onClick={async () => {
            const { error } = await supabase.rpc("set_source_enabled", { _slug: s.slug, _enabled: !s.ingestion_enabled });
            if (error) { toast.error(error.message); return; }
            toast.success(s.ingestion_enabled ? "Collection switched off" : "Collection switched on; it runs with the next hourly job");
            onChanged();
          }}>{s.ingestion_enabled ? "Stop collecting" : "Start collecting"}</Button>
          <p className="text-xs text-muted-foreground mt-1">Only sources with a recorded authorization basis and permitted redistribution can be switched on.</p>
        </div>
      </div>
      <div className="space-y-3">
        <div className="flex gap-2 items-center">
          <Select value={kind} onValueChange={setKind}>
            <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="written_permission">Written permission</SelectItem>
              <SelectItem value="data_feed">Data feed request</SelectItem>
              <SelectItem value="api_access">API access</SelectItem>
              <SelectItem value="partnership">Partnership</SelectItem>
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" onClick={draft} disabled={busy}>Draft request</Button>
        </div>
        {s.outreach.map((o) => <OutreachItem key={o.id} o={o} onChanged={onChanged} />)}
      </div>
    </div>
  );
}

function OutreachItem({ o, onChanged }: { o: Outreach; onChanged: () => void }) {
  const [subject, setSubject] = useState(o.subject);
  const [body, setBody] = useState(o.body);
  const [note, setNote] = useState("");
  const editable = o.status === "draft";
  const save = async () => {
    const { error } = await supabase.from("source_outreach").update({ subject, body }).eq("id", o.id);
    if (error) { toast.error(error.message); return; }
    toast.success("Draft saved");
    onChanged();
  };
  const move = async (status: string) => {
    const { error } = await supabase.rpc("set_source_outreach_status", { _id: o.id, _status: status, _note: note || undefined });
    if (error) { toast.error(error.message); return; }
    toast.success(`Marked ${label(status)}`);
    onChanged();
  };
  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-center justify-between">
        <CardTitle className="text-sm">{label(o.kind)} <Badge variant="outline" className="ml-1">{label(o.status)}</Badge></CardTitle>
        <Button size="sm" variant="ghost" onClick={() => { navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`); toast.success("Copied. Send it from your own mailbox."); }}><Copy className="h-3.5 w-3.5" /></Button>
      </CardHeader>
      <CardContent className="space-y-2">
        {o.recipient_hint && <div className="text-xs text-muted-foreground">To: {o.recipient_hint}</div>}
        <Input value={subject} onChange={(e) => setSubject(e.target.value)} disabled={!editable} maxLength={200} />
        <Textarea rows={8} value={body} onChange={(e) => setBody(e.target.value)} disabled={!editable} maxLength={6000} />
        {editable && <Button size="sm" variant="outline" onClick={save} disabled={subject === o.subject && body === o.body}>Save draft</Button>}
        {NEXT[o.status] && (
          <div className="flex gap-2 flex-wrap items-center">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="w-56 h-8" />
            {NEXT[o.status].map((n) => <Button key={n.status} size="sm" variant={n.status === "withdrawn" ? "ghost" : "outline"} onClick={() => move(n.status)}>{n.label}</Button>)}
          </div>
        )}
        <p className="text-xs text-muted-foreground">Synara doesn't send this. Approve it, send it yourself, then record the reply here.</p>
      </CardContent>
    </Card>
  );
}
