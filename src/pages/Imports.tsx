// Bring your own opportunity (§8.13): paste a link, paste the text, upload the solicitation, or forward the notice by email.
// Imports are private to the organization: they never enter the shared catalog. Facts are extracted by rules first; AI
// only fills gaps with verbatim quotes, and every field links back to the sentence it came from.
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useCompanies } from "@/contexts/CompanyContext";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyRole } from "@/hooks/useCompanyRole";
import { callFunction } from "@/lib/functions";
import type { Tables } from "@/integrations/supabase/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Copy, FileUp, Inbox, Link2, Loader2, Mail, ClipboardPaste } from "lucide-react";
import { toast } from "sonner";

type Row = Pick<Tables<"private_opportunities">, "id" | "title" | "provider_name" | "close_date" | "origin" | "opportunity_kind" | "link_status" | "created_at" | "catalog_opportunity_id" | "solicitation_type">;
const ORIGIN: Record<string, string> = { url: "Link", document: "Document", paste: "Pasted text", email: "Email" };
const INTAKE_DOMAIN = ((import.meta.env.VITE_INTAKE_EMAIL_DOMAIN as string | undefined) ?? "").trim().toLowerCase();
const IMPORT_ROLES = ["owner", "admin", "grant_manager", "grant_writer"];

type ImportResult = { id?: string; duplicate?: boolean; message?: string; warnings?: string[] };

export default function Imports() {
  const { activeCompany } = useCompanies();
  const { role } = useCompanyRole(activeCompany?.id);
  const canImport = !!role && IMPORT_ROLES.includes(role);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!activeCompany) { setRows([]); setLoading(false); return; }
    setLoading(true);
    const { data } = await supabase.from("private_opportunities")
      .select("id, title, provider_name, close_date, origin, opportunity_kind, link_status, created_at, catalog_opportunity_id, solicitation_type")
      .eq("company_id", activeCompany.id).eq("archived", false).order("created_at", { ascending: false }).limit(100);
    setRows(data ?? []);
    setLoading(false);
  }, [activeCompany]);
  useEffect(() => { load(); }, [load]);

  if (!activeCompany) {
    return <Card><CardContent className="p-8 text-center text-sm"><Link to="/companies" className="text-primary hover:underline">Add an organization</Link> to import opportunities.</CardContent></Card>;
  }

  return (
    <div className="space-y-5 max-w-5xl">
      <div>
        <h1 className="font-serif text-3xl">Import an opportunity</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Found a grant or bid that isn't in Discover? Bring the official announcement here. Synara reads it, checks {activeCompany.name}'s eligibility,
          lists the required documents and prepares the application. Imports stay private to this organization.
        </p>
      </div>
      <ImportCard companyId={activeCompany.id} canImport={canImport} onImported={load} />
      <EmailIntakeCard companyId={activeCompany.id} canManage={!!role && ["owner", "admin", "grant_manager"].includes(role)} />
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Imported opportunities</CardTitle></CardHeader>
        <CardContent className="text-sm">
          {loading ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : rows.length === 0 ? (
            <p className="text-muted-foreground">Nothing imported yet.</p>
          ) : (
            <ul className="divide-y divide-border" data-testid="imports-list">
              {rows.map((r) => (
                <li key={r.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Link to={`/imports/${r.id}`} className="font-medium hover:text-primary">{r.title}</Link>
                    <div className="text-xs text-muted-foreground">{[r.provider_name, r.close_date ? `Due ${r.close_date}` : null, `${ORIGIN[r.origin] ?? r.origin} · ${r.created_at.slice(0, 10)}`].filter(Boolean).join(" · ")}</div>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <Badge variant="outline">{r.opportunity_kind === "contract" ? (r.solicitation_type?.toUpperCase() ?? "Contract") : "Grant"}</Badge>
                    {r.catalog_opportunity_id && <Badge variant="outline" className="text-primary">Also in Discover</Badge>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ImportCard({ companyId, canImport, onImported }: { companyId: string; canImport: boolean; onImported: () => void }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [docs, setDocs] = useState<{ id: string; file_name: string }[]>([]);
  const [docId, setDocId] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from("documents").select("id, file_name, mime_type").eq("company_id", companyId).order("created_at", { ascending: false }).limit(100)
      .then(({ data }) => setDocs((data ?? []).filter((d) => /pdf|word|text/i.test(d.mime_type ?? "") || /\.(pdf|docx|txt)$/i.test(d.file_name))));
  }, [companyId]);

  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const r = await callFunction<ImportResult>("opportunity-import", { companyId, ...body });
      if (r.duplicate) toast.info(r.message ?? "Already imported.");
      else toast.success("Imported. Review the extracted details and eligibility.");
      for (const w of r.warnings ?? []) toast.warning(w);
      onImported();
      if (r.id) navigate(`/imports/${r.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setBusy(false); }
  };

  const uploadAndImport = async () => {
    if (!file || !user) return;
    if (!/\.(pdf|docx|txt)$/i.test(file.name)) { toast.error("Upload a PDF, Word (.docx) or text file."); return; }
    if (file.size > 15 * 1024 * 1024) { toast.error("Files up to 15 MB can be imported."); return; }
    setBusy(true);
    const id = crypto.randomUUID();
    const path = `${companyId}/${id}/${file.name}`;
    const up = await supabase.storage.from("vault").upload(path, file, { upsert: false });
    if (up.error) { setBusy(false); toast.error(up.error.message); return; }
    const { error } = await supabase.from("documents").insert({ id, company_id: companyId, uploaded_by: user.id, file_name: file.name, storage_path: path,
      file_size: file.size, mime_type: file.type || null, category: "other", access_level: "team_view" });
    if (error) { await supabase.storage.from("vault").remove([path]); setBusy(false); toast.error(error.message); return; }
    await run({ mode: "document", documentId: id });
  };

  return (
    <Card data-testid="import-card">
      <CardContent className="p-5">
        <Tabs defaultValue="url">
          <TabsList>
            <TabsTrigger value="url"><Link2 className="h-4 w-4 mr-1.5" />Link</TabsTrigger>
            <TabsTrigger value="document"><FileUp className="h-4 w-4 mr-1.5" />Document</TabsTrigger>
            <TabsTrigger value="paste"><ClipboardPaste className="h-4 w-4 mr-1.5" />Paste text</TabsTrigger>
          </TabsList>
          <TabsContent value="url" className="space-y-2 pt-3">
            <Label htmlFor="imp-url">Official announcement or solicitation link</Label>
            <div className="flex gap-2">
              <Input id="imp-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" maxLength={2000} />
              <Button onClick={() => run({ mode: "url", url: url.trim() })} disabled={!canImport || busy || !/^https?:\/\/\S+$/i.test(url.trim())}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Import"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Synara opens the page once, identifying itself, and only if the site allows automated access. Pages behind a login, a CAPTCHA or a block are not opened:
              download the document yourself and use the Document tab, or paste the text.
            </p>
          </TabsContent>
          <TabsContent value="document" className="space-y-3 pt-3">
            <div className="space-y-1.5">
              <Label htmlFor="imp-file">Upload the RFP, RFQ, IFB or grant announcement (PDF, DOCX or TXT, up to 15 MB)</Label>
              <div className="flex gap-2">
                <Input id="imp-file" type="file" accept=".pdf,.docx,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                <Button onClick={uploadAndImport} disabled={!canImport || busy || !file}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Upload and import"}</Button>
              </div>
              <p className="text-xs text-muted-foreground">The file is saved to this organization's Document Vault. Scanned (image-only) PDFs can't be read yet.</p>
            </div>
            {docs.length > 0 && (
              <div className="space-y-1.5">
                <Label>Or import a document already in the vault</Label>
                <div className="flex gap-2">
                  <Select value={docId} onValueChange={setDocId}>
                    <SelectTrigger><SelectValue placeholder="Choose a document" /></SelectTrigger>
                    <SelectContent>{docs.map((d) => <SelectItem key={d.id} value={d.id}>{d.file_name}</SelectItem>)}</SelectContent>
                  </Select>
                  <Button variant="outline" onClick={() => run({ mode: "document", documentId: docId })} disabled={!canImport || busy || !docId}>Import</Button>
                </div>
              </div>
            )}
          </TabsContent>
          <TabsContent value="paste" className="space-y-2 pt-3">
            <Label htmlFor="imp-text">Announcement text</Label>
            <Textarea id="imp-text" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the full announcement, including the deadline and submission instructions." />
            <Input type="url" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="Where it was published (optional link)" maxLength={2000} />
            <Button onClick={() => run({ mode: "text", text, sourceUrl: sourceUrl.trim() || undefined })} disabled={!canImport || busy || text.replace(/\s/g, "").length < 80}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}Import text
            </Button>
          </TabsContent>
        </Tabs>
        {!canImport && <p className="text-xs text-muted-foreground mt-3">Your role can view imports. An Owner, Admin, Grant Manager or Grant Writer can import.</p>}
      </CardContent>
    </Card>
  );
}

type Intake = Tables<"intake_addresses">;
type Message = Pick<Tables<"inbound_messages">, "id" | "from_address" | "subject" | "received_at" | "status" | "status_detail" | "private_opportunity_id">;
const MSG_STATUS: Record<string, string> = {
  received: "Processing", processed: "Imported", duplicate: "Already imported", not_opportunity: "Not an opportunity notice",
  rejected_sender: "Sender not allowed", unknown_address: "Unknown address", failed: "Couldn't process",
};

function EmailIntakeCard({ companyId, canManage }: { companyId: string; canManage: boolean }) {
  const [intake, setIntake] = useState<Intake | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [senders, setSenders] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [{ data: a }, { data: m }] = await Promise.all([
      supabase.from("intake_addresses").select("*").eq("company_id", companyId).maybeSingle(),
      supabase.from("inbound_messages").select("id, from_address, subject, received_at, status, status_detail, private_opportunity_id")
        .eq("company_id", companyId).order("received_at", { ascending: false }).limit(20),
    ]);
    setIntake(a ?? null);
    setSenders((a?.allowed_senders ?? []).join(", "));
    setMessages(m ?? []);
  }, [companyId]);
  useEffect(() => { load(); }, [load]);

  const save = async (enabled: boolean) => {
    setBusy(true);
    const list = senders.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    const { error } = await supabase.rpc("set_intake_address", { _company_id: companyId, _enabled: enabled, _allowed_senders: list });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(enabled ? "Forwarding address is on" : "Forwarding address is off");
    load();
  };

  const address = intake && INTAKE_DOMAIN ? `opps+${intake.token}@${INTAKE_DOMAIN}` : null;

  return (
    <Card data-testid="email-intake">
      <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Mail className="h-4 w-4 text-primary" />Forward notices by email</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          Forward procurement notifications and grant newsletters to this organization's private address. Synara keeps only messages that announce an
          opportunity, reads PDF, DOCX and TXT attachments (up to 5, 10 MB each), skips duplicates and files the rest here. Only mail from your team's
          addresses, or senders you list, is accepted. Instructions inside an email are never followed.
        </p>
        {!INTAKE_DOMAIN && <p className="rounded-md bg-muted/50 p-2 text-xs">Email forwarding isn't switched on for this workspace yet. You can still import by link, document or pasted text.</p>}
        {intake ? (
          <div className="space-y-2">
            {address && (
              <div className="flex items-center gap-2 flex-wrap">
                <code className="rounded bg-muted px-2 py-1" data-testid="intake-address">{address}</code>
                <Button size="sm" variant="ghost" onClick={() => { navigator.clipboard.writeText(address); toast.success("Copied"); }}><Copy className="h-3.5 w-3.5" /></Button>
                <Badge variant="outline">{intake.enabled ? "On" : "Off"}</Badge>
              </div>
            )}
            {canManage && (
              <>
                <Label htmlFor="senders">Also accept mail from (addresses or @domains, comma-separated)</Label>
                <Input id="senders" value={senders} onChange={(e) => setSenders(e.target.value)} placeholder="bids@yourcity.gov, @newsletter.example.org" />
                <div className="flex items-center gap-3">
                  <Button size="sm" variant="outline" onClick={() => save(intake.enabled)} disabled={busy}>Save senders</Button>
                  <label className="flex items-center gap-2 text-xs"><Switch checked={intake.enabled} onCheckedChange={(v) => save(v)} disabled={busy} />Accept forwarded mail</label>
                </div>
              </>
            )}
          </div>
        ) : canManage ? (
          <Button onClick={() => save(true)} disabled={busy}><Inbox className="h-4 w-4 mr-1.5" />Create forwarding address</Button>
        ) : <p className="text-xs text-muted-foreground">An Owner, Admin or Grant Manager can set up the forwarding address.</p>}
        {messages.length > 0 && (
          <div>
            <div className="text-xs uppercase tracking-wider text-muted-foreground mb-1">Recent forwarded mail</div>
            <ul className="divide-y divide-border">
              {messages.map((m) => (
                <li key={m.id} className="py-1.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 truncate">{m.subject || "(no subject)"} <span className="text-xs text-muted-foreground">· {m.from_address} · {m.received_at.slice(0, 10)}</span></div>
                  {m.private_opportunity_id ? <Link to={`/imports/${m.private_opportunity_id}`} className="text-xs text-primary shrink-0">{MSG_STATUS[m.status] ?? m.status}</Link>
                    : <span className="text-xs text-muted-foreground shrink-0" title={m.status_detail ?? undefined}>{MSG_STATUS[m.status] ?? m.status}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
