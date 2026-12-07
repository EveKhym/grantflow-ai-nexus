import { useEffect, useState } from "react";
import type { TaskPriority, TaskWithRefs } from "@/lib/db";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanies } from "@/contexts/CompanyContext";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TASK_PRIORITY_CHIP } from "@/lib/statusStyles";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Loader2, Trash2, Calendar } from "lucide-react";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { z } from "zod";

const PRIORITY_TONE: Record<string, string> = { low: "secondary", medium: "outline", high: "default", urgent: "destructive" };

export default function Tasks() {
  const { user } = useAuth();
  const { companies, activeCompany } = useCompanies();
  const [tasks, setTasks] = useState<TaskWithRefs[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase.from("tasks").select("*, companies(name), grants(name)").order("due_date", { ascending: true });
    setTasks(data ?? []); setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const toggle = async (t: TaskWithRefs) => {
    const next = t.status === "done" ? "todo" : "done";
    await supabase.from("tasks").update({ status: next }).eq("id", t.id);
    load();
  };
  const remove = async (id: string) => {
    if (!confirm("Delete this task?")) return;
    await supabase.from("tasks").delete().eq("id", id);
    load();
  };

  if (companies.length === 0) {
    return <Card className="max-w-lg mx-auto mt-12"><CardContent className="p-8 text-center space-y-3">
      <p>Add a company first.</p><Button asChild><Link to="/companies">Add company</Link></Button>
    </CardContent></Card>;
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold">Tasks</h1>
          <p className="text-muted-foreground text-sm mt-1">Organize work across grants and team.</p>
        </div>
        <Button onClick={() => setOpen(true)} className="gradient-brand text-primary-foreground hover:opacity-90"><Plus className="h-4 w-4 mr-1.5" />New task</Button>
      </div>

      {loading ? <div className="h-32 bg-card rounded-lg animate-pulse" /> :
       tasks.length === 0 ? (
        <Card className="border-dashed border-2"><CardContent className="p-12 text-center text-muted-foreground">No tasks yet. Create your first task above.</CardContent></Card>
       ) : (
        <div className="space-y-2">
          {tasks.map(t => (
            <Card key={t.id} className="border-hairline">
              <CardContent className="p-4 flex items-center gap-3">
                <input type="checkbox" checked={t.status === "done"} onChange={() => toggle(t)} className="h-4 w-4 accent-primary" />
                <div className="flex-1 min-w-0">
                  <div className={`font-medium ${t.status === "done" ? "line-through text-muted-foreground" : ""}`}>{t.title}</div>
                  <div className="text-xs text-muted-foreground flex flex-wrap gap-2 mt-0.5">
                    <span>{t.companies?.name}</span>
                    {t.grants?.name && <><span>·</span><span>{t.grants.name}</span></>}
                    {t.due_date && <><span>·</span><span className="flex items-center gap-1"><Calendar className="h-3 w-3" />{format(parseISO(t.due_date), "MMM d")}</span></>}
                  </div>
                </div>
                <Badge variant="outline" className={TASK_PRIORITY_CHIP[t.priority] ?? "chip-muted"}>{t.priority}</Badge>
                <Button size="icon" variant="ghost" className="text-destructive" onClick={() => remove(t.id)}><Trash2 className="h-4 w-4" /></Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <TaskDialog open={open} onOpenChange={setOpen} userId={user?.id ?? ""} defaultCompanyId={activeCompany?.id} onSaved={load} />
    </div>
  );
}

function TaskDialog({ open, onOpenChange, userId, defaultCompanyId, onSaved }: { open: boolean; onOpenChange: (b: boolean) => void; userId: string; defaultCompanyId?: string; onSaved: () => void }) {
  const { companies } = useCompanies();
  const [busy, setBusy] = useState(false);
  const [grants, setGrants] = useState<{ id: string; name: string }[]>([]);
  const [form, setForm] = useState({ title: "", description: "", due_date: "", priority: "medium", company_id: defaultCompanyId ?? "", grant_id: "" });

  useEffect(() => { setForm(f => ({ ...f, company_id: defaultCompanyId ?? companies[0]?.id ?? "" })); }, [defaultCompanyId, companies, open]);
  useEffect(() => {
    if (form.company_id) supabase.from("grants").select("id, name").eq("company_id", form.company_id).then(({ data }) => setGrants(data ?? []));
  }, [form.company_id]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = z.object({ title: z.string().trim().min(1).max(200) }).safeParse({ title: form.title });
    if (!parsed.success) { toast.error("Title required"); return; }
    if (!form.company_id) { toast.error("Pick a company"); return; }
    setBusy(true);
    const { error } = await supabase.from("tasks").insert({
      title: form.title, description: form.description || null, due_date: form.due_date || null,
      priority: form.priority as TaskPriority, company_id: form.company_id,
      grant_id: form.grant_id || null, created_by: userId,
    });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Task created");
    onOpenChange(false);
    setForm({ title: "", description: "", due_date: "", priority: "medium", company_id: defaultCompanyId ?? "", grant_id: "" });
    onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle className="font-serif">New task</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5"><Label>Title *</Label><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Company</Label>
              <Select value={form.company_id} onValueChange={(v) => setForm({ ...form, company_id: v, grant_id: "" })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{companies.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label>Grant (optional)</Label>
              <Select value={form.grant_id || "none"} onValueChange={(v) => setForm({ ...form, grant_id: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">— None —</SelectItem>{grants.map(g => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label>Due date</Label><Input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Priority</Label>
              <Select value={form.priority} onValueChange={(v) => setForm({ ...form, priority: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Low</SelectItem><SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="high">High</SelectItem><SelectItem value="urgent">Urgent</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5"><Label>Notes</Label><Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy} className="gradient-brand text-primary-foreground hover:opacity-90">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
