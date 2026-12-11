/** Parsing/normalization for bulk grant import (CSV or JSON). Pure functions; unit-tested. */
import { safeHttpUrl } from "@/lib/url";

export const FIELDS = ["name", "funder", "amount", "deadline", "eligibility", "focus_area", "application_url", "description", "notes"] as const;

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [header, ...body] = rows.filter((r) => r.some((v) => v.trim() !== ""));
  if (!header) return [];
  const keys = header.map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

type GrantImport = Record<string, string | number | null | undefined>;

export function normalizeGrantImport(raw: Record<string, unknown>): GrantImport {
  const out: GrantImport = {};
  for (const f of FIELDS) {
    const v = raw[f] ?? raw[f.replace("_", " ")];
    if (v === undefined || v === null || v === "") continue;
    out[f] = f === "application_url" ? safeHttpUrl(String(v)) : String(v).slice(0, 5000);
  }
  if (!out.name && raw.title) out.name = String(raw.title);
  if (out.amount !== undefined) {
    const n = Number(String(out.amount).replace(/[^0-9.]/g, ""));
    out.amount = Number.isFinite(n) && n > 0 ? n : null;
  }
  if (out.deadline) {
    const us = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(out.deadline));
    out.deadline = us ? `${us[3]}-${us[1]}-${us[2]}` : (/^\d{4}-\d{2}-\d{2}/.exec(String(out.deadline))?.[0] ?? null);
  }
  return out;
}
