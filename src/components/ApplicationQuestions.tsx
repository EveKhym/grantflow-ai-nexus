// Application question-and-answer workflow (grant applications and contract proposals).
// Questions come from the solicitation (rules only, with the quote), the listing, or the team. Answers are typed by the team
// or drafted by AI from the organization's profile plus vault documents the user picks (and may open). AI drafts are never
// saved automatically, missing facts appear as [MISSING: …] prompts, and the database refuses a "final" answer over its
// word or character limit. Editing any answer withdraws an approval.
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { GrantRow } from "@/lib/db";
import { callFunction } from "@/lib/functions";
import {
  answerLength, asQuestions, limitState, limitText, placeholdersIn, type Question, QUESTION_ORIGIN_LABEL, type QuestionLimit, questionProgress,
  userQuestionId,
} from "@/lib/application";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle, CheckCircle2, ListChecks, Loader2, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";

type Doc = { id: string; file_name: string; category: string };

export function ApplicationQuestions({ grant, canEdit, onChanged }: { grant: GrantRow; canEdit: boolean; onChanged: () => void }) {
  const saved = useMemo(() => asQuestions(grant.questions), [grant.questions]);
  const [qs, setQs] = useState<Question[]>(saved);
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [newQ, setNewQ] = useState("");
  const contract = grant.application_kind === "contract";

  useEffect(() => { setQs(saved); setDirty(new Set()); }, [saved]);
  useEffect(() => {
    // RLS returns only the documents this member may open.
    supabase.from("documents").select("id, file_name, category").eq("company_id", grant.company_id).order("created_at", { ascending: false }).limit(200)
      .then(({ data }) => setDocs((data ?? []) as Doc[]));
  }, [grant.company_id]);

  const persist = async (next: Question[], msg: string) => {
    const { error } = await supabase.from("grants").update({ questions: next as unknown as Json }).eq("id", grant.id);
    if (error) { toast.error(error.message); return false; }
    toast.success(msg);
    onChanged();
    return true;
  };
  const patch = (id: string, p: Partial<Question>) => {
    setQs((all) => all.map((q) => (q.id === id ? { ...q, ...p } : q)));
    setDirty((d) => new Set(d).add(id));
  };
  const saveOne = async (id: string) => {
    const now = new Date().toISOString();
    const next = qs.map((q) => {
      if (q.id !== id) return saved.find((s) => s.id === q.id) ?? q;   // save only this question; others keep their saved state
      const answer = (q.answer ?? "").slice(0, 20000);
      return { ...q, answer, status: q.status === "final" ? "final" : answer.trim() ? "draft" : "unanswered", updated_at: now } as Question;
    });
    if (await persist(next, "Answer saved")) setDirty((d) => { const n = new Set(d); n.delete(id); return n; });
  };
  const extract = async () => {
    setBusy("extract");
    try {
      const r = await callFunction<{ added: number; typical: boolean; had_source_text: boolean }>("application-questions", { action: "extract", grantId: grant.id });
      if (r.typical) toast.info("No questions were found in the official text, so typical questions were added. Replace them with the solicitation's own questions.");
      else toast.success(r.added ? `Added ${r.added} question${r.added === 1 ? "" : "s"} from the official text` : "No new questions found");
      onChanged();
    } catch (e) { toast.error((e as Error).message); }
    setBusy(null);
  };
  const add = async () => {
    const text = newQ.trim();
    if (text.length < 3) return;
    const q: Question = { id: userQuestionId(text, qs), question: text.slice(0, 2000), status: "unanswered", origin: "user", updated_at: new Date().toISOString() };
    if (await persist([...saved, q], "Question added")) setNewQ("");
  };
  const remove = async (id: string) => {
    if (!window.confirm("Remove this question and its answer?")) return;
    await persist(saved.filter((q) => q.id !== id), "Question removed");
  };

  const p = questionProgress(saved);
  return (
    <Card data-testid="questions">
      <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2 flex-wrap">
        <CardTitle className="text-base flex items-center gap-2"><ListChecks className="h-4 w-4 text-primary" />{contract ? "Proposal questions" : "Application questions"}</CardTitle>
        <div className="flex items-center gap-2">
          {p.total > 0 && <span className="text-xs text-muted-foreground" data-testid="questions-progress">{p.final} of {p.total} final{p.over ? ` · ${p.over} over limit` : ""}{p.missing ? ` · ${p.missing} gaps to fill` : ""}</span>}
          <Button size="sm" variant="outline" onClick={extract} disabled={!canEdit || busy !== null} data-testid="extract-questions">
            {busy === "extract" ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <ListChecks className="h-4 w-4 mr-1" />}Find questions in the solicitation
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {qs.length === 0 && (
          <p className="text-muted-foreground">No questions yet. Find them in the official text, or add each question from the application form yourself, with its word or character limit.</p>
        )}
        {qs.map((q, i) => (
          <QuestionItem key={q.id} n={i + 1} q={q} canEdit={canEdit} dirty={dirty.has(q.id)} docs={docs} grantId={grant.id}
            onPatch={(x) => patch(q.id, x)} onSave={() => saveOne(q.id)} onRemove={() => remove(q.id)} />
        ))}
        {canEdit && qs.length < 100 && (
          <div className="flex gap-2">
            <Input value={newQ} onChange={(e) => setNewQ(e.target.value)} placeholder="Add a question exactly as the application asks it" maxLength={2000} />
            <Button variant="outline" onClick={add} disabled={newQ.trim().length < 3}><Plus className="h-4 w-4 mr-1" />Add</Button>
          </div>
        )}
        <p className="text-xs text-muted-foreground">AI drafts use only your profile and the documents you select. Facts that aren't there show as [MISSING: …] for you to fill in. Nothing is submitted for you.</p>
      </CardContent>
    </Card>
  );
}

function QuestionItem({ n, q, canEdit, dirty, docs, grantId, onPatch, onSave, onRemove }: {
  n: number; q: Question; canEdit: boolean; dirty: boolean; docs: Doc[]; grantId: string;
  onPatch: (p: Partial<Question>) => void; onSave: () => void; onRemove: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>((q.sources ?? []).map((s) => s.document_id));
  const [drafting, setDrafting] = useState(false);
  const state = limitState(q.answer, q.limit);
  const gaps = placeholdersIn(q.answer);
  const count = q.limit ? answerLength(q.answer, q.limit.type) : answerLength(q.answer, "words");

  const draft = async () => {
    if (q.answer?.trim() && !window.confirm("Replace the current answer with an AI draft? Your text is kept until you save.")) return;
    setDrafting(true);
    try {
      const r = await callFunction<{ answer: string; missing: string[]; sources: { document_id: string; file_name: string }[]; trimmed: boolean; skipped_documents: string[] }>(
        "application-questions", { action: "draft", grantId, questionId: q.id, documentIds: picked });
      onPatch({ answer: r.answer, missing: r.missing, sources: r.sources, ai: true, status: "draft" });
      if (r.skipped_documents?.length) toast.info(`Not used (no access or no readable text): ${r.skipped_documents.join(", ")}`);
      toast.success(r.missing.length ? `Draft ready. ${r.missing.length} fact${r.missing.length === 1 ? " is" : "s are"} missing: fill them in, then save.` : "Draft ready. Review it, then save.");
    } catch (e) { toast.error((e as Error).message); }
    setDrafting(false);
  };
  const setLimit = (l: QuestionLimit | null) => onPatch({ limit: l, status: q.status === "final" ? "draft" : q.status });

  return (
    <div className="rounded-md border p-3 space-y-2" data-testid="question">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="font-medium">{n}. {q.question}</div>
          <div className="flex flex-wrap gap-1.5 items-center">
            <Badge variant="outline" className={q.origin === "template" ? "text-amber-700 border-amber-600/40" : ""}>{QUESTION_ORIGIN_LABEL[q.origin]}</Badge>
            {q.ai && <Badge variant="outline" className="text-primary border-primary/40">AI draft — review</Badge>}
            {q.status === "final" && <Badge variant="outline" className="text-emerald-700 border-emerald-600/40"><CheckCircle2 className="h-3 w-3 mr-1" />Final</Badge>}
          </div>
          {q.quote && q.quote !== q.question && <div className="text-xs text-muted-foreground italic">Official wording: “{q.quote}”</div>}
        </div>
        {canEdit && <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={onRemove} aria-label="Remove question"><Trash2 className="h-3.5 w-3.5" /></Button>}
      </div>

      <Textarea value={q.answer ?? ""} onChange={(e) => onPatch({ answer: e.target.value, status: q.status === "final" ? "draft" : q.status, ai: q.ai })}
        rows={6} disabled={!canEdit} placeholder="Your answer" maxLength={20000} aria-label={`Answer to question ${n}`} />

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className={state === "over" ? "text-destructive font-medium" : state === "near" ? "text-amber-700" : "text-muted-foreground"} data-testid="answer-count">
            {count.toLocaleString("en-US")} {q.limit ? `/ ${limitText(q.limit)}` : "words"}{state === "over" ? " — over the limit" : ""}
          </span>
          {canEdit && (
            <>
              <Select value={q.limit?.type ?? "none"} onValueChange={(v) => setLimit(v === "none" ? null : { type: v as QuestionLimit["type"], value: q.limit?.value ?? (v === "words" ? 500 : 2000) })}>
                <SelectTrigger className="h-7 w-[120px] text-xs"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">No limit</SelectItem><SelectItem value="words">Word limit</SelectItem><SelectItem value="characters">Character limit</SelectItem></SelectContent>
              </Select>
              {q.limit && <Input type="number" min={1} max={100000} className="h-7 w-24 text-xs" value={q.limit.value}
                onChange={(e) => setLimit({ type: q.limit!.type, value: Math.max(1, Math.min(100000, Math.round(Number(e.target.value) || 1))) })} aria-label="Limit" />}
            </>
          )}
        </div>
        {canEdit && (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setPicking((v) => !v)} disabled={drafting}><Sparkles className="h-3.5 w-3.5 mr-1" />Draft with AI</Button>
            <label className="flex items-center gap-1.5">
              <Checkbox checked={q.status === "final"} disabled={state === "over" || !(q.answer ?? "").trim()}
                onCheckedChange={(v) => onPatch({ status: v ? "final" : "draft" })} />Final
            </label>
            <Button size="sm" onClick={onSave} disabled={!dirty}><Save className="h-3.5 w-3.5 mr-1" />Save</Button>
          </div>
        )}
      </div>

      {picking && canEdit && (
        <div className="rounded-md bg-muted/40 p-2 space-y-1.5">
          <div className="text-xs text-muted-foreground">Choose up to 5 vault documents the answer may draw on (for example an annual report, résumé or past-performance record). Only documents you can open are listed.</div>
          <div className="max-h-40 overflow-auto space-y-1">
            {docs.length === 0 && <div className="text-xs italic">No documents in the vault yet.</div>}
            {docs.map((d) => (
              <label key={d.id} className="flex items-center gap-2 text-xs">
                <Checkbox checked={picked.includes(d.id)} disabled={!picked.includes(d.id) && picked.length >= 5}
                  onCheckedChange={(v) => setPicked((x) => (v ? [...x, d.id] : x.filter((y) => y !== d.id)))} />
                <span className="truncate">{d.file_name}</span>
              </label>
            ))}
          </div>
          <Button size="sm" onClick={draft} disabled={drafting}>{drafting ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 mr-1" />}Draft answer</Button>
        </div>
      )}

      {gaps.length > 0 && (
        <div className="rounded-md border border-amber-600/40 bg-amber-500/5 p-2 text-xs" data-testid="missing-info">
          <div className="font-medium flex items-center gap-1 text-amber-800 dark:text-amber-300"><AlertTriangle className="h-3.5 w-3.5" />Information needed</div>
          <ul className="list-disc ml-5 mt-0.5">{gaps.map((g, i) => <li key={i}>{g}</li>)}</ul>
          <div className="mt-1 text-muted-foreground">Replace each bracket with your own facts, or remove the sentence. Don't guess figures, certifications or experience.</div>
        </div>
      )}
      {(q.sources ?? []).length > 0 && <div className="text-xs text-muted-foreground">Drawn from: {q.sources!.map((s) => s.file_name).join(", ")}</div>}
    </div>
  );
}
