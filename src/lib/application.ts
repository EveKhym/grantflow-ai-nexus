// Application workspace helpers (PROJECT_REQUIREMENTS §9.4–9.6). The shapes mirror what public.prepare_application writes
// and what app_private.validate_application accepts; anything the browser saves is re-validated by that trigger.
import type { DocBlock } from "./docx";

export type ReqCategory = "eligibility" | "registration" | "document" | "narrative" | "form" | "budget" | "format" | "submission" | "certification" | "other";
export type ReqStatus = "open" | "met" | "not_applicable" | "blocked";
export type ReqOrigin = "eligibility" | "listing" | "document_text" | "ai" | "standard" | "user";

export type RequirementItem = {
  id: string; text: string; category: ReqCategory; mandatory: boolean; status: ReqStatus; origin: ReqOrigin;
  quote?: string | null; note?: string | null; document_id?: string | null; action_url?: string | null;
};

export const BUDGET_CATEGORIES = ["personnel", "fringe", "travel", "equipment", "supplies", "contractual", "construction", "other", "indirect", "price"] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];
export type BudgetLine = { category: BudgetCategory; description: string; amount: number; basis?: string };
export type Budget = { lines?: BudgetLine[]; notes?: string };

export type SubmissionPlan = {
  method?: "portal" | "email" | "mail" | "in_person" | "unknown"; url?: string; official_source_url?: string;
  email?: string; email_source_quote?: string; instructions?: string; deadline?: string; deadline_time?: string; deadline_timezone?: string;
  link_checked?: boolean; listing_status?: string;
};

export const CATEGORY_LABEL: Record<ReqCategory, string> = {
  eligibility: "Eligibility", registration: "Registration", document: "Document", narrative: "Narrative", form: "Form",
  budget: "Budget", format: "Format", submission: "Submission", certification: "Certification", other: "Other",
};
export const ORIGIN_LABEL: Record<ReqOrigin, string> = {
  eligibility: "Eligibility check", listing: "Official listing", document_text: "Solicitation text", ai: "AI-found (confirm)",
  standard: "Typical item (not stated by the funder)", user: "Added by your team",
};
export const STATUS_LABEL: Record<ReqStatus, string> = { open: "Open", met: "Done", not_applicable: "Not applicable", blocked: "Blocked" };
export const BUDGET_LABEL: Record<BudgetCategory, string> = {
  personnel: "Personnel", fringe: "Fringe benefits", travel: "Travel", equipment: "Equipment", supplies: "Supplies",
  contractual: "Contractual", construction: "Construction", other: "Other", indirect: "Indirect costs", price: "Price (contract line item)",
};
export const METHOD_LABEL: Record<NonNullable<SubmissionPlan["method"]>, string> = {
  portal: "Online portal", email: "Email", mail: "Mail or courier", in_person: "In person", unknown: "Not stated in the source",
};

/** Draft sections; mirrors supabase/functions/_shared/application.ts SECTIONS (labels and kinds only). */
export const DRAFT_SECTIONS: { key: string; label: string; kind: "grant" | "contract" | "both" }[] = [
  { key: "cover_letter", label: "Cover letter", kind: "both" },
  { key: "executive_summary", label: "Executive summary", kind: "grant" },
  { key: "statement_of_need", label: "Statement of need", kind: "grant" },
  { key: "program_description", label: "Project description", kind: "grant" },
  { key: "evaluation_plan", label: "Evaluation plan", kind: "grant" },
  { key: "organizational_capacity", label: "Organizational capacity", kind: "grant" },
  { key: "sustainability_plan", label: "Sustainability plan", kind: "grant" },
  { key: "impact_statement", label: "Impact statement", kind: "grant" },
  { key: "founder_bio", label: "Leadership bio", kind: "grant" },
  { key: "capability_statement", label: "Capability statement", kind: "both" },
  { key: "technical_approach", label: "Technical approach", kind: "contract" },
  { key: "management_plan", label: "Management and staffing plan", kind: "contract" },
  { key: "past_performance", label: "Past performance", kind: "contract" },
  { key: "pricing_narrative", label: "Pricing narrative", kind: "contract" },
  { key: "budget_narrative", label: "Budget justification", kind: "both" },
];
export function sectionsFor(kind: string | null | undefined) {
  const k = kind === "contract" ? "contract" : "grant";
  return DRAFT_SECTIONS.filter((s) => s.kind === "both" || s.kind === k);
}

export function asRequirements(v: unknown): RequirementItem[] {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === "object" && typeof (x as RequirementItem).id === "string") as RequirementItem[]) : [];
}
export function asBudget(v: unknown): Budget {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { lines: [] };
  const b = v as Budget;
  return { ...b, lines: Array.isArray(b.lines) ? b.lines : [] };
}
export function asPlan(v: unknown): SubmissionPlan {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as SubmissionPlan) : {};
}

export function budgetTotal(b: Budget): number {
  return Math.round((b.lines ?? []).reduce((s, l) => s + (Number.isFinite(l.amount) ? l.amount : 0), 0) * 100) / 100;
}
export function budgetByCategory(b: Budget): { category: BudgetCategory; total: number }[] {
  const m = new Map<BudgetCategory, number>();
  for (const l of b.lines ?? []) m.set(l.category, (m.get(l.category) ?? 0) + (Number.isFinite(l.amount) ? l.amount : 0));
  return BUDGET_CATEGORIES.filter((c) => m.has(c)).map((c) => ({ category: c, total: Math.round(m.get(c)! * 100) / 100 }));
}
/** A warning when the request exceeds the stated ceiling; null when there is no ceiling or it fits. */
export function ceilingWarning(b: Budget, ceiling: number | null | undefined): string | null {
  if (!ceiling || ceiling <= 0) return null;
  const t = budgetTotal(b);
  return t > ceiling ? `The budget total (${usd(t)}) is above the stated maximum award of ${usd(ceiling)}.` : null;
}
export function usd(n: number): string {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n % 1 ? 2 : 0 });
}

export function readiness(items: RequirementItem[]) {
  const mandatory = items.filter((i) => i.mandatory && i.status !== "not_applicable");
  const done = mandatory.filter((i) => i.status === "met").length;
  return {
    mandatory: mandatory.length, done,
    open: mandatory.filter((i) => i.status === "open"),
    blocked: items.filter((i) => i.status === "blocked"),
    percent: mandatory.length ? Math.round((done / mandatory.length) * 100) : 0,
  };
}

/** A user-added requirement id in the shape the database accepts. */
export function userRequirementId(text: string, existing: RequirementItem[]): string {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  let id = `user:${h.toString(36)}`;
  let n = 1;
  while (existing.some((e) => e.id === id)) id = `user:${h.toString(36)}_${n++}`;
  return id;
}

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;                // keep spreadsheet formulas from running
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function complianceCsv(items: RequirementItem[]): string {
  const rows = [["Requirement", "Category", "Mandatory", "Status", "Source", "Official wording", "Notes"]];
  for (const i of items) rows.push([i.text, CATEGORY_LABEL[i.category] ?? i.category, i.mandatory ? "Yes" : "No", STATUS_LABEL[i.status] ?? i.status,
    ORIGIN_LABEL[i.origin] ?? i.origin, i.quote ?? "", i.note ?? ""]);
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export type PackageInput = {
  name: string; funder?: string | null; organization?: string | null; kind: string; deadline?: string | null;
  draft: Record<string, string>; requirements: RequirementItem[]; budget: Budget; plan: SubmissionPlan;
  approvedAt?: string | null; generatedAt?: string; questions?: Question[];
};
/** The application package as Markdown: draft sections, budget, compliance matrix and the official submission route. */
export function packageMarkdown(p: PackageInput): string {
  const out: string[] = [];
  out.push(`# ${p.name}`, "");
  if (p.funder) out.push(`**Issuer / funder:** ${p.funder}  `);
  if (p.organization) out.push(`**Applicant:** ${p.organization}  `);
  if (p.deadline) out.push(`**Deadline:** ${p.deadline}${p.plan.deadline_time ? ` ${p.plan.deadline_time}` : ""}${p.plan.deadline_timezone ? ` (${p.plan.deadline_timezone})` : ""}  `);
  out.push(p.approvedAt ? `**Status:** approved by your team on ${p.approvedAt.slice(0, 10)}` : "**Status:** DRAFT — not yet approved by your team", "");
  out.push("> Prepared with SYNARA AI. Review every section against the official instructions before submitting. Text in [brackets] needs your information. No outcome is guaranteed.", "");
  for (const s of sectionsFor(p.kind)) {
    const t = (p.draft[s.key] ?? "").trim();
    if (t) out.push(`## ${s.label}`, "", t, "");
  }
  const qs = (p.questions ?? []).filter((q) => q.question);
  if (qs.length) {
    out.push(p.kind === "contract" ? "## Proposal questions" : "## Application questions", "");
    qs.forEach((q, i) => {
      out.push(`### ${i + 1}. ${q.question.replace(/\r?\n/g, " ")}`, "");
      if (q.limit) out.push(`_Limit: ${limitText(q.limit)} · this answer: ${answerLength(q.answer, q.limit.type)} ${q.limit.type}_`, "");
      out.push((q.answer ?? "").trim() || "[Not answered yet]", "");
    });
  }
  const lines = p.budget.lines ?? [];
  if (lines.length) {
    out.push("## Budget", "", "| Category | Description | Amount | Basis |", "|---|---|---:|---|");
    for (const l of lines) out.push(`| ${BUDGET_LABEL[l.category] ?? l.category} | ${md(l.description)} | ${usd(l.amount)} | ${md(l.basis ?? "")} |`);
    out.push(`| **Total** | | **${usd(budgetTotal(p.budget))}** | |`, "");
  }
  if (p.requirements.length) {
    out.push("## Compliance checklist", "", "| Requirement | Mandatory | Status | Source |", "|---|---|---|---|");
    for (const i of p.requirements) out.push(`| ${md(i.text)} | ${i.mandatory ? "Yes" : "No"} | ${STATUS_LABEL[i.status] ?? i.status} | ${ORIGIN_LABEL[i.origin] ?? i.origin} |`);
    out.push("");
  }
  out.push("## How to submit", "");
  out.push(`- Method: ${METHOD_LABEL[p.plan.method ?? "unknown"]}`);
  if (p.plan.url) out.push(`- Official link: ${p.plan.url}`);
  if (p.plan.email) out.push(`- Submission email (stated in the official source): ${p.plan.email}`);
  if (p.plan.instructions) out.push("", p.plan.instructions);
  out.push("", `_Generated ${p.generatedAt ?? new Date().toISOString().slice(0, 10)}._`, "");
  return out.join("\n");
}
// ── Application questions (mirror app_private.validate_questions) ───────────────────────────────────────────────
export type QuestionLimit = { type: "words" | "characters"; value: number };
export type QuestionStatus = "unanswered" | "draft" | "final";
export type Question = {
  id: string; question: string; guidance?: string | null; limit?: QuestionLimit | null; answer?: string | null;
  status: QuestionStatus; origin: "solicitation" | "listing" | "user" | "template"; quote?: string | null;
  missing?: string[]; sources?: { document_id: string; file_name: string }[]; ai?: boolean; updated_at?: string;
};
export const QUESTION_ORIGIN_LABEL: Record<Question["origin"], string> = {
  solicitation: "From the solicitation", listing: "From the listing", user: "Added by your team", template: "Typical question (not from this solicitation)",
};
export function asQuestions(v: unknown): Question[] { return Array.isArray(v) ? (v as Question[]) : []; }

/** Same rule as the database: words are whitespace-separated runs; characters include spaces. */
export function answerLength(answer: string | null | undefined, type: QuestionLimit["type"]): number {
  const a = answer ?? "";
  if (type === "characters") return [...a].length;
  const t = a.trim();
  return t === "" ? 0 : t.split(/\s+/).length;
}
export function limitText(l: QuestionLimit): string { return `${l.value.toLocaleString("en-US")} ${l.type}`; }
/** "ok" | "near" (over 90%) | "over"; null when there is no limit. */
export function limitState(answer: string | null | undefined, limit: QuestionLimit | null | undefined): "ok" | "near" | "over" | null {
  if (!limit) return null;
  const n = answerLength(answer, limit.type);
  return n > limit.value ? "over" : n > limit.value * 0.9 ? "near" : "ok";
}
/** Placeholders still in an answer: [MISSING: …] and other [bracketed] gaps. */
export function placeholdersIn(text: string | null | undefined): string[] {
  return [...(text ?? "").matchAll(/\[(?:MISSING:\s*)?([^\]]{2,200})\]/gi)].map((m) => m[1].trim());
}
export function userQuestionId(text: string, existing: Question[]): string {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  let id = `q:u${h.toString(36)}`;
  let n = 1;
  while (existing.some((e) => e.id === id)) id = `q:u${h.toString(36)}_${n++}`;
  return id;
}
export function questionProgress(qs: Question[]) {
  return { total: qs.length, final: qs.filter((q) => q.status === "final").length, over: qs.filter((q) => limitState(q.answer, q.limit) === "over").length,
    missing: qs.reduce((n, q) => n + placeholdersIn(q.answer).length, 0) };
}

// ── Budget helper: indirect costs at a stated rate on direct costs (the rate is the applicant's, never assumed) ──────
export function directTotal(b: Budget): number {
  return (b.lines ?? []).filter((l) => l.category !== "indirect").reduce((s, l) => s + (Number(l.amount) || 0), 0);
}
export function indirectLine(b: Budget, ratePercent: number): BudgetLine | null {
  if (!Number.isFinite(ratePercent) || ratePercent <= 0 || ratePercent > 100) return null;
  const base = directTotal(b);
  return { category: "indirect", description: `Indirect costs at ${ratePercent}%`, amount: Math.round(base * ratePercent) / 100,
    basis: `${ratePercent}% of direct costs (${usd(base)}). Confirm your approved or de minimis rate and the base the funder allows.` };
}

// ── Word export ──────────────────────────────────────────────────────────────────────────────────────────────────
export function packageDocBlocks(p: PackageInput): DocBlock[] {
  const b: DocBlock[] = [{ type: "heading", text: p.name, level: 1 }];
  const meta = [p.funder ? `Issuer / funder: ${p.funder}` : "", p.organization ? `Applicant: ${p.organization}` : "",
    p.deadline ? `Deadline: ${p.deadline}${p.plan.deadline_time ? ` ${p.plan.deadline_time.slice(0, 5)}` : ""}${p.plan.deadline_timezone ? ` (${p.plan.deadline_timezone})` : ""}` : ""].filter(Boolean);
  if (meta.length) b.push({ type: "paragraph", text: meta.join("\n") });
  b.push(p.approvedAt ? { type: "paragraph", text: `Approved by your team on ${p.approvedAt.slice(0, 10)}.`, color: "047857" }
    : { type: "paragraph", text: "DRAFT — NOT YET APPROVED BY YOUR TEAM", bold: true, color: "B45309" });
  b.push({ type: "paragraph", italic: true, size: 9, color: "555555",
    text: "Prepared with SYNARA AI. Review every section against the official instructions before submitting. Text in [brackets] needs your information. Funders decide eligibility and awards; no outcome is guaranteed." });
  for (const s of sectionsFor(p.kind)) {
    const t = (p.draft[s.key] ?? "").trim();
    if (t) b.push({ type: "heading", text: s.label, level: 2 }, ...t.split(/\n{2,}/).map((x) => ({ type: "paragraph" as const, text: x })));
  }
  const qs = (p.questions ?? []).filter((q) => q.question);
  if (qs.length) {
    b.push({ type: "heading", text: p.kind === "contract" ? "Proposal questions" : "Application questions", level: 2 });
    qs.forEach((q, i) => {
      b.push({ type: "heading", text: `${i + 1}. ${q.question}`, level: 3 });
      if (q.limit) b.push({ type: "paragraph", italic: true, size: 9, color: "555555", text: `Limit: ${limitText(q.limit)} · this answer: ${answerLength(q.answer, q.limit.type)} ${q.limit.type}` });
      const a = (q.answer ?? "").trim();
      if (a) b.push(...a.split(/\n{2,}/).map((x) => ({ type: "paragraph" as const, text: x })));
      else b.push({ type: "paragraph", text: "[Not answered yet]", italic: true });
    });
  }
  const lines = p.budget.lines ?? [];
  if (lines.length) {
    b.push({ type: "heading", text: p.kind === "contract" ? "Pricing" : "Budget", level: 2 },
      { type: "table", header: ["Category", "Description", "Amount", "Basis"],
        rows: [...lines.map((l) => [BUDGET_LABEL[l.category] ?? l.category, l.description, usd(l.amount), l.basis ?? ""]), ["Total", "", usd(budgetTotal(p.budget)), ""]] });
  }
  if (p.requirements.length) {
    b.push({ type: "heading", text: "Compliance checklist", level: 2 },
      { type: "table", header: ["Requirement", "Mandatory", "Status", "Source"],
        rows: p.requirements.map((i) => [i.text, i.mandatory ? "Yes" : "No", STATUS_LABEL[i.status] ?? i.status, ORIGIN_LABEL[i.origin] ?? i.origin]) });
  }
  b.push({ type: "heading", text: "How to submit", level: 2 }, { type: "paragraph", text: `Method: ${METHOD_LABEL[p.plan.method ?? "unknown"]}` });
  if (p.plan.url) b.push({ type: "paragraph", text: `Official link: ${p.plan.url}` });
  if (p.plan.email) b.push({ type: "paragraph", text: `Submission email (stated in the official source): ${p.plan.email}` });
  if (p.plan.instructions) b.push({ type: "paragraph", text: p.plan.instructions });
  return b;
}
export const fileBase = (name: string) => name.slice(0, 60).replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "") || "application";

function md(s: string): string { return s.replace(/\|/g, "\\|").replace(/\r?\n/g, " "); }
