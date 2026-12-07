import { useEffect, useState } from "react";
import type { DocAccess, DocCategory } from "@/lib/db";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Upload, FileText, Lock, Unlock, Download, Trash2, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";

const CATEGORIES = [
  { v: "grant_proposal", l: "Grant proposal" }, { v: "ein", l: "EIN" }, { v: "business_license", l: "Business license" },
  { v: "501c3", l: "501(c)(3)" }, { v: "financial_statement", l: "Financial statement" }, { v: "budget", l: "Budget" },
  { v: "program_description", l: "Program description" }, { v: "founder_bio", l: "Founder bio" },
  { v: "impact_report", l: "Impact report" }, { v: "insurance", l: "Insurance" }, { v: "certification", l: "Certification" },
  { v: "contract", l: "Contract" }, { v: "other", l: "Other" },
];
const ACCESS = [
  { v: "owner_only", l: "Owner only" }, { v: "admin_only", l: "Admin only" }, { v: "grant_writer", l: "Grant writer +" },
  { v: "team_view", l: "Team view" }, { v: "no_access", l: "No access (locked)" },
];

type Doc = { id: string; file_name: string; storage_path: string; category: string; access_level: string; is_locked: boolean; created_at: string; uploaded_by: string; mime_type: string | null; file_size: number | null; };

export function DocumentVault({ companyId }: { companyId: string }) {
  const { user } = useAuth();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState({ search: "", category: "all" });
  const [uploadOpen, setUploadOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.from("documents").select("*").eq("company_id", companyId).order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    setDocs((data as Doc[]) ?? []);
    setLoading(false);
  };
  useEffect(() => { load(); }, [companyId]);

  const handleDownload = async (d: Doc) => {
    const { data, error } = await supabase.storage.from("vault").createSignedUrl(d.storage_path, 60);
    if (error) { toast.error(error.message); return; }
    window.open(data.signedUrl, "_blank");
  };

  const handleToggleLock = async (d: Doc) => {
    const { error } = await supabase.from("documents").update({ is_locked: !d.is_locked }).eq("id", d.id);
    if (error) { toast.error(error.message); return; }
    toast.success(d.is_locked ? "Unlocked" : "Locked");
    load();
  };

  const handleDelete = async (d: Doc) => {
    await supabase.storage.from("vault").remove([d.storage_path]);
    const { error } = await supabase.from("documents").delete().eq("id", d.id);
    if (error) { toast.error(error.message); return; }
    toast.success("Document deleted");
    load();
  };

  const filtered = docs.filter(d =>
    (filter.category === "all" || d.category === filter.category) &&
    (!filter.search || d.file_name.toLowerCase().includes(filter.search.toLowerCase()))
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <div className="flex gap-2 flex-1 min-w-0">
          <div className="relative flex-1 max-w-xs">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search files..." className="pl-8" value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} />
          </div>
          <Select value={filter.category} onValueChange={(v) => setFilter({ ...filter, category: v })}>
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {CATEGORIES.map(c => <SelectItem key={c.v} value={c.v}>{c.l}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button onClick={() => setUploadOpen(true)} className="gradient-brand text-primary-foreground hover:opacity-90">
          <Upload className="h-4 w-4 mr-1.5" />Upload
        </Button>
      </div>

      {loading ? (
        <div className="h-32 animate-pulse bg-card rounded-lg" />
      ) : filtered.length === 0 ? (
        <Card className="border-dashed border-2"><CardContent className="p-12 text-center text-muted-foreground">
          <FileText className="h-10 w-10 mx-auto mb-2 opacity-50" />
          {docs.length === 0 ? "No documents yet. Upload your first file." : "No documents match those filters."}
        </CardContent></Card>
      ) : (
        <div className="grid gap-2">
          {filtered.map((d) => (
            <Card key={d.id} className="border-hairline hover:border-primary/30 transition">
              <CardContent className="p-4 flex items-center gap-3 flex-wrap">
                <div className="h-10 w-10 rounded-md bg-muted flex items-center justify-center shrink-0">
                  {d.is_locked ? <Lock className="h-4 w-4 text-warning" /> : <FileText className="h-4 w-4 text-primary" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-medium truncate">{d.file_name}</div>
                  <div className="text-xs text-muted-foreground flex flex-wrap gap-2 mt-0.5">
                    <span className="capitalize">{CATEGORIES.find(c => c.v === d.category)?.l}</span>
                    <span>·</span>
                    <span>{format(new Date(d.created_at), "MMM d, yyyy")}</span>
                    {d.file_size && <><span>·</span><span>{(d.file_size / 1024).toFixed(0)} KB</span></>}
                  </div>
                </div>
                <Badge variant="outline" className="capitalize text-xs">{ACCESS.find(a => a.v === d.access_level)?.l}</Badge>
                <div className="flex gap-1">
                  <Button size="icon" variant="ghost" onClick={() => handleDownload(d)} disabled={d.is_locked && d.access_level === "no_access"}><Download className="h-4 w-4" /></Button>
                  <Button size="icon" variant="ghost" onClick={() => handleToggleLock(d)}>{d.is_locked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}</Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button size="icon" variant="ghost" className="text-destructive"><Trash2 className="h-4 w-4" /></Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete this document?</AlertDialogTitle>
                        <AlertDialogDescription>The file will be permanently removed from the vault.</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => handleDelete(d)} className="bg-destructive hover:bg-destructive/90">Delete</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} companyId={companyId} userId={user?.id ?? ""} onUploaded={load} />
    </div>
  );
}

function UploadDialog({ open, onOpenChange, companyId, userId, onUploaded }: { open: boolean; onOpenChange: (b: boolean) => void; companyId: string; userId: string; onUploaded: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState("other");
  const [access, setAccess] = useState("team_view");
  const [busy, setBusy] = useState(false);

  const reset = () => { setFile(null); setCategory("other"); setAccess("team_view"); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) { toast.error("Pick a file"); return; }
    if (file.size > 50 * 1024 * 1024) { toast.error("Max file size 50MB"); return; }
    setBusy(true);
    const docId = crypto.randomUUID();
    const path = `${companyId}/${docId}/${file.name}`;
    const up = await supabase.storage.from("vault").upload(path, file, { upsert: false });
    if (up.error) { toast.error(up.error.message); setBusy(false); return; }
    const { error } = await supabase.from("documents").insert({
      id: docId, company_id: companyId, uploaded_by: userId, file_name: file.name,
      storage_path: path, file_size: file.size, mime_type: file.type,
      category: category as DocCategory, access_level: access as DocAccess,
    });
    setBusy(false);
    if (error) {
      await supabase.storage.from("vault").remove([path]);
      toast.error(error.message); return;
    }
    toast.success("Uploaded");
    onOpenChange(false); reset(); onUploaded();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle className="font-serif">Upload document</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5"><Label>File</Label><Input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required /></div>
          <div className="space-y-1.5"><Label>Category</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{CATEGORIES.map(c => <SelectItem key={c.v} value={c.v}>{c.l}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label>Access level</Label>
            <Select value={access} onValueChange={setAccess}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{ACCESS.map(a => <SelectItem key={a.v} value={a.v}>{a.l}</SelectItem>)}</SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">Controls who in your team can view or download this file.</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy} className="gradient-brand text-primary-foreground hover:opacity-90">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Upload
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
