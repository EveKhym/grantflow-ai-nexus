import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanies } from "@/contexts/CompanyContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Upload, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { FIELDS, normalizeGrantImport, parseCsv } from "@/lib/grantImport";


export function BulkImportDialog({ open, onOpenChange, onImported }: { open: boolean; onOpenChange: (v: boolean) => void; onImported: () => void }) {
  const { user } = useAuth();
  const { companies, activeCompany } = useCompanies();
  const [companyId, setCompanyId] = useState(activeCompany?.id ?? companies[0]?.id ?? "");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const handleImport = async () => {
    if (!companyId) { toast.error("Choose a company"); return; }
    let records: Record<string, unknown>[] = [];
    const trimmed = text.trim();
    if (!trimmed) { toast.error("Paste CSV or JSON first"); return; }
    try {
      if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
        const parsed = JSON.parse(trimmed);
        records = Array.isArray(parsed) ? parsed : [parsed];
      } else {
        records = parseCsv(trimmed);
      }
    } catch {
      toast.error("Couldn't parse that — check the CSV or JSON format");
      return;
    }

    const rows = records.map(normalizeGrantImport).filter((r) => r.name);
    if (!rows.length) { toast.error("No rows with a 'name' (or 'title') column found"); return; }

    setBusy(true);
    const { error, data } = await supabase.from("grants").insert(
      rows.map((r) => ({
        ...r,
        name: String(r.name),
        company_id: companyId,
        created_by: user!.id,
        stage: "new" as const,
        source: "curated",
      })),
    ).select("id");
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(`Imported ${data?.length ?? 0} lead${data?.length === 1 ? "" : "s"}`);
    setText("");
    onOpenChange(false);
    onImported();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl">Bulk import leads</DialogTitle>
          <DialogDescription>
            Paste CSV (with a header row) or a JSON array. Recognised columns: {FIELDS.join(", ")}. Rows land in the pipeline at the New stage.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Company</Label>
            <Select value={companyId} onValueChange={setCompanyId}>
              <SelectTrigger><SelectValue placeholder="Select a company" /></SelectTrigger>
              <SelectContent>{companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>CSV or JSON</Label>
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={12}
              className="font-mono text-xs"
              placeholder={`name,funder,amount,deadline,application_url\nCounty Small Business Grant,Clark County,25000,2026-10-01,https://example.gov/apply`}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleImport} disabled={busy} className="gradient-brand text-primary-foreground hover:opacity-90">
            {busy ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Upload className="h-4 w-4 mr-1.5" />}Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
