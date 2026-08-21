const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SECTION_PROMPTS: Record<string, string> = {
  executive_summary: "Write a compelling 1-paragraph executive summary for this grant proposal.",
  statement_of_need: "Write a 2-3 paragraph Statement of Need explaining the problem this organization addresses and why funding is critical.",
  program_description: "Describe the programs and activities that will be funded, with concrete deliverables.",
  budget_narrative: "Write a 1-2 paragraph budget narrative explaining how funds will be allocated.",
  impact_statement: "Write an impact statement describing measurable outcomes and beneficiaries.",
  founder_bio: "Write a professional founder/leader bio for the proposal.",
  sustainability_plan: "Describe how the program will be sustained beyond this grant.",
};

// APPROVAL GATE: this function only returns draft prose for a single section.
// It must never write to grants.stage — advancing a grant (especially to
// 'submitted') requires an explicit human action by an Owner/Admin/Grant Manager,
// enforced by the enforce_submission_gate database trigger.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const { grantId, section } = await req.json();
    if (!grantId || !section || !SECTION_PROMPTS[section]) {
      return new Response(JSON.stringify({ error: "invalid input" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY")!;

    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: req.headers.get("Authorization") ?? "" } });
    if (!userRes.ok) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const headers = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` };
    const [grant] = await (await fetch(`${SUPABASE_URL}/rest/v1/grants?id=eq.${grantId}&select=*`, { headers })).json();
    if (!grant) return new Response(JSON.stringify({ error: "grant not found" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const [company] = await (await fetch(`${SUPABASE_URL}/rest/v1/companies?id=eq.${grant.company_id}&select=*`, { headers })).json();

    const prompt = `You are an expert grant writer. ${SECTION_PROMPTS[section]}

ORGANIZATION:
Name: ${company.name}
Type: ${company.entity_type}
Mission: ${company.mission ?? "n/a"}
Programs: ${company.programs ?? "n/a"}
Target population: ${company.target_population ?? "n/a"}
Founder: ${company.founder_name ?? "n/a"}

GRANT:
Name: ${grant.name}
Funder: ${grant.funder ?? "n/a"}
Amount: ${grant.amount ?? "n/a"}
Focus: ${grant.focus_area ?? "n/a"}
Eligibility: ${grant.eligibility ?? "n/a"}

Write polished, professional prose. Do NOT use markdown headings. Return only the text content for this section.`;

    const aiRes = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-3-flash-preview",
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (aiRes.status === 429) return new Response(JSON.stringify({ error: "Rate limit. Try again shortly." }), { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    if (aiRes.status === 402) return new Response(JSON.stringify({ error: "AI credits exhausted." }), { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    if (!aiRes.ok) return new Response(JSON.stringify({ error: "AI gateway error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const data = await aiRes.json();
    const content = data.choices?.[0]?.message?.content ?? "";
    return new Response(JSON.stringify({ content }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
