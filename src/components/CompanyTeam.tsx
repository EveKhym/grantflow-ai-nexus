import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { UserPlus, Loader2, Trash2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner", admin: "Admin", grant_manager: "Grant Manager",
  grant_writer: "Grant Writer", reviewer: "Reviewer", viewer: "Viewer",
};

type Member = { id: string; user_id: string; role: string; invited_email: string | null; created_at: string; profile?: { display_name: string | null; email: string | null } | null };

export function CompanyTeam({ companyId, ownerId }: { companyId: string; ownerId: string }) {
  const { user } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [ownerProfile, setOwnerProfile] = useState<{ display_name: string | null; email: string | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    const [{ data: mem }, { data: own }] = await Promise.all([
      supabase.from("company_members").select("*").eq("company_id", companyId).order("created_at"),
      supabase.from("profiles").select("display_name, email").eq("id", ownerId).maybeSingle(),
    ]);
    // Try to fetch profiles for members (may be limited by RLS)
    const ids = (mem ?? []).map(m => m.user_id);
    let profiles: any[] = [];
    if (ids.length > 0) {
      const { data: pr } = await supabase.from("profiles").select("id, display_name, email").in("id", ids);
      profiles = pr ?? [];
    }
    setMembers(((mem ?? []) as any[]).map(m => ({ ...m, profile: profiles.find(p => p.id === m.user_id) ?? null })));
    setOwnerProfile(own as any);
    setLoading(false);
  };
  useEffect(() => { load(); }, [companyId]);

  const removeMember = async (id: string) => {
    if (!confirm("Remove this member?")) return;
    const { error } = await supabase.from("company_members").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    toast.success("Member removed");
    load();
  };

  const isOwner = user?.id === ownerId;

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => setOpen(true)} disabled={!isOwner} className="gradient-brand text-primary-foreground hover:opacity-90">
          <UserPlus className="h-4 w-4 mr-1.5" />Invite member
        </Button>
      </div>

      {loading ? <div className="h-24 animate-pulse bg-card rounded-lg" /> : (
        <div className="space-y-2">
          <Card className="border-brand">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="h-9 w-9 rounded-full gradient-brand flex items-center justify-center shadow-brand">
                <ShieldCheck className="h-4 w-4 text-primary-foreground" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-medium">{ownerProfile?.display_name ?? "Owner"}</div>
                <div className="text-xs text-muted-foreground truncate">{ownerProfile?.email}</div>
              </div>
              <Badge className="bg-primary/15 text-primary border-primary/30">Owner</Badge>
            </CardContent>
          </Card>

          {members.map((m) => (
            <Card key={m.id} className="border-hairline">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="h-9 w-9 rounded-full bg-muted flex items-center justify-center text-sm">
                  {(m.profile?.display_name ?? m.invited_email ?? "?").slice(0, 1).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-medium">{m.profile?.display_name ?? m.invited_email ?? "Member"}</div>
                  <div className="text-xs text-muted-foreground truncate">{m.profile?.email ?? m.invited_email}</div>
                </div>
                <Badge variant="outline">{ROLE_LABELS[m.role]}</Badge>
                {isOwner && <Button size="icon" variant="ghost" onClick={() => removeMember(m.id)} className="text-destructive"><Trash2 className="h-4 w-4" /></Button>}
              </CardContent>
            </Card>
          ))}

          {members.length === 0 && <p className="text-sm text-muted-foreground py-4 text-center">No team members yet. Invite collaborators above.</p>}
        </div>
      )}

      <InviteDialog open={open} onOpenChange={setOpen} companyId={companyId} onAdded={load} />
    </div>
  );
}

function InviteDialog({ open, onOpenChange, companyId, onAdded }: { open: boolean; onOpenChange: (b: boolean) => void; companyId: string; onAdded: () => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("grant_writer");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = z.string().email().safeParse(email);
    if (!parsed.success) { toast.error("Valid email required"); return; }
    setBusy(true);
    // Look up user by profile email
    const { data: profile } = await supabase.from("profiles").select("id").eq("email", parsed.data).maybeSingle();
    if (!profile) {
      setBusy(false);
      toast.error("No account found with that email. Ask them to sign up first.");
      return;
    }
    const { error } = await supabase.from("company_members").insert({
      company_id: companyId, user_id: profile.id, role: role as any, invited_email: parsed.data,
    } as any);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Member added");
    onOpenChange(false); setEmail("");
    onAdded();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle className="font-serif">Invite team member</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5"><Label>Email</Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <p className="text-xs text-muted-foreground">They must already have a GrantFlow OS account.</p>
          </div>
          <div className="space-y-1.5"><Label>Role</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="admin">Admin</SelectItem>
                <SelectItem value="grant_manager">Grant Manager</SelectItem>
                <SelectItem value="grant_writer">Grant Writer</SelectItem>
                <SelectItem value="reviewer">Reviewer</SelectItem>
                <SelectItem value="viewer">Viewer</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy} className="gradient-brand text-primary-foreground hover:opacity-90">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Add member
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
