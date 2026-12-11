import { useEffect, useState } from "react";
import type { GrantRow } from "@/lib/db";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanies } from "@/contexts/CompanyContext";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { z } from "zod";

const schema = z.object({
  name: z.string().trim().min(1).max(200),
  funder: z.string().trim().max(200).optional().or(z.literal("")),
  amount: z.string().optional(),
  deadline: z.string().optional(),
  eligibility: z.string().trim().max(2000).optional().or(z.literal("")),
  focus_area: z.string().trim().max(500).optional().or(z.literal("")),
  application_url: z.string().trim().max(500).optional().or(z.literal("")),
  description: z.string().trim().max(3000).optional().or(z.literal("")),
});

export function GrantDialog({ open, onOpenChange, defaultCompanyId, onSaved, grant }: { open: boolean; onOpenChange: (b: boolean) => void; defaultCompanyId?: string; onSaved?: () => void; grant?: GrantRow | null }) {
  const { user } = useAuth();
  const { companies } = useCompanies();
  const [busy, setBusy] = useState(false);
  const [companyId, setCompanyId] = useState(defaultCompanyId ?? "");
  const [form, setForm] = useState({ name: "", funder: "", amount: "", deadline: "", eligibility: "", focus_area: "", application_url: "", description: "" });

  useEffect(() => {
    if (grant) {
      setCompanyId(grant.company_id);
      setForm({
        name: grant.name, funder: grant.funder ?? "", amount: grant.amount?.toString() ?? "",
        deadline: grant.deadline ?? "", eligibility: grant.eligibility ?? "", focus_area: grant.focus_area ?? "",
        application_url: grant.application_url ?? "", description: grant.description ?? "",
      });
    } else {
      setCompanyId(defaultCompanyId ?? companies[0]?.id ?? "");
      setForm({ name: "", funder: "", amount: "", deadline: "", eligibility: "", focus_area: "", application_url: "", description: "" });
    }
  }, [grant, open, defaultCompanyId, companies]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !companyId) { toast.error("Pick a company"); return; }
    const parsed = schema.safeParse(form);
    if (!parsed.success) { toast.error(parsed.error.issues[0].message); return; }
    setBusy(true);
    const payload = {
      ...parsed.data,
      amount: form.amount ? Number(form.amount) : null,
      deadline: form.deadline || null,
      funder: form.funder || null, eligibility: form.eligibility || null,
      focus_area: form.focus_area || null, application_url: form.application_url || null,
      description: form.description || null,
    };
    let error;
    if (grant) ({ error } = await supabase.from("grants").update(payload).eq("id", grant.id));
    else ({ error } = await supabase.from("grants").insert({ ...payload, name: payload.name, company_id: companyId, created_by: user.id }));
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(grant ? "Grant updated" : "Grant added");
    onOpenChange(false);
    onSaved?.();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl">{grant ? "Edit grant" : "Add grant"}</DialogTitle>
          <DialogDescription>Track a funding opportunity.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          {!grant && (
            <div className="space-y-1.5"><Label>Company *</Label>
              <Select value={companyId} onValueChange={setCompanyId}>
                <SelectTrigger><SelectValue placeholder="Select company" /></SelectTrigger>
                <SelectContent>{companies.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5"><Label>Grant name *</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Funder</Label><Input value={form.funder} onChange={(e) => setForm({ ...form, funder: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Amount ($)</Label><Input type="number" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Deadline</Label><Input type="date" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Focus area</Label><Input value={form.focus_area} onChange={(e) => setForm({ ...form, focus_area: e.target.value })} /></div>
          </div>
          <div className="space-y-1.5"><Label>Application URL</Label><Input value={form.application_url} onChange={(e) => setForm({ ...form, application_url: e.target.value })} placeholder="https://" /></div>
          <div className="space-y-1.5"><Label>Eligibility</Label><Textarea rows={2} value={form.eligibility} onChange={(e) => setForm({ ...form, eligibility: e.target.value })} /></div>
          <div className="space-y-1.5"><Label>Description / notes</Label><Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy} className="gradient-brand text-primary-foreground hover:opacity-90">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{grant ? "Save" : "Add grant"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
