import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { useAuth } from "@/contexts/AuthContext";
import type { EntityType } from "@/lib/db";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { z } from "zod";
import type { Company } from "@/contexts/CompanyContext";
import { NICHES } from "@/lib/plans";
import { registrationDetails, withRegistrationDetails } from "@/lib/businessProfile";

const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal(""));

const schema = z.object({
  name: z.string().trim().min(1, "Name required").max(150),
  entity_type: z.string(),
  niche: z.string().trim().min(1, "Select the grant niche this organization focuses on").max(120),
  legal_name: optionalText(150),
  ein: optionalText(20),
  state_registration: optionalText(100),
  ubi: optionalText(50),
  uei: optionalText(20),
  cage_code: optionalText(20),
  sam_status: optionalText(100),
  website: optionalText(255),
  address: optionalText(500),
  contact_email: optionalText(255),
  phone: optionalText(40),
  founder_name: optionalText(150),
  mission: optionalText(2000),
  programs: optionalText(2000),
  target_population: optionalText(500),
  funding_needs: optionalText(500),
  focus_categories: optionalText(500),
});

const emptyForm = {
  name: "", entity_type: "llc", niche: "", legal_name: "", ein: "", state_registration: "",
  ubi: "", uei: "", cage_code: "", sam_status: "", website: "", address: "", contact_email: "",
  phone: "", founder_name: "", mission: "", programs: "", target_population: "",
  funding_needs: "", focus_categories: "",
};

type Props = {
  open: boolean;
  onOpenChange: (b: boolean) => void;
  onSaved?: () => void;
  company?: Company | null;
};

export function CompanyDialog({ open, onOpenChange, onSaved, company }: Props) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    if (company) {
      const registration = registrationDetails(company.profile_data);
      setForm({
        name: company.name, entity_type: company.entity_type, niche: company.niche ?? "", ein: company.ein ?? "",
        legal_name: registration.legal_name, state_registration: registration.state_registration,
        ubi: registration.ubi, uei: registration.uei, cage_code: registration.cage_code, sam_status: registration.sam_status,
        website: company.website ?? "", address: company.address ?? "",
        contact_email: company.contact_email ?? "", phone: company.phone ?? "",
        founder_name: company.founder_name ?? "", mission: company.mission ?? "",
        programs: company.programs ?? "", target_population: company.target_population ?? "",
        funding_needs: company.funding_needs ?? "",
        focus_categories: (company.focus_categories ?? []).join(", "),
      });
    } else {
      setForm(emptyForm);
    }
  }, [company, open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const parsed = schema.safeParse(form);
    if (!parsed.success) { toast.error(parsed.error.issues[0].message); return; }
    setBusy(true);
    const { legal_name, state_registration, ubi, uei, cage_code, sam_status, ...companyFields } = parsed.data;
    const payload = {
      ...companyFields,
      focus_categories: form.focus_categories.split(",").map(s => s.trim()).filter(Boolean),
      ein: form.ein || null, website: form.website || null, address: form.address || null,
      contact_email: form.contact_email || null, phone: form.phone || null,
      founder_name: form.founder_name || null, mission: form.mission || null,
      programs: form.programs || null, target_population: form.target_population || null,
      funding_needs: form.funding_needs || null,
      profile_data: withRegistrationDetails(company?.profile_data ?? {}, {
        legal_name: legal_name ?? "", state_registration: state_registration ?? "", ubi: ubi ?? "",
        uei: uei ?? "", cage_code: cage_code ?? "", sam_status: sam_status ?? "",
      }) as Json,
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

  const update = (key: keyof typeof emptyForm, value: string) => setForm({ ...form, [key]: value });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl">{company ? "Edit company" : "New company"}</DialogTitle>
          <DialogDescription>Add verified details about your organization. Leave unknown registration fields blank and edit them later.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid md:grid-cols-2 gap-3">
            <div className="space-y-1.5 md:col-span-2">
              <Label>Business / organization name *</Label>
              <Input value={form.name} onChange={(e) => update("name", e.target.value)} required maxLength={150} />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label>Grant niche / focus *</Label>
              <Select value={form.niche} onValueChange={(v) => update("niche", v)}>
                <SelectTrigger><SelectValue placeholder="Select the area this organization seeks funding in" /></SelectTrigger>
                <SelectContent>
                  {NICHES.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Required — AI grant matching and reporting depend on this.</p>
            </div>
            <div className="space-y-1.5">
              <Label>Entity type</Label>
              <Select value={form.entity_type} onValueChange={(v) => update("entity_type", v)}>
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
            <div className="space-y-1.5"><Label>EIN</Label><Input value={form.ein} onChange={(e) => update("ein", e.target.value)} maxLength={20} /></div>

            <div className="md:col-span-2 mt-2 border-t border-border pt-4">
              <h3 className="text-sm font-semibold">Registration details</h3>
              <p className="mt-1 text-xs text-muted-foreground">Enter only confirmed information. Blank fields remain available for later completion.</p>
            </div>
            <div className="space-y-1.5"><Label>Legal business name</Label><Input value={form.legal_name} onChange={(e) => update("legal_name", e.target.value)} maxLength={150} /></div>
            <div className="space-y-1.5"><Label>State registration</Label><Input value={form.state_registration} onChange={(e) => update("state_registration", e.target.value)} maxLength={100} /></div>
            <div className="space-y-1.5"><Label>UBI</Label><Input value={form.ubi} onChange={(e) => update("ubi", e.target.value)} maxLength={50} /></div>
            <div className="space-y-1.5"><Label>UEI</Label><Input value={form.uei} onChange={(e) => update("uei", e.target.value)} maxLength={20} /></div>
            <div className="space-y-1.5"><Label>CAGE code</Label><Input value={form.cage_code} onChange={(e) => update("cage_code", e.target.value)} maxLength={20} /></div>
            <div className="space-y-1.5"><Label>SAM.gov status</Label><Input value={form.sam_status} onChange={(e) => update("sam_status", e.target.value)} maxLength={100} /></div>

            <div className="md:col-span-2 mt-2 border-t border-border pt-4"><h3 className="text-sm font-semibold">Business profile</h3></div>
            <div className="space-y-1.5"><Label>Website</Label><Input value={form.website} onChange={(e) => update("website", e.target.value)} placeholder="https://" /></div>
            <div className="space-y-1.5"><Label>Contact email</Label><Input type="email" value={form.contact_email} onChange={(e) => update("contact_email", e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Phone</Label><Input value={form.phone} onChange={(e) => update("phone", e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Founder / owner</Label><Input value={form.founder_name} onChange={(e) => update("founder_name", e.target.value)} /></div>
            <div className="space-y-1.5 md:col-span-2"><Label>Address</Label><Input value={form.address} onChange={(e) => update("address", e.target.value)} /></div>
            <div className="space-y-1.5 md:col-span-2"><Label>Mission statement</Label><Textarea rows={3} value={form.mission} onChange={(e) => update("mission", e.target.value)} /></div>
            <div className="space-y-1.5 md:col-span-2"><Label>Programs / services</Label><Textarea rows={2} value={form.programs} onChange={(e) => update("programs", e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Target population</Label><Input value={form.target_population} onChange={(e) => update("target_population", e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Funding needs</Label><Input value={form.funding_needs} onChange={(e) => update("funding_needs", e.target.value)} /></div>
            <div className="space-y-1.5 md:col-span-2">
              <Label>Grant focus categories</Label>
              <Input value={form.focus_categories} onChange={(e) => update("focus_categories", e.target.value)} placeholder="healthcare, housing, senior care" />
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
