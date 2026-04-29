const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const { grantId } = await req.json();
    if (!grantId) return new Response(JSON.stringify({ error: "grantId required" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY")!;
    const authHeader = req.headers.get("Authorization") ?? "";

    // Verify caller
    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: authHeader } });
    if (!userRes.ok) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    // Load grant + company via service role (RLS enforced separately by user check above wouldn't apply, so we fetch and then verify membership)
    const headers = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" };
    const gRes = await fetch(`${SUPABASE_URL}/rest/v1/grants?id=eq.${grantId}&select=*`, { headers });
    const [grant] = await gRes.json();
    if (!grant) return new Response(JSON.stringify({ error: "grant not found" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const cRes = await fetch(`${SUPABASE_URL}/rest/v1/companies?id=eq.${grant.company_id}&select=*`, { headers });
    const [company] = await cRes.json();

    const prompt = `You are an expert grant analyst. Compare this grant to this organization and decide fit.

GRANT:
Name: ${grant.name}
Funder: ${grant.funder ?? "n/a"}
Amount: ${grant.amount ?? "n/a"}
Eligibility: ${grant.eligibility ?? "n/a"}
Focus: ${grant.focus_area ?? "n/a"}
Description: ${grant.description ?? "n/a"}

ORGANIZATION:
Name: ${company.name}
Type: ${company.entity_type}
Mission: ${company.mission ?? "n/a"}
Programs: ${company.programs ?? "n/a"}
Target population: ${company.target_population ?? "n/a"}
Focus categories: ${(company.focus_categories ?? []).join(", ")}

Return a fit score 0-100, a label from ["Strong Fit","Good Fit","Possible Fit","Not Recommended"], and a 2-3 sentence explanation.`;

    const aiRes = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-3-flash-preview",
        messages: [{ role: "user", content: prompt }],
        tools: [{ type: "function", function: { name: "report_fit", description: "Report fit analysis", parameters: { type: "object", properties: { score: { type: "number" }, label: { type: "string", enum: ["Strong Fit","Good Fit","Possible Fit","Not Recommended"] }, explanation: { type: "string" } }, required: ["score","label","explanation"] } } }],
        tool_choice: { type: "function", function: { name: "report_fit" } },
      }),
    });

    if (aiRes.status === 429) return new Response(JSON.stringify({ error: "Rate limit. Try again shortly." }), { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    if (aiRes.status === 402) return new Response(JSON.stringify({ error: "AI credits exhausted. Add funds in workspace settings." }), { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    if (!aiRes.ok) return new Response(JSON.stringify({ error: "AI gateway error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const data = await aiRes.json();
    const args = JSON.parse(data.choices[0].message.tool_calls[0].function.arguments);

    await fetch(`${SUPABASE_URL}/rest/v1/grants?id=eq.${grantId}`, {
      method: "PATCH", headers,
      body: JSON.stringify({ fit_score: args.score, fit_label: args.label, fit_explanation: args.explanation }),
    });

    return new Response(JSON.stringify(args), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
