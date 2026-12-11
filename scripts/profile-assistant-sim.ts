// Runs the real AI Business Profile Assistant pipeline (fetch → robots → evidence verification → official code candidates
// from the local database → code filtering) over a captured website, with a scripted stand-in for the language model.
// The stand-in also proposes invented facts and an invented code, so the output shows the guards removing them.
// Usage: deno run --allow-read --allow-run=psql --allow-env scripts/profile-assistant-sim.ts <fixture.json>  (PG* env from db-test.sh)
import { type Page, type RawExtraction, runProfileAssistant } from "../supabase/functions/_shared/profileAssistant.ts";

const fixture = JSON.parse(await Deno.readTextFile(Deno.args[0])) as { pages: Page[] };
const byUrl = new Map(fixture.pages.map((p) => [p.url, p.text]));
const home = fixture.pages[0].url;
const html = (text: string) => `<html><body><nav>${fixture.pages.map((p) => `<a href="${new URL(p.url).pathname}">x</a>`).join("")}</nav><main>${text}</main></body></html>`;

const psqlJson = async (sql: string) => {
  const out = await new Deno.Command("psql", { args: ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], stdout: "piped", stderr: "piped" }).output();
  if (!out.success) throw new Error(new TextDecoder().decode(out.stderr));
  return JSON.parse(new TextDecoder().decode(out.stdout).trim());
};

const q = (quote: string, url = home) => ({ quote, url });
const scriptedModel: RawExtraction = {
  organization_name: { value: "SynthBridge AI & Consulting", evidence: q("Who We Serve | SynthBridge AI & Consulting", `${home}industries`) },
  description: { value: "Branding, business solutions and professional development", evidence: q("SynthBridge Branding, Business Solutions & Professional Development") },
  services_active: [
    { value: "Branding, printing and promotional products", evidence: q("custom merchandise, printed materials, corporate gifts, and branded apparel") },
    { value: "Scrubs, uniforms and nursing essentials", evidence: q("Explore healthcare apparel, personalized uniforms, team orders") },
    { value: "School and sports uniforms", evidence: q("School polos, PE apparel, team kits, warm-ups and spirit wear by inquiry", `${home}products-apparel`) },
    { value: "Marketing and brand growth", evidence: q("Connect brand strategy, design, websites, campaigns, and lead generation") },
    { value: "Business and strategic consulting", evidence: q("Turn ideas and business challenges into practical plans for launch, improvement, and growth") },
    { value: "AI, automation and digital systems", evidence: q("Build websites, applications, CRM workflows, and automation") },
    { value: "Academy and corporate training", evidence: q("organizational workshops, and tailored team training", `${home}about`) },
    // Invented by the stand-in model: not on the site → must be dropped.
    { value: "GSA Schedule holder", evidence: q("SynthBridge holds a GSA Multiple Award Schedule contract") },
  ],
  populations_served: [
    { value: "Entrepreneurs and small businesses", evidence: q("Entrepreneurs and Small Businesses Launch planning", `${home}industries`) },
    { value: "Universities and schools", evidence: q("Universities and Schools Student and staff apparel", `${home}industries`) },
    { value: "Healthcare and care organizations", evidence: q("Healthcare and Care Organizations Scrubs, personalized uniforms", `${home}industries`) },
    { value: "Nonprofits and community organizations", evidence: q("Nonprofits and Community Organizations Campaign merchandise", `${home}industries`) },
    { value: "Government and public-sector organizations", evidence: q("Government and Public-Sector Organizations Organizational purchasing inquiries", `${home}industries`) },
  ],
  focus_areas: [
    { value: "Professional development", evidence: q("Branding, Business Solutions & Professional Development") },
  ],
  applicant_types: [
    { value: "small_business", evidence: q("Entrepreneurs and Small Businesses Launch planning", `${home}industries`) }, // quote is about clients, a person must confirm
    { value: "woman_owned_firm", evidence: q("We help entrepreneurs and organizations build their presence") }, // not a valid value → dropped
  ],
  ownership_claims: [{ value: "women_owned", evidence: q("SynthBridge is a certified woman-owned business") }], // not stated → dropped
};

const result = await runProfileAssistant(home, {
  fetchFn: (u) => {
    const t = byUrl.get(String(u)) ?? byUrl.get(String(u).replace(/\/$/, ""));
    return Promise.resolve(t === undefined ? new Response("not found", { status: 404 }) : new Response(html(t), { status: 200 }));
  },
  robotsAllows: () => Promise.resolve(true),
  extract: () => Promise.resolve(scriptedModel),
  recommend: async (description) =>
    await psqlJson(`SELECT public.recommend_classification_codes($d$${description.replace(/\$d\$/g, "")}$d$, 20)`),
  chooseCodes: (_services, c) => Promise.resolve({
    naics: [
      ...c.naics.filter((x) => /printing|apparel|marketing|management consulting|training|custom computer|promot|embroider/i.test(x.title)).slice(0, 6)
        .map((x) => ({ code: x.code, reason: `Matches the listed service area: ${x.title}` })),
      { code: "999999", reason: "invented by the stand-in model" },
    ],
    psc: c.psc.slice(0, 3).map((x) => ({ code: x.code, reason: x.title })),
  }),
});
console.log(JSON.stringify(result));
