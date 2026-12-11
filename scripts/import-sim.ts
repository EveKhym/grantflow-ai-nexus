// Runs the real opportunity-import extraction (documents.ts → pipeline.ts → record.ts) on a local file or text, with AI
// switched off, and prints the private_opportunities row the edge function would insert. Used by
// scripts/ui-e2e-application.mjs because this environment can't run the deployed function or reach an AI gateway.
// Usage: deno run --no-lock --node-modules-dir=none --allow-read scripts/import-sim.ts <request.json>
//   request.json: { mode: "text" | "document", text?: string, file?: string, companyId, userId, documentId?, sourceUrl? }
import { documentText, requireReadable } from "../supabase/functions/_shared/intake/documents.ts";
import { extractOpportunity } from "../supabase/functions/_shared/intake/pipeline.ts";
import { toPrivateRow } from "../supabase/functions/_shared/intake/record.ts";

const req = JSON.parse(await Deno.readTextFile(Deno.args[0]));
let text = req.text ?? "";
let htmlTitle: string | undefined;
if (req.mode === "document") {
  const doc = await documentText(await Deno.readFile(req.file));
  text = requireReadable(doc.text); htmlTitle = doc.htmlTitle;
}
const { extraction, method, dropped, model } = await extractOpportunity(text, { htmlTitle }, {
  aiConfigured: false, model: "none", claimBudget: async () => false, callAi: () => Promise.reject(new Error("no AI")),
});
const row = toPrivateRow(extraction, { companyId: req.companyId, userId: req.userId, origin: req.mode === "text" ? "paste" : req.mode,
  originUrl: req.sourceUrl ?? null, documentId: req.documentId ?? null, sourceText: text, method, model, dropped });
console.log(JSON.stringify({ row, warnings: extraction.warnings, method }));
