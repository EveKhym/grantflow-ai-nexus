import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { EntityType } from "@/lib/db";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { z } from "zod";
import type { Company } from "@/contexts/CompanyContext";
import { NICHES } from "@/lib/plans";

const schema = z.object({
  name: z.string().trim().min(1, "Name required").max(150),
  entity_type: z.string(),
  niche: z.string().trim().min(1, "Select the grant niche this organization focuses on").max(120),
  ein: z.string().trim().max(20).optional().or(z.literal("")),
  website: z.string().trim().max(255).optional().or(z.literal("")),
  address: z.string().trim().max(500).optional().or(z.literal("")),
  contact_email: z.string().trim().max(255).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  founder_name: z.string().trim().max(150).optional().or(z.literal("")),
  mission: z.string().trim().max(2000).optional().or(z.literal("")),
  programs: z.string().trim().max(2000).optional().or(z.literal("")),
  target_population: z.string().trim().max(500).optional().or(z.literal("")),
  funding_needs: z.string().trim().max(500).optional().or(z.literal("")),
  focus_categories: z.string().trim().max(500).optional().or(z.literal("")),
});


type Props = {
  open: boolean;
  onOpenChange: (b: boolean) => void;
  onSaved?: () => void;
  company?: Company | null;
};

export function CompanyDialog({ open, onOpenChange, onSaved, company }: Props) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: "", entity_type: "llc", niche: "", ein: "", website: "", address: "", contact_email: "",
    phone: "", founder_name: "", mission: "", programs: "", target_population: "",
    funding_needs: "", focus_categories: "",
  });

  useEffect(() => {
    if (company) {
      setForm({
        name: company.name, entity_type: company.entity_type, niche: company.niche ?? "", ein: company.ein ?? "",
        website: company.website ?? "", address: company.address ?? "",
        contact_email: company.contact_email ?? "", phone: company.phone ?? "",
        founder_name: company.founder_name ?? "", mission: company.mission ?? "",
        programs: company.programs ?? "", target_population: company.target_population ?? "",
        funding_needs: company.funding_needs ?? "",
        focus_categories: (company.focus_categories ?? []).join(", "),
      });
    } else {
      setForm({
        name: "", entity_type: "llc", niche: "", ein: "", website: "", address: "", contact_email: "",
        phone: "", founder_name: "", mission: "", programs: "", target_population: "",
        funding_needs: "", focus_categories: "",
      });
    }
  }, [company, open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const parsed = schema.safeParse(form);
    if (!parsed.success) { toast.error(parsed.error.issues[0].message); return; }
    setBusy(true);
    const payload = {
      ...parsed.data,
      focus_categories: form.focus_categories.split(",").map(s => s.trim()).filter(Boolean),
      ein: form.ein || null, website: form.website || null, address: form.address || null,
      contact_email: form.contact_email || null, phone: form.phone || null,
      founder_name: form.founder_name || null, mission: form.mission || null,
      programs: form.programs || null, target_population: form.target_population || null,
      funding_needs: form.funding_needs || null,
    };
    let error;
    if (company) {
      ({ error } = await supabase.from("companies").update({ ...payload, entity_type: payload.entity_type as EntityType }).eq("id", company.id));
    } else {
      ({ error } = await supabase.from("companies").insert({ ...payload, entity_type: payload.entity_type as EntityType, owner_id: user.id }));
    }
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(company ? "Company updated" : "Company created");
    onOpenChange(false);
    onSaved?.();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl">{company ? "Edit company" : "New company"}</DialogTitle>
          <DialogDescription>Add details about your organization. You can edit anything later.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid md:grid-cols-2 gap-3">
            <div className="space-y-1.5 md:col-span-2">
              <Label>Name *</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={150} />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label>Grant niche / focus *</Label>
              <Select value={form.niche} onValueChange={(v) => setForm({ ...form, niche: v })}>
                <SelectTrigger><SelectValue placeholder="Select the area this organization seeks funding in" /></SelectTrigger>
                <SelectContent>
                  {NICHES.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Required — AI grant matching and reporting depend on this.</p>
            </div>
            <div className="space-y-1.5">
              <Label>Entity type</Label>
              <Select value={form.entity_type} onValueChange={(v) => setForm({ ...form, entity_type: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="for_profit">For-profit</SelectItem>
                  <SelectItem value="nonprofit">Nonprofit</SelectItem>
                  <SelectItem value="foundation">Foundation</SelectItem>
                  <SelectItem value="llc">LLC</SelectItem>
                  <SelectItem value="corporation">Corporation</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label>EIN</Label><Input value={form.ein} onChange={(e) => setForm({ ...form, ein: e.target.value })} maxLength={20} /></div>
            <div className="space-y-1.5"><Label>Website</Label><Input value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://" /></div>
            <div className="space-y-1.5"><Label>Contact email</Label><Input type="email" value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Phone</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Founder / owner</Label><Input value={form.founder_name} onChange={(e) => setForm({ ...form, founder_name: e.target.value })} /></div>
            <div className="space-y-1.5 md:col-span-2"><Label>Address</Label><Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
            <div className="space-y-1.5 md:col-span-2"><Label>Mission statement</Label><Textarea rows={3} value={form.mission} onChange={(e) => setForm({ ...form, mission: e.target.value })} /></div>
            <div className="space-y-1.5 md:col-span-2"><Label>Programs / services</Label><Textarea rows={2} value={form.programs} onChange={(e) => setForm({ ...form, programs: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Target population</Label><Input value={form.target_population} onChange={(e) => setForm({ ...form, target_population: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Funding needs</Label><Input value={form.funding_needs} onChange={(e) => setForm({ ...form, funding_needs: e.target.value })} /></div>
            <div className="space-y-1.5 md:col-span-2">
              <Label>Grant focus categories</Label>
              <Input value={form.focus_categories} onChange={(e) => setForm({ ...form, focus_categories: e.target.value })} placeholder="healthcare, housing, senior care" />
              <p className="text-xs text-muted-foreground">Comma separated</p>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy} className="gradient-brand text-primary-foreground hover:opacity-90">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{company ? "Save changes" : "Create company"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
