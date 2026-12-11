// Runs the real question finder of the application-questions edge function (newQuestions in _shared/questions.ts) on a
// request file and prints the questions it would add. Used by scripts/ui-e2e-application.mjs, which writes them to the
// database through the same validation trigger. AI drafting isn't simulated: this environment has no AI key, and the
// e2e checks that the app says so instead of inventing an answer.
// Usage: deno run --no-lock --node-modules-dir=none --allow-read scripts/questions-sim.ts <request.json>
//   request.json: { existing: Question[], listed: unknown[], source: string, kind: "grant" | "contract" }
import { newQuestions } from "../supabase/functions/_shared/questions.ts";

const req = JSON.parse(await Deno.readTextFile(Deno.args[0]));
console.log(JSON.stringify(await newQuestions(req.existing ?? [], req.listed ?? [], req.source ?? "", req.kind === "contract" ? "contract" : "grant")));
