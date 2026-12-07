import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyRole } from "@/hooks/useCompanyRole";
import { BRAND } from "@/lib/brand";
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

type AppRole = "owner" | "admin" | "grant_manager" | "grant_writer" | "reviewer" | "viewer";

const ROLE_LABELS: Record<AppRole, string> = {
  owner: "Owner", admin: "Admin", grant_manager: "Grant Manager",
  grant_writer: "Grant Writer", reviewer: "Reviewer", viewer: "Viewer",
};

type DirectoryEntry = {
  user_id: string;
  display_name: string | null;
  email: string | null;
  role: AppRole;
  member_id: string | null;
  joined_at: string;
};

export function CompanyTeam({ companyId }: { companyId: string; ownerId?: string }) {
  const { user } = useAuth();
  const { role: myRole } = useCompanyRole(companyId);
  const [entries, setEntries] = useState<DirectoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc("company_directory", { _company_id: companyId });
    if (error) toast.error("Could not load the team");
    setEntries((data ?? []) as DirectoryEntry[]);
    setLoading(false);
  }, [companyId]);
  useEffect(() => { load(); }, [load]);

  const isOwner = myRole === "owner";
  const canManage = myRole === "owner" || myRole === "admin";
  const canRemove = (e: DirectoryEntry) =>
    e.member_id !== null && (e.user_id === user?.id || isOwner || (canManage && e.role !== "admin"));

  const removeMember = async (e: DirectoryEntry) => {
    const self = e.user_id === user?.id;
    if (!confirm(self ? "Leave this company?" : "Remove this member?")) return;
    const { error } = await supabase.from("company_members").delete().eq("id", e.member_id!);
    if (error) { toast.error(error.message); return; }
    toast.success(self ? "You left the company" : "Member removed");
    load();
  };

  const owner = entries.find((e) => e.role === "owner" && e.member_id === null);
  const members = entries.filter((e) => e.member_id !== null);

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => setOpen(true)} disabled={!canManage} className="gradient-brand text-primary-foreground hover:opacity-90">
          <UserPlus className="h-4 w-4 mr-1.5" />Add member
        </Button>
      </div>

      {loading ? <div className="h-24 animate-pulse bg-card rounded-lg" /> : (
        <div className="space-y-2">
          {owner && (
            <Card className="border-brand">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="h-9 w-9 rounded-full gradient-brand flex items-center justify-center shadow-brand">
                  <ShieldCheck className="h-4 w-4 text-primary-foreground" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-medium">{owner.display_name ?? "Owner"}</div>
                  <div className="text-xs text-muted-foreground truncate">{owner.email}</div>
                </div>
                <Badge className="bg-primary/15 text-primary border-primary/30">Owner</Badge>
              </CardContent>
            </Card>
          )}

          {members.map((m) => (
            <Card key={m.member_id} className="border-hairline">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="h-9 w-9 rounded-full bg-muted flex items-center justify-center text-sm">
                  {(m.display_name ?? m.email ?? "?").slice(0, 1).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-medium">{m.display_name ?? m.email ?? "Member"}</div>
                  <div className="text-xs text-muted-foreground truncate">{m.email}</div>
                </div>
                <Badge variant="outline">{ROLE_LABELS[m.role]}</Badge>
                {canRemove(m) && (
                  <Button size="icon" variant="ghost" aria-label="Remove member" onClick={() => removeMember(m)} className="text-destructive">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}

          {members.length === 0 && <p className="text-sm text-muted-foreground py-4 text-center">No team members yet. Add collaborators above.</p>}
        </div>
      )}

      <InviteDialog open={open} onOpenChange={setOpen} companyId={companyId} canAddAdmin={isOwner} onAdded={load} />
    </div>
  );
}

function InviteDialog({ open, onOpenChange, companyId, canAddAdmin, onAdded }: {
  open: boolean; onOpenChange: (b: boolean) => void; companyId: string; canAddAdmin: boolean; onAdded: () => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AppRole>("grant_writer");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = z.string().trim().email().safeParse(email);
    if (!parsed.success) { toast.error("Valid email required"); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc("add_company_member", {
      _company_id: companyId, _email: parsed.data, _role: role,
    });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    if (data === "not_found") {
      toast.error(`No ${BRAND.productLine} account uses that email yet. Ask them to sign up, then add them here.`);
      return;
    }
    if (data === "already_owner") { toast.info("That person already owns this company."); return; }
    toast.success("Member added");
    onOpenChange(false); setEmail("");
    onAdded();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle className="font-serif">Add team member</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5"><Label htmlFor="member-email">Email</Label>
            <Input id="member-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <p className="text-xs text-muted-foreground">They must already have a {BRAND.productLine} account. Members use this company's subscription.</p>
          </div>
          <div className="space-y-1.5"><Label>Role</Label>
            <Select value={role} onValueChange={(v) => setRole(v as AppRole)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {canAddAdmin && <SelectItem value="admin">Admin</SelectItem>}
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
